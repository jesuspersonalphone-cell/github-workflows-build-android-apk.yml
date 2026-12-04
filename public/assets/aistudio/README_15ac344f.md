# Option 1 — Database & External Scheduler

PostgreSQL schema for user data, messages, tasks, task steps, radar watches, contributions, and audit events, plus scheduler examples that wake the stateless worker.

## Apply
1. Provision PostgreSQL 15 or later.
2. Run `psql "$DATABASE_URL" -f db/schema.sql` from this directory.
3. Configure `MANUS_WORKER_URL` and `MANUS_WORKER_TOKEN` as GitHub Actions secrets.
4. Enable `.github/workflows/digitwin-radar-cron.yml` in the repository.
