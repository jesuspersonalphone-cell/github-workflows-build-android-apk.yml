#!/usr/bin/env python3
"""Build digitwin-full-implementation.zip (Options 1–4 + final handoff).

Usage:
    python3 build_digitwin.py [--output PATH]

This creates a source-code starter bundle. It does not deploy services or
include production credentials, a Gradle wrapper JAR, generated APKs, or a
working /v1/chat integration. See FINAL_HANDOFF.md inside the archive.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ZIP_NAME = "digitwin-full-implementation.zip"

FILES: dict[str, str] = {
    "README.md": """# DigiTwin — Full Implementation Starter Bundle

This archive contains four foundational starter options: PostgreSQL and an external scheduler, a stateless FastAPI worker, an Android/Compose shell, and a Next.js shell. They are not a complete production system and are not automatically connected. Read `FINAL_HANDOFF.md` before deployment.

## Contents
- `01-db-and-scheduler/` — PostgreSQL schema and GitHub Actions / Cloudflare cron examples.
- `02-manus-worker/` — FastAPI worker for health, internal wake, and due-job lookup.
- `03-android-shell/` — Kotlin/Compose demo shell; endpoint and authentication remain placeholders.
- `04-web-app/` — Next.js dashboard stubs.
- `FINAL_HANDOFF.md` — prioritized integration and deployment steps.

## Security and deployment
Do not put production secrets in source code or a mobile APK. The sample worker token is a placeholder. The Android client does not have a production authentication design. Consequential actions must require explicit user approval. External content is untrusted input. The WhatsApp accessibility service is a non-automating skeleton and must not be extended without resolving the policy and consent requirements described in the handoff.
""",

    "FINAL_HANDOFF.md": """# DIGITWIN — FINAL IMPLEMENTATION HANDOFF

## Status
This bundle contains starter scaffolds for:
1. **DB & scheduler** — PostgreSQL schema plus GitHub Actions / Cloudflare cron examples.
2. **Manus VM worker** — FastAPI service with `/healthz`, `/internal/wake`, and `/internal/find-due-jobs`.
3. **Android shell** — Kotlin/Compose chat UI and a non-automating Accessibility Service skeleton.
4. **Web app shell** — Next.js dashboard stubs.

These parts are not wired end-to-end. Specifically:
- The Android client's URL is a placeholder and the client is not production-authenticated.
- The worker does **not** implement `/v1/chat`; the Android client expects it but cannot work until that route is added.
- The web app does not call the worker API.
- Task execution supports a no-op `echo` step only. Other action types are placeholders.
- The radar example advances its next-run time but does not evaluate external data or trigger rules.
- The bundle does not include a Gradle wrapper JAR or a built APK.

## Recommended next steps, in order

### 1. Deploy Option 2 and verify health
Provision an authorized worker environment, configure its database URL and a strong worker token through a secret manager, build the Docker image in `02-manus-worker/`, and deploy it. Verify `GET /healthz` returns `{"status":"ok"}`. Do not expose internal endpoints publicly without appropriate network controls and authentication.

### 2. Apply the schema and enable the scheduler
Apply `01-db-and-scheduler/db/schema.sql` to the intended PostgreSQL database. Configure the scheduler secrets described in its README and enable the workflow. Insert a test pending task with an `echo` step, then verify it completes after the worker claims it. The sample scheduler and worker need environment-specific review before production.

### 3. Add `/v1/chat` to the worker
The Android client expects `POST /v1/chat` with `{ "user_id": "…", "text": "…" }` and a response containing `{ "reply": "…" }`. Implement authentication, input validation, message persistence, model invocation, error handling, and any task creation. Keep approval-required actions in a waiting state; do not auto-execute them. Never expose a privileged server API key to the mobile client.

### 4. Wire and test Option 3
Set the worker URL through a build-time configuration mechanism suitable for a demo. Do not embed a reusable production bearer token in `BuildConfig` or an APK: values embedded in a mobile app can be extracted. Design a user/session authentication flow before production. Generate the Gradle wrapper in Android Studio or with a local Gradle installation, build, install, and test only after `/v1/chat` exists.

### 5. Implement the execution router (local vs. cloud)
Define a target for each task step, a device registration/session model, polling or push delivery, result submission, retry/idempotency behavior, and user-visible approval checkpoints. Treat local device capabilities as untrusted and require explicit confirmation for consequential actions.

### 6. Resolve WhatsApp and distribution decisions
The accessibility service is only a skeleton. It does not read or send messages. Resolve the intended WhatsApp access method, platform terms, user consent, accessibility-policy requirements, and distribution approach before implementing related behavior. Do not add auto-send or bypass user approval.

## Open decisions
Confirm release-1 scope, WhatsApp access method, sideload vs. store distribution, the local/cloud execution design, service plan/cost constraints, and worker sleep/background behavior for the selected deployment.

## Non-negotiable safeguards
- Require explicit user confirmation for consequential actions (send, spend, book, delete).
- Treat email, webpages, uploads, and other external content as untrusted input.
- Do not invent pricing, deadlines, or owners.
- Do not add WhatsApp automation until the access method and policy review are resolved.
""",

    "01-db-and-scheduler/README.md": """# Option 1 — Database & External Scheduler

PostgreSQL schema for user data, messages, tasks, task steps, radar watches, contributions, and audit events, plus scheduler examples that wake the stateless worker.

## Apply
1. Provision PostgreSQL 15 or later.
2. Run `psql "$DATABASE_URL" -f db/schema.sql` from this directory.
3. Configure `MANUS_WORKER_URL`, `MANUS_WORKER_TOKEN`, and `DATABASE_URL` as GitHub Actions secrets.
4. Enable `.github/workflows/digitwin-radar-cron.yml` in the repository.

The GitHub example runs every five minutes. The worker must be reachable at the configured URL. Review database network access, TLS, secret handling, retries, and concurrency before production. Tasks requiring approval are deliberately excluded from automatic due-task selection.
""",

    "01-db-and-scheduler/db/schema.sql": """-- DigiTwin starter schema (PostgreSQL 15+)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  locale TEXT NOT NULL DEFAULT 'es-MX',
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','ultra')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  instructions TEXT,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX agents_user_idx ON agents(user_id);

CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('android','whatsapp','web')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ
);
CREATE INDEX conversations_user_idx ON conversations(user_id);

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system')),
  content TEXT NOT NULL,
  modality TEXT NOT NULL DEFAULT 'text' CHECK (modality IN ('text','voice','image','pdf','other')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages(conversation_id, created_at);

CREATE TABLE tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','waiting_for_approval','waiting_for_external','completed','failed','cancelled')),
  requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tasks_user_status_idx ON tasks(user_id, status);
CREATE INDEX tasks_status_idx ON tasks(status);

CREATE TABLE task_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step_index INT NOT NULL,
  action TEXT NOT NULL,
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  output JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('ok','failed','skipped')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  UNIQUE (task_id, step_index)
);

CREATE TABLE radar_watches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  target JSONB NOT NULL,
  trigger_rule JSONB NOT NULL,
  cadence_cron TEXT,
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  last_result JSONB,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX radar_watches_due_idx ON radar_watches(active, next_run_at);

CREATE TABLE contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contributor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  moderation_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX contributions_status_idx ON contributions(status);

CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER tasks_updated BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
""",

    "01-db-and-scheduler/.github/workflows/digitwin-radar-cron.yml": """name: digitwin-radar-cron

on:
  schedule:
    - cron: "*/5 * * * *"
  workflow_dispatch:

jobs:
  wake-worker:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: 01-db-and-scheduler/scheduler
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - name: Install dependencies
        run: npm install --no-package-lock
      - name: Run radar cron
        env:
          MANUS_WORKER_URL: ${{ secrets.MANUS_WORKER_URL }}
          MANUS_WORKER_TOKEN: ${{ secrets.MANUS_WORKER_TOKEN }}
        run: npx tsx radar-cron.ts
""",

    "01-db-and-scheduler/scheduler/radar-cron.ts": """/**
 * GitHub Actions cron body (Node 20). The worker's authenticated
 * /internal/find-due-jobs endpoint queries PostgreSQL, then /internal/wake
 * claims and processes the returned jobs.
 */
const { MANUS_WORKER_URL, MANUS_WORKER_TOKEN } = process.env;
if (!MANUS_WORKER_URL || !MANUS_WORKER_TOKEN) {
  throw new Error("Missing MANUS_WORKER_URL or MANUS_WORKER_TOKEN");
}

async function main(): Promise<void> {
  const headers = { authorization: `Bearer ${MANUS_WORKER_TOKEN}` };
  const due = await fetch(`${MANUS_WORKER_URL}/internal/find-due-jobs`, { headers });
  if (!due.ok) throw new Error(`find-due-jobs failed: ${due.status} ${await due.text()}`);
  const data = (await due.json()) as { jobs?: unknown[] };
  const jobs = data.jobs ?? [];
  if (jobs.length === 0) {
    console.log("No due jobs.");
    return;
  }
  const wake = await fetch(`${MANUS_WORKER_URL}/internal/wake`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ jobs }),
  });
  if (!wake.ok) throw new Error(`wake failed: ${wake.status} ${await wake.text()}`);
  console.log(`Worker accepted wake request for ${jobs.length} job(s).`);
}

main().catch((err) => {
  console.error("radar cron failed:", err);
  process.exitCode = 1;
});
""",

    "01-db-and-scheduler/scheduler/package.json": """{
  "name": "digitwin-radar-cron",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": { "start": "tsx radar-cron.ts" },
  "dependencies": { "tsx": "^4.19.2" }
}
""",

    "01-db-and-scheduler/scheduler/cloudflare-cron.ts": """/** Cloudflare Worker cron alternative. */
export interface Env {
  MANUS_WORKER_URL: string;
  MANUS_WORKER_TOKEN: string;
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    const headers = { authorization: `Bearer ${env.MANUS_WORKER_TOKEN}` };
    const due = await fetch(`${env.MANUS_WORKER_URL}/internal/find-due-jobs`, { headers });
    if (!due.ok) throw new Error(`find-due-jobs failed: ${due.status}`);
    const data = (await due.json()) as { jobs?: unknown[] };
    const jobs = data.jobs ?? [];
    if (jobs.length === 0) return;
    const wake = await fetch(`${env.MANUS_WORKER_URL}/internal/wake`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ jobs }),
    });
    if (!wake.ok) throw new Error(`wake failed: ${wake.status}`);
  },
};
""",

    "01-db-and-scheduler/scheduler/wrangler.toml": """name = "digitwin-radar-cron"
main = "cloudflare-cron.ts"
compatibility_date = "2024-06-01"

[triggers]
crons = ["*/5 * * * *"]
""",

    "02-manus-worker/README.md": """# Option 2 — Stateless FastAPI Worker

## Files
`main.py`, `tasks.py`, `db.py`, `models.py`, `config.py`, `requirements.txt`, `Dockerfile`, and `.env.example`.

## Local run
```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env  # edit with local development values
uvicorn main:app --reload --port 8080
```

## Docker
```sh
docker build -t digitwin-worker .
docker run --env-file .env -p 8080:8080 digitwin-worker
```

Verify `GET /healthz`. The internal routes require a bearer token. Protect the service with appropriate network controls and a secret manager before deployment. `/v1/chat` is not implemented in this starter.
""",

    "02-manus-worker/main.py": '''from __future__ import annotations
import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from config import settings
from db import close_pool, get_pool
from models import Job, WakeRequest, WakeResponse
from tasks import claim_task, execute_radar, execute_task

logging.basicConfig(level=settings.log_level)
log = logging.getLogger("digitwin.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await get_pool()
    yield
    await close_pool()


app = FastAPI(title="DigiTwin Manus Worker", lifespan=lifespan)


async def require_token(authorization: str | None = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    if authorization.removeprefix("Bearer ") != settings.manus_worker_token:
        raise HTTPException(status_code=403, detail="bad token")


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/internal/wake", response_model=WakeResponse, dependencies=[Depends(require_token)])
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


@app.get("/internal/find-due-jobs", dependencies=[Depends(require_token)])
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
''',

    "02-manus-worker/tasks.py": '''from __future__ import annotations
import json
import logging
from typing import Any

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
                str(task["id"]), index, action,
                json.dumps(step.get("input", {})), json.dumps(output),
            )
        await conn.execute(
            "UPDATE tasks SET status='completed', finished_at=now() WHERE id=$1::uuid",
            str(task["id"]),
        )
    except Exception as exc:
        log.exception("task %s failed", task["id"])
        await conn.execute(
            "UPDATE tasks SET status='failed', error=$2, finished_at=now() WHERE id=$1::uuid",
            str(task["id"]), str(exc)[:4000],
        )


async def _dispatch(action: str, inputs: dict[str, Any]) -> dict[str, Any]:
    if action in ("echo", "noop"):
        return {"echo": inputs}
    if action == "calendar_create":
        raise NotImplementedError("calendar_create is not wired")
    raise ValueError(f"unknown action: {action}")


async def execute_radar(conn: Connection, watch: dict[str, Any]) -> None:
    # Placeholder: this records a run only; it does not evaluate trigger_rule.
    await conn.execute(
        """
        UPDATE radar_watches
           SET last_run_at=now(), next_run_at=now() + interval '5 minutes',
               last_result=$2::jsonb
         WHERE id=$1::uuid
        """,
        str(watch["id"]), json.dumps({"evaluated": False, "note": "starter placeholder"}),
    )
''',

    "02-manus-worker/db.py": '''from __future__ import annotations
import asyncpg
from config import settings

_pool: asyncpg.Pool | None = None


async def get_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            dsn=settings.database_url, min_size=1, max_size=5, command_timeout=30
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
''',

    "02-manus-worker/models.py": '''from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field


class Job(BaseModel):
    kind: Literal["task", "radar"]
    id: UUID
    user_id: UUID


class WakeRequest(BaseModel):
    jobs: list[Job] = Field(max_length=100)


class WakeResponse(BaseModel):
    accepted: int
    rejected: int
''',

    "02-manus-worker/config.py": '''from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str
    manus_worker_token: str
    port: int = 8080
    log_level: str = "INFO"


settings = Settings()
''',

    "02-manus-worker/requirements.txt": """fastapi==0.115.6
uvicorn[standard]==0.34.0
pydantic==2.10.4
pydantic-settings==2.7.0
asyncpg==0.30.0
""",

    "02-manus-worker/.env.example": """DATABASE_URL=postgresql://digitwin:change-me@localhost:5432/digitwin
MANUS_WORKER_TOKEN=replace-with-a-long-random-secret
PORT=8080
LOG_LEVEL=INFO
""",

    "02-manus-worker/Dockerfile": """FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8080/healthz')" || exit 1
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080"]
""",

    "03-android-shell/README.md": """# Option 3 — Android Shell

Kotlin / Jetpack Compose starter app, package `com.aplusglobal.digitwin`.

## Prerequisites
Android Studio, JDK 17, and Android SDK 34. The source archive intentionally omits the generated Gradle wrapper JAR and APK. Open the project in Android Studio or generate a wrapper with a local Gradle installation before using `./gradlew assembleDebug`.

## Important limitations
`ManusClient.kt` uses an example URL and placeholder token. The worker has no `/v1/chat` route yet. Do not place a reusable production bearer token in the APK; mobile app constants can be extracted. Implement a user/session authentication design before connecting a real account. Accessibility is not active until the user explicitly enables it in Android settings. The included service is a skeleton and does not read or send messages.

## Build
Open this directory in Android Studio and sync Gradle, or after generating a wrapper run `./gradlew assembleDebug`. A debug APK is normally written to `app/build/outputs/apk/debug/app-debug.apk`.
""",

    "03-android-shell/settings.gradle.kts": """pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "DigiTwin"
include(":app")
""",

    "03-android-shell/build.gradle.kts": """plugins {
    id("com.android.application") version "8.5.0" apply false
    id("org.jetbrains.kotlin.android") version "2.0.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.0" apply false
}
""",

    "03-android-shell/app/build.gradle.kts": """plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.aplusglobal.digitwin"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.aplusglobal.digitwin"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
""",

    "03-android-shell/app/proguard-rules.pro": "# DigiTwin starter: add app-specific rules only when needed.\n",

    "03-android-shell/app/src/main/AndroidManifest.xml": """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="false"
        android:label="DigiTwin"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <service
            android:name=".DigiTwinAccessibilityService"
            android:exported="false"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>
    </application>
</manifest>
""",

    "03-android-shell/app/src/main/res/xml/accessibility_service_config.xml": """<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeViewClicked|typeViewFocused|typeWindowStateChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:notificationTimeout="100"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_description" />
""",

    "03-android-shell/app/src/main/res/values/strings.xml": """<resources>
    <string name="app_name">DigiTwin</string>
    <string name="accessibility_description">DigiTwin accessibility service starter. It does not automatically read or send messages.</string>
</resources>
""",

    "03-android-shell/app/src/main/java/com/aplusglobal/digitwin/MainActivity.kt": """package com.aplusglobal.digitwin

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import com.aplusglobal.digitwin.ui.ChatScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { MaterialTheme { Surface { ChatScreen() } } }
    }
}
""",

    "03-android-shell/app/src/main/java/com/aplusglobal/digitwin/ui/ChatScreen.kt": """package com.aplusglobal.digitwin.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.aplusglobal.digitwin.net.ManusClient
import kotlinx.coroutines.launch

private data class Msg(val fromUser: Boolean, val text: String)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen() {
    val scope = rememberCoroutineScope()
    var input by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    val messages = remember { mutableStateListOf<Msg>() }
    Scaffold(
        topBar = { TopAppBar(title = { Text("DigiTwin") }) },
        bottomBar = {
            Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = input,
                    onValueChange = { input = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Ask DigiTwin to do something…") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    enabled = !sending,
                )
                Spacer(Modifier.width(8.dp))
                Button(
                    enabled = input.isNotBlank() && !sending,
                    onClick = {
                        val text = input.trim()
                        input = ""
                        messages += Msg(true, text)
                        sending = true
                        scope.launch {
                            try {
                                messages += Msg(false, ManusClient.sendMessage("demo-user", text))
                            } catch (e: Exception) {
                                messages += Msg(false, "Demo connection unavailable: ${e.message}")
                            } finally { sending = false }
                        }
                    },
                ) { Text("Send") }
            }
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding).padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(messages) { message ->
                Card(Modifier.fillMaxWidth()) {
                    Text(message.text, Modifier.padding(12.dp), style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
    }
}
""",

    "03-android-shell/app/src/main/java/com/aplusglobal/digitwin/net/ManusClient.kt": """package com.aplusglobal.digitwin.net

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** Demo-only client. Replace the URL and implement user/session auth before use. */
object ManusClient {
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()
    private const val BASE_URL = "https://REPLACE-ME.example"

    suspend fun sendMessage(userId: String, text: String): String = withContext(Dispatchers.IO) {
        val body = JSONObject().put("user_id", userId).put("text", text)
            .toString().toRequestBody("application/json".toMediaType())
        val request = Request.Builder()
            .url("$BASE_URL/v1/chat")
            .post(body)
            .build()
        http.newCall(request).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) error("Worker error ${response.code}: $raw")
            JSONObject(raw).optString("reply", "(no reply)")
        }
    }
}
""",

    "03-android-shell/app/src/main/java/com/aplusglobal/digitwin/DigiTwinAccessibilityService.kt": """package com.aplusglobal.digitwin

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/** Non-automating skeleton. No message reading or sending is implemented. */
class DigiTwinAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() { /* intentionally empty */ }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { /* intentionally empty */ }
    override fun onInterrupt() { /* intentionally empty */ }
}
""",

    "04-web-app/README.md": """# Option 4 — Web App Shell

Next.js App Router dashboard starter with stub routes for Home, Agents, Radar, and Tasks.

## Run
```sh
npm install
npm run dev
```
Then open http://localhost:3000. For deployment, import this directory into your hosting provider and set the project root to `04-web-app`. The pages are UI stubs and do not call the worker API.
""",

    "04-web-app/package.json": """{
  "name": "digitwin-web",
  "version": "0.1.0",
  "private": true,
  "scripts": { "dev": "next dev", "build": "next build", "start": "next start", "lint": "next lint" },
  "dependencies": { "next": "14.2.3", "react": "18.3.1", "react-dom": "18.3.1" },
  "devDependencies": {
    "@types/node": "20.14.2",
    "@types/react": "18.3.3",
    "@types/react-dom": "18.3.0",
    "autoprefixer": "10.4.19",
    "postcss": "8.4.38",
    "tailwindcss": "3.4.4",
    "typescript": "5.4.5"
  }
}
""",

    "04-web-app/next.config.js": """/** @type {import('next').NextConfig} */
const nextConfig = { reactStrictMode: true };
module.exports = nextConfig;
""",

    "04-web-app/tsconfig.json": """{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "es2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
""",

    "04-web-app/tailwind.config.js": """/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./pages/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
};
""",

    "04-web-app/postcss.config.js": """module.exports = { plugins: { tailwindcss: {}, autoprefixer: {} } };
""",

    "04-web-app/app/globals.css": """@tailwind base;
@tailwind components;
@tailwind utilities;
""",

    "04-web-app/app/layout.tsx": """import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "DigiTwin",
  description: "AI personal execution assistant",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <header className="border-b bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
            <a href="/" className="font-bold">DigiTwin</a>
            <nav className="flex gap-4 text-sm">
              <a href="/">Home</a><a href="/agents">Agents</a>
              <a href="/radar">Radar</a><a href="/tasks">Tasks</a>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
""",

    "04-web-app/app/page.tsx": """export default function Home() {
  return (
    <section>
      <h1 className="text-3xl font-bold">DigiTwin Dashboard</h1>
      <p className="mt-3 text-slate-600">Manage your agents, radar rules, and task history here.</p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        <li className="rounded-lg border bg-white p-4"><a href="/agents" className="font-medium">Agents →</a><p className="text-sm text-slate-500">Create and configure agents.</p></li>
        <li className="rounded-lg border bg-white p-4"><a href="/radar" className="font-medium">Radar →</a><p className="text-sm text-slate-500">Monitor configured signals.</p></li>
        <li className="rounded-lg border bg-white p-4"><a href="/tasks" className="font-medium">Tasks →</a><p className="text-sm text-slate-500">See execution statuses.</p></li>
      </ul>
    </section>
  );
}
""",

    "04-web-app/app/agents/page.tsx": """export default function AgentsPage() {
  return <section><h1 className="text-2xl font-bold">Agents</h1><p className="mt-3 text-slate-600">Agent management stub.</p></section>;
}
""",

    "04-web-app/app/radar/page.tsx": """export default function RadarPage() {
  return <section><h1 className="text-2xl font-bold">Proactive Radar</h1><p className="mt-3 text-slate-600">Radar watches stub.</p></section>;
}
""",

    "04-web-app/app/tasks/page.tsx": """export default function TasksPage() {
  return <section><h1 className="text-2xl font-bold">Tasks</h1><p className="mt-3 text-slate-600">Task statuses stub.</p></section>;
}
""",
}


def build_zip(output: Path) -> None:
    """Write all starter files directly into a deterministic ZIP archive."""
    output.parent.mkdir(parents=True, exist_ok=True)
    if not FILES:
        raise RuntimeError("No bundle files were configured")
    if len(FILES) != len(set(FILES)):
        raise RuntimeError("Duplicate archive paths detected")

    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, contents in sorted(FILES.items()):
            info = ZipInfo(name, date_time=(2024, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, contents.rstrip() + "\n")

    print(f"Created {output} ({len(FILES)} files)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output", type=Path,
        default=Path(__file__).resolve().parent / ZIP_NAME,
        help=f"output ZIP path (default: next to this script as {ZIP_NAME})",
    )
    args = parser.parse_args()
    build_zip(args.output)


if __name__ == "__main__":
    main()
