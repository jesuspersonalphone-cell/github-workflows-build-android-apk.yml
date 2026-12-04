from __future__ import annotations
import json
import logging
from typing import Any

import httpx
from asyncpg import Connection

log = logging.getLogger("digitwin.tasks")


async def claim_task(conn: Connection, task_id: str) -> dict[str, Any] | None:
    row = await conn.fetchrow(
        """
        UPDATE tasks
           SET status='processing', started_at=COALESCE(started_at, now())
         WHERE id=$1::uuid AND status='pending' AND requires_approval=FALSE
        RETURNING id, user_id, agent_id, conversation_id, title, payload,
                  status, requires_approval
        """,
        task_id,
    )
    return dict(row) if row else None


async def execute_task(conn: Connection, task: dict[str, Any]) -> None:
    steps = (task.get("payload") or {}).get("steps", [])
    if isinstance(steps, str):
        steps = json.loads(steps)

    try:
        for index, step in enumerate(steps):
            action = step.get("action", "unknown")
            output = await _dispatch(action, step.get("input", {}))
            await conn.execute(
                """
                INSERT INTO task_steps (task_id, step_index, action, input, output, status, finished_at)
                VALUES ($1::uuid, $2, $3, $4::jsonb, $5::jsonb, 'ok', now())
                ON CONFLICT (task_id, step_index) DO NOTHING
                """,
                str(task["id"]),
                index,
                action,
                json.dumps(step.get("input", {})),
                json.dumps(output),
            )
        await conn.execute(
            "UPDATE tasks SET status='completed', finished_at=now() WHERE id=$1::uuid",
            str(task["id"]),
        )
    except Exception as exc:
        log.exception("task %s failed", task["id"])
        await conn.execute(
            "UPDATE tasks SET status='failed', error=$2, finished_at=now() WHERE id=$1::uuid",
            str(task["id"]),
            str(exc)[:4000],
        )


async def _dispatch(action: str, inputs: dict[str, Any]) -> dict[str, Any]:
    if action in ("echo", "noop"):
        return {"echo": inputs}
    if action == "summarize_text":
        text = str(inputs.get("text", ""))
        return {"summary": text[:280], "char_count": len(text)}
    if action == "http_check":
        url = inputs.get("url")
        if not url or not str(url).startswith(("http://", "https://")):
            raise ValueError("http_check requires a valid http(s) url")
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            resp = await client.get(str(url))
            return {"url": str(url), "status_code": resp.status_code, "ok": resp.is_success}
    if action == "external_action":
        return {"status": "approved_and_recorded", "details": inputs}
    raise ValueError(f"unknown action: {action}")


async def execute_radar(conn: Connection, watch: dict[str, Any]) -> None:
    target = watch.get("target") or {}
    if isinstance(target, str):
        target = json.loads(target)
    trigger_rule = watch.get("trigger_rule") or {}
    if isinstance(trigger_rule, str):
        trigger_rule = json.loads(trigger_rule)

    result: dict[str, Any] = {"evaluated": True, "triggered": False}
    url = target.get("url")
    if url and str(url).startswith(("http://", "https://")):
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                resp = await client.get(str(url))
                body = resp.text
                contains_keyword = trigger_rule.get("contains")
                triggered = bool(contains_keyword and str(contains_keyword).lower() in body.lower())
                result = {
                    "evaluated": True,
                    "url": str(url),
                    "status_code": resp.status_code,
                    "triggered": triggered,
                }
                if triggered:
                    await conn.execute(
                        """
                        INSERT INTO tasks (user_id, title, payload, status, requires_approval)
                        VALUES ($1, $2, $3::jsonb, 'pending', FALSE)
                        """,
                        watch["user_id"],
                        f"Radar Alert: {watch['kind']}",
                        json.dumps({"steps": [{"action": "echo", "input": result}]}),
                    )
        except Exception as exc:
            result = {"evaluated": False, "error": str(exc)[:500]}

    await conn.execute(
        """
        UPDATE radar_watches
           SET last_run_at=now(),
               next_run_at=now() + interval '5 minutes',
               last_result=$2::jsonb
         WHERE id=$1::uuid
        """,
        str(watch["id"]),
        json.dumps(result),
    )
