from __future__ import annotations
import json
import logging
from contextlib import asynccontextmanager
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import settings
from db import close_pool, get_pool
from llm import plan_and_reply
from models import (
    AgentCreateRequest,
    ChatRequest,
    ChatResponse,
    RadarCreateRequest,
    WakeRequest,
    WakeResponse,
)
from tasks import claim_task, execute_radar, execute_task

logging.basicConfig(level=settings.log_level)
log = logging.getLogger("digitwin.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await get_pool()
    yield
    await close_pool()


app = FastAPI(title="DigiTwin Manus Worker", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def require_internal_token(authorization: str | None = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    if authorization.removeprefix("Bearer ") != settings.manus_worker_token:
        raise HTTPException(status_code=403, detail="invalid internal token")


async def require_client_token(authorization: str | None = Header(default=None)) -> None:
    if not settings.client_api_token:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing client bearer token")
    if authorization.removeprefix("Bearer ") != settings.client_api_token:
        raise HTTPException(status_code=403, detail="invalid client token")


async def resolve_or_create_user(conn, user_identifier: str) -> UUID:
    try:
        uid = UUID(user_identifier)
        row = await conn.fetchrow("SELECT id FROM users WHERE id=$1", uid)
        if row:
            return row["id"]
    except ValueError:
        pass

    row = await conn.fetchrow(
        "SELECT id FROM users WHERE external_id=$1 OR email=$1",
        user_identifier,
    )
    if row:
        return row["id"]

    safe_email = (
        user_identifier
        if "@" in user_identifier
        else f"{user_identifier.replace(' ', '_').lower()}@local.digitwin"
    )
    created = await conn.fetchrow(
        """
        INSERT INTO users (external_id, email, display_name)
        VALUES ($1, $2, $3)
        ON CONFLICT (email) DO UPDATE SET external_id = EXCLUDED.external_id
        RETURNING id
        """,
        user_identifier,
        safe_email,
        user_identifier,
    )
    return created["id"]


async def get_or_create_conversation(conn, user_id: UUID, channel: str) -> UUID:
    row = await conn.fetchrow(
        """
        SELECT id FROM conversations
         WHERE user_id=$1 AND channel=$2
         ORDER BY created_at DESC LIMIT 1
        """,
        user_id,
        channel,
    )
    if row:
        return row["id"]
    created = await conn.fetchrow(
        "INSERT INTO conversations (user_id, channel) VALUES ($1, $2) RETURNING id",
        user_id,
        channel,
    )
    return created["id"]


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/chat", response_model=ChatResponse, dependencies=[Depends(require_client_token)])
async def chat(req: ChatRequest) -> ChatResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        user_id = await resolve_or_create_user(conn, req.user_id)
        conv_id = await get_or_create_conversation(conn, user_id, req.channel)

        await conn.execute(
            """
            INSERT INTO messages (conversation_id, role, content, modality)
            VALUES ($1, 'user', $2, $3)
            """,
            conv_id,
            req.text,
            req.modality,
        )

        history_rows = await conn.fetch(
            """
            SELECT role, content FROM messages
             WHERE conversation_id=$1
             ORDER BY created_at DESC LIMIT 12
            """,
            conv_id,
        )
        history = [{"role": r["role"], "content": r["content"]} for r in reversed(history_rows)]

        plan_result = await plan_and_reply(req.text, history)

        created_task_id: str | None = None
        task_status: str | None = None

        if plan_result.get("create_task"):
            task_spec = plan_result["create_task"]
            requires_approval = bool(task_spec.get("requires_approval", False))
            status = "waiting_for_approval" if requires_approval else "pending"
            payload = {"steps": task_spec.get("steps", [])}

            task_row = await conn.fetchrow(
                """
                INSERT INTO tasks (user_id, conversation_id, title, payload, status, requires_approval)
                VALUES ($1, $2, $3, $4::jsonb, $5, $6)
                RETURNING id, status
                """,
                user_id,
                conv_id,
                task_spec.get("title", "DigiTwin Task"),
                json.dumps(payload),
                status,
                requires_approval,
            )
            created_task_id = str(task_row["id"])
            task_status = task_row["status"]

            await conn.execute(
                """
                INSERT INTO audit_log (user_id, event, detail)
                VALUES ($1, 'task_created', $2::jsonb)
                """,
                user_id,
                json.dumps({"task_id": created_task_id, "requires_approval": requires_approval}),
            )

            if not requires_approval and task_spec.get("run_immediately", False):
                claimed = await claim_task(conn, created_task_id)
                if claimed:
                    await execute_task(conn, claimed)
                    refreshed = await conn.fetchrow("SELECT status FROM tasks WHERE id=$1", task_row["id"])
                    if refreshed:
                        task_status = refreshed["status"]

        reply_text = plan_result["reply"]
        await conn.execute(
            """
            INSERT INTO messages (conversation_id, role, content, modality, metadata)
            VALUES ($1, 'assistant', $2, 'text', $3::jsonb)
            """,
            conv_id,
            reply_text,
            json.dumps({"task_id": created_task_id, "task_status": task_status}),
        )
        await conn.execute(
            "UPDATE conversations SET last_message_at=now() WHERE id=$1",
            conv_id,
        )

    return ChatResponse(
        reply=reply_text,
        conversation_id=str(conv_id),
        task_id=created_task_id,
        task_status=task_status,
    )


@app.get("/v1/tasks", dependencies=[Depends(require_client_token)])
async def list_tasks(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            """
            SELECT id, title, status, requires_approval, payload, error, created_at, finished_at
              FROM tasks
             WHERE user_id=$1
             ORDER BY created_at DESC LIMIT 50
            """,
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"tasks": [dict(r) for r in rows]}))


@app.post("/v1/tasks/{task_id}/approve", dependencies=[Depends(require_client_token)])
async def approve_task(task_id: UUID, user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        row = await conn.fetchrow(
            """
            UPDATE tasks
               SET status='pending',
                   requires_approval=FALSE,
                   approved_at=now(),
                   approved_by=$2
             WHERE id=$1 AND status='waiting_for_approval'
            RETURNING id, status
            """,
            task_id,
            uid,
        )
        if not row:
            raise HTTPException(status_code=404, detail="task not found or not awaiting approval")

        await conn.execute(
            "INSERT INTO audit_log (user_id, event, detail) VALUES ($1, 'task_approved', $2::jsonb)",
            uid,
            json.dumps({"task_id": str(task_id)}),
        )
    return JSONResponse(content=jsonable_encoder({"task": dict(row)}))


@app.post("/v1/tasks/{task_id}/cancel", dependencies=[Depends(require_client_token)])
async def cancel_task(task_id: UUID) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE tasks
               SET status='cancelled', finished_at=now()
             WHERE id=$1 AND status IN ('pending', 'waiting_for_approval', 'waiting_for_external')
            RETURNING id, status
            """,
            task_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="task cannot be cancelled")
    return JSONResponse(content=jsonable_encoder({"task": dict(row)}))


@app.get("/v1/agents", dependencies=[Depends(require_client_token)])
async def list_agents(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            "SELECT id, kind, name, instructions, enabled, created_at FROM agents WHERE user_id=$1 ORDER BY created_at DESC",
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"agents": [dict(r) for r in rows]}))


@app.post("/v1/agents", dependencies=[Depends(require_client_token)])
async def create_agent(req: AgentCreateRequest) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, req.user_id)
        row = await conn.fetchrow(
            """
            INSERT INTO agents (user_id, kind, name, instructions, permissions)
            VALUES ($1, $2, $3, $4, $5::jsonb)
            RETURNING id, kind, name, instructions, enabled, created_at
            """,
            uid,
            req.kind,
            req.name,
            req.instructions,
            json.dumps(req.permissions),
        )
    return JSONResponse(content=jsonable_encoder({"agent": dict(row)}))


@app.get("/v1/radar", dependencies=[Depends(require_client_token)])
async def list_radar(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            """
            SELECT id, kind, target, trigger_rule, active, next_run_at, last_run_at, last_result
              FROM radar_watches
             WHERE user_id=$1
             ORDER BY created_at DESC
            """,
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"watches": [dict(r) for r in rows]}))


@app.post("/v1/radar", dependencies=[Depends(require_client_token)])
async def create_radar(req: RadarCreateRequest) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, req.user_id)
        row = await conn.fetchrow(
            """
            INSERT INTO radar_watches (user_id, kind, target, trigger_rule, cadence_cron, next_run_at)
            VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, now())
            RETURNING id, kind, target, trigger_rule, active, next_run_at
            """,
            uid,
            req.kind,
            json.dumps(req.target),
            json.dumps(req.trigger_rule),
            req.cadence_cron,
        )
    return JSONResponse(content=jsonable_encoder({"watch": dict(row)}))


@app.post("/internal/wake", response_model=WakeResponse, dependencies=[Depends(require_internal_token)])
async def wake(req: WakeRequest) -> WakeResponse:
    pool = await get_pool()
    accepted = rejected = 0
    for job in req.jobs:
        try:
            async with pool.acquire() as conn:
                if job.kind == "task":
                    task = await claim_task(conn, str(job.id))
                    if task is None:
                        rejected += 1
                        continue
                    await execute_task(conn, task)
                elif job.kind == "radar":
                    watch = await conn.fetchrow(
                        "SELECT id, user_id, kind, target, trigger_rule, cadence_cron, next_run_at "
                        "FROM radar_watches WHERE id=$1::uuid AND active=TRUE AND next_run_at<=now()",
                        str(job.id),
                    )
                    if not watch:
                        rejected += 1
                        continue
                    await execute_radar(conn, dict(watch))
                accepted += 1
        except Exception:
            log.exception("job %s failed", job.id)
            rejected += 1
    return WakeResponse(accepted=accepted, rejected=rejected)


@app.get("/internal/find-due-jobs", dependencies=[Depends(require_internal_token)])
async def find_due_jobs() -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT kind, id, user_id FROM (
              (SELECT 'task'::text AS kind, id, user_id, created_at AS due_at
                 FROM tasks
                WHERE status='pending' AND requires_approval=FALSE
                ORDER BY created_at LIMIT 20)
              UNION ALL
              (SELECT 'radar'::text AS kind, id, user_id, next_run_at AS due_at
                 FROM radar_watches
                WHERE active=TRUE AND next_run_at IS NOT NULL AND next_run_at<=now()
                ORDER BY next_run_at LIMIT 20)
            ) AS due_jobs
            ORDER BY due_at
            """
        )
    return JSONResponse(content=jsonable_encoder({"jobs": [dict(row) for row in rows]}))
