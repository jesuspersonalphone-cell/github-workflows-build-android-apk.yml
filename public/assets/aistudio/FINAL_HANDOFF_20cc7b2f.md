# DIGITWIN — IMPLEMENTATION & DEPLOYMENT HANDOFF

## What is wired in this bundle
1. **DB & Scheduler (`01-db-and-scheduler/`)** — PostgreSQL schema (`users`, `agents`, `conversations`, `messages`, `tasks`, `task_steps`, `radar_watches`, `contributions`, `audit_log`) and cron runners for GitHub Actions and Cloudflare Workers.
2. **FastAPI Worker (`02-manus-worker/`)** —
   - `GET /healthz` — health probe.
   - `POST /v1/chat` — authenticates user/session, persists user & assistant messages, invokes OpenAI-compatible LLM (with deterministic fallback when no API key is set), creates tasks (`pending` for low-risk actions, `waiting_for_approval` for consequential actions), and executes low-risk tasks immediately.
   - `GET /v1/tasks`, `POST /v1/tasks/{task_id}/approve`, `POST /v1/tasks/{task_id}/cancel` — task management and human-in-the-loop approval endpoints.
   - `GET /v1/agents`, `POST /v1/agents` — specialized agent management.
   - `GET /v1/radar`, `POST /v1/radar` — proactive radar watch management.
   - `GET /internal/find-due-jobs` & `POST /internal/wake` — internal scheduler endpoints supporting `echo`, `noop`, `http_check`, `summarize_text`, and `external_action`, plus active HTTP keyword evaluation in `execute_radar`.
3. **Android Shell (`03-android-shell/`)** — Jetpack Compose chat UI wired to `POST /v1/chat` via `BuildConfig.WORKER_BASE_URL` and session token header.
4. **Web App (`04-web-app/`)** — Next.js dashboard connected to `/v1/agents`, `/v1/radar`, `/v1/tasks`, and `/v1/chat` with task approval/cancellation controls.

## Deployment Checklist
1. **Database:** Provision PostgreSQL 15+ and run `psql "$DATABASE_URL" -f 01-db-and-scheduler/db/schema.sql`.
2. **Worker (`02-manus-worker/`):** Copy `.env.example` to `.env`, set `DATABASE_URL`, `MANUS_WORKER_TOKEN`, `CLIENT_API_TOKEN`, and optionally `OPENAI_API_KEY`. Run with `uvicorn main:app --host 0.0.0.0 --port 8080` or Docker.
3. **Scheduler (`01-db-and-scheduler/`):** Set `MANUS_WORKER_URL` and `MANUS_WORKER_TOKEN` secrets in GitHub Actions or Cloudflare Workers.
4. **Web App (`04-web-app/`):** Set `NEXT_PUBLIC_WORKER_URL` and `NEXT_PUBLIC_CLIENT_TOKEN` in `.env.local`, then run `npm install && npm run dev`.
5. **Android App (`03-android-shell/`):** Configure `WORKER_BASE_URL` in `app/build.gradle.kts` (defaults to `http://10.0.2.2:8080` for Android Emulator) and build in Android Studio.

## Non-Negotiable Safeguards
- Consequential actions (`send`, `spend`, `book`, `delete`) default to `requires_approval = TRUE` (`waiting_for_approval`) and are never auto-executed by `/internal/find-due-jobs`.
- Replace static demo client tokens with short-lived per-user JWT/OAuth tokens before public release.
