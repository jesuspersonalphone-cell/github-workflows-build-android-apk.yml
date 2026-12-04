# DigiTwin — Full Implementation Bundle

This archive contains the connected DigiTwin starter stack:
- `01-db-and-scheduler/` — PostgreSQL 15+ schema and GitHub Actions / Cloudflare cron triggers.
- `02-manus-worker/` — Stateless FastAPI worker with `/v1/chat`, `/v1/tasks`, `/v1/radar`, `/v1/agents`, `/internal/find-due-jobs`, and `/internal/wake`.
- `03-android-shell/` — Kotlin/Compose mobile app wired to `/v1/chat` with configurable build URL and token support.
- `04-web-app/` — Next.js 14 App Router dashboard connected to the FastAPI backend API.
- `FINAL_HANDOFF.md` — deployment checklist, security notes, and remaining production considerations.
