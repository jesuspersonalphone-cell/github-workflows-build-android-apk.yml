# Option 2 — Stateless FastAPI Worker

## Endpoints
- `GET /healthz` — Health check.
- `POST /v1/chat` — Conversational AI orchestrator, message persistence, and task creation.
- `GET /v1/tasks` — List user tasks.
- `POST /v1/tasks/{task_id}/approve` — Approve a `waiting_for_approval` task and queue execution.
- `POST /v1/tasks/{task_id}/cancel` — Cancel a task.
- `GET /v1/agents`, `POST /v1/agents` — Manage specialized AI agents.
- `GET /v1/radar`, `POST /v1/radar` — Manage proactive radar watches.
- `GET /internal/find-due-jobs` — Scheduler query for due tasks and radar watches.
- `POST /internal/wake` — Execute claimed tasks and evaluate radar triggers.

## Local run
```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --reload --port 8080
```
