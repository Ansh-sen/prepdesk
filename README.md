# Prepdesk

Prepdesk is a Hindi-first, bilingual examination-preparation platform. The repository keeps the existing browser app at the root and introduces the new React/FastAPI monorepo foundation alongside it.

## Phase 2 status

- React + TypeScript + Vite + Tailwind frontend in `frontend/`.
- FastAPI modular-monolith backend in `backend/`.
- SQLAlchemy 2.0 models and Alembic migration foundation.
- PostgreSQL connection configuration via `DATABASE_URL`; no credentials are embedded in source.
- Versioned health endpoint: `GET /api/v1/health`. It returns HTTP 200 only when the configured database is reachable.
- OpenAPI documentation at `/docs`.
- JWT access/refresh authentication, Argon2id password hashing, refresh rotation and revocation, HttpOnly refresh cookies, CSRF protection, RBAC, student profiles, password changes, account deletion, and super-admin user management are implemented.
- Phase 2 does not add PDF ingestion, examination workflows, AI, institute operations, or third-party email delivery.

See [Architecture](docs/architecture.md), [Database design](docs/database.md), and the [Phase 1 design baseline](docs/phase-1-architecture.md).

## Prerequisites

- Python 3.11 or newer
- Node.js 20.19+ or 22.12+ (Vite 8 requirement)
- PostgreSQL 15+ or Docker Compose

## Local setup (Windows PowerShell)

From the repository root:

```powershell
Copy-Item .env.example .env
# Edit .env and replace POSTGRES_PASSWORD. Keep DATABASE_URL in sync.
docker compose up -d db

python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -e "backend[dev]"
backend\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
backend\.venv\Scripts\python.exe -m uvicorn prepdesk.main:app --app-dir backend\src --reload
```

In another terminal:

```powershell
Set-Location frontend
npm ci
npm run dev
```

The frontend is served at `http://localhost:5173`; the API is at `http://localhost:8000`; OpenAPI is at `http://localhost:8000/docs`. To run migrations from the backend directory instead, use `alembic upgrade head`.

The commands above assume Docker Compose is available. If PostgreSQL is already running locally, skip `docker compose up -d db`. Set `DATABASE_URL` and `CORS_ORIGINS` in the root `.env` for a different local setup.

## Development checks

```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests
Set-Location frontend
npm run build
npm run lint
```

The backend tests use in-memory SQLite to verify ORM mappings, relational constraints, API health behavior, CORS, and OpenAPI. A live PostgreSQL connection and migration run require an available PostgreSQL server.

### Phase 2 environment

Set `JWT_SECRET` to a cryptographically random value with at least 32 characters. Set `COOKIE_SECURE=true` and `CSRF_COOKIE_SECURE=true` for HTTPS deployments. Local development defaults to non-secure cookies for HTTP.

Phase 2 authentication endpoints are available under `/api/v1/auth`, student endpoints under `/api/v1/users`, and super-admin endpoints under `/api/v1/admin`.

## Existing browser application

The pre-existing root-level `index.html`, `app.js`, and `styles.css` remain untouched. The new frontend is isolated in `frontend/`; no user data is migrated or uploaded automatically.
