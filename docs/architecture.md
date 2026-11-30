# Prepdesk Architecture

## Current Phase 1 implementation

Prepdesk uses a modular monolith: one React/Vite browser client, one FastAPI API process, and one PostgreSQL database. The legacy browser application remains at the repository root and is not overwritten by the new app.

```mermaid
flowchart LR
    Browser[React + TypeScript + Tailwind]
    API[FastAPI /api/v1]
    DB[(PostgreSQL)]
    Browser -->|HTTPS JSON| API
    API --> DB
```

The backend is organized under `backend/src/prepdesk/`:

- `core`: environment-backed settings.
- `db`: SQLAlchemy declarative base and session/engine.
- `models`: identity, catalog, paper/question, assessment, and activity models.
- `api/v1`: versioned health endpoint and router.

The frontend lives under `frontend/` and is a Hindi-first React/TypeScript Vite application styled with Tailwind CSS. Its initial screen reports API/database health and provides an OpenAPI link.

## Database and runtime configuration

PostgreSQL access is configured only with `DATABASE_URL`. Copy `.env.example` to `.env` and set a local password; `.env` is ignored by git. Local CORS defaults to `http://localhost:5173`. The health route executes `SELECT 1` and reports HTTP 503 when database configuration or connectivity is missing.

The API is mounted at `/api/v1`. FastAPI serves interactive OpenAPI at `/docs` and its schema at `/openapi.json`.

## Authorization foundation

The schema has users, one-to-one profiles, role definitions, role assignments, and institution scopes. Passwords are represented only by a `password_hash` field; there is no plain-text password field. No registration/login, JWT issuance, token rotation, or request-level RBAC policy is implemented yet. Those belong to a later incremental phase.

Personal and institution-owned papers/tests have mutually exclusive owner columns. Role rows are groundwork, not a claim that tenant isolation is already enforced at the API boundary.

## Examination integrity and future modules

Tests store configurable marks for correct and incorrect answers. Attempts snapshot their marking values, while attempt answers store a question/options snapshot and the verified answer used for that attempt. Question records retain PDF page ranges and separate `answer_status` from the verified option number. These fields support reproducible history and leave OCR candidates untrusted.

Practice and Exam are the only supported attempt modes. Exam data must not expose answer keys until submission when the exam engine is implemented. Browser security events are observations/deterrents only; they do not provide operating-system lockdown.

PDF processing, answer-review APIs, authentication, authorization enforcement, scoring services, analytics, charts, and AI are not included in this foundation. Add those in independently testable modules; do not introduce AI before deterministic verification, scoring, and analytics work.
