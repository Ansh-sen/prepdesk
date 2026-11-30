# Prepdesk

Prepdesk is a Hindi-first, bilingual examination-preparation platform. The repository keeps the existing browser app at the root and introduces the new React + FastAPI + PostgreSQL modular-monolith foundation alongside it.

## Prerequisites

- Docker Desktop with WSL 2 backend (recommended full-stack development)
- For hybrid local runs outside Docker:
  - Python 3.11+ (`backend/.venv`)
  - Node.js 20.19+ or 22.12+ (Vite 8 requirement)

## Environment setup

From the repository root (`D:\pywhatkit\prepdesk`):

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set real local values for:

- `POSTGRES_PASSWORD` (use URL-safe characters so `DATABASE_URL` stays valid)
- `DATABASE_URL` (keep password in sync; use `127.0.0.1` on Windows so connections do not stall on IPv6 `::1` fallback)
- `JWT_SECRET` (at least 32 random characters; startup fails if missing or left as a placeholder)

## Option 1: Full Docker development (recommended)

Start PostgreSQL, FastAPI backend (with automatic `alembic upgrade head`), document worker (with PyMuPDF + Tesseract Hindi/English OCR), and Vite frontend:

```powershell
docker compose up -d --build
```

Check container status and health:

```powershell
docker compose ps
```

Services (bound to `127.0.0.1` only):

- Frontend: `http://localhost:5173` (or `http://127.0.0.1:5173`)
- Backend API: `http://localhost:8000` (OpenAPI at `http://localhost:8000/docs`, health at `http://localhost:8000/api/v1/health`)
- PostgreSQL: `127.0.0.1:5432` (internal containers connect via `db:5432`)

Stop services without removing PostgreSQL data:

```powershell
docker compose stop
# or remove containers while keeping the prepdesk-postgres volume:
docker compose down
```

> Never run `docker compose down -v` unless you intentionally want to destroy the PostgreSQL database volume.

View logs:

```powershell
docker compose logs -f backend
docker compose logs -f worker
docker compose logs -f db
docker compose logs -f frontend
```

Run migrations inside Docker:

```powershell
docker compose exec backend alembic upgrade head
docker compose exec backend alembic current
```

## Option 2: Hybrid local development (PostgreSQL in Docker, backend & frontend on Windows)

Start only PostgreSQL in Docker:

```powershell
docker compose up -d db --wait
```

Prepare and run the backend (from the repository root):

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
backend\.venv\Scripts\python.exe -m pip install -e backend --no-deps
backend\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
backend\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini current
backend\.venv\Scripts\python.exe -m uvicorn prepdesk.main:app --app-dir backend\src --reload
```

Optional separate worker process when `PROCESSING_MODE=worker` (otherwise `PROCESSING_MODE=inline` handles uploads in-process):

```powershell
backend\.venv\Scripts\python.exe -m prepdesk.worker
```

In another terminal, start the frontend:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Vite proxies `/api` requests to `http://localhost:8000` (`VITE_API_PROXY_TARGET`), so authentication cookies and CSRF protection stay same-origin.

## Verification & checks

Backend unit/API tests (locally or inside Docker):

```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
# or inside Docker:
docker compose exec backend pytest -v
```

Frontend lint and production build:

```powershell
Set-Location frontend
npm run lint
npm run build
```

Health check:

```powershell
curl.exe -fsS http://127.0.0.1:8000/api/v1/health
```

`GET /api/v1/health` returns HTTP `200` (`{"status":"ok","database":"ok"}`) only when PostgreSQL is reachable and the schema (`users` table) is migrated.

## Existing browser application

The pre-existing root-level `index.html`, `app.js`, and `styles.css` remain untouched. The new frontend is isolated in `frontend/`; no user data is migrated or uploaded automatically.
