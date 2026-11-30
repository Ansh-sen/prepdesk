# Prepdesk Phase 1: Architecture and Data Design

**Status:** Design baseline — Phase 1 implementation is now tracked in [architecture.md](./architecture.md) and [database.md](./database.md).  
**Scope:** Original architecture proposal, relational schema, authorization model, API contract, project layout, and staged roadmap.

## 1. Product and migration context

Prepdesk is currently a browser-only application built with HTML, CSS, and JavaScript. It stores tests and attempts in `localStorage`, extracts PDFs in the browser, lets a student review answer keys, runs timed tests, and calculates topic-level performance. It has no accounts, API, server-side database, or institute boundary.

The target is a Hindi-first, bilingual examination-preparation platform using React, TypeScript, Tailwind CSS, FastAPI, PostgreSQL, SQLAlchemy, JWT access and refresh tokens, PyMuPDF, OCR, and Recharts. The existing app remains the working baseline while the target is delivered incrementally.

### Product invariants

1. A student working with an individual PDF can choose **Practice Mode** or **Exam Mode**. Do not add a difficulty-selection screen or a third mode.
2. OCR and parsers produce *candidates*, never trusted answer keys. A person must verify an answer before it is eligible for scoring or analytics.
3. Keep the original PDF and page-level provenance for every extracted question.
4. Practice gives feedback after an answer. Exam withholds correctness and explanations until submission.
5. Exam controls are browser-level deterrents and event observations, not an operating-system lockdown or guarantee against cheating.
6. Scoring and analytics are deterministic and server-authoritative. Add AI only after these engines are working and tested.
7. Personal data belongs to its student. Institute data is isolated by institution and membership; a future shared question bank must not weaken those boundaries.
8. The student-facing interface defaults to Hindi, with an explicit language switch to English. Question and option content can be shown in either or both languages.

## 2. Proposed system architecture

Use a **modular monolith** initially: one React client, one FastAPI service, one PostgreSQL database, and a separate worker process for document extraction. Keep module boundaries explicit so a component can be extracted later if real load or team ownership requires it.

```mermaid
flowchart LR
    Student[Student browser / PWA]
    Teacher[Teacher or institute admin browser]
    Web[React + TypeScript + Tailwind]
    API[FastAPI modular monolith]
    Auth[Auth and tenant authorization]
    Papers[Paper upload and ingestion]
    Bank[Question bank and verification]
    Exams[Practice and exam engine]
    Analytics[Results and analytics]
    Worker[Document worker]
    DB[(PostgreSQL)]
    Objects[(Private PDF object storage)]
    OCR[PyMuPDF and OCR adapter]

    Student --> Web
    Teacher --> Web
    Web -->|HTTPS JSON / multipart| API
    API --> Auth
    API --> Papers
    API --> Bank
    API --> Exams
    API --> Analytics
    Auth --> DB
    Papers --> DB
    Bank --> DB
    Exams --> DB
    Analytics --> DB
    Papers --> Objects
    Papers -->|queued job| Worker
    Worker --> Objects
    Worker --> OCR
    Worker --> DB
```

### Component responsibilities

| Component | Responsibility |
|---|---|
| React client | Hindi-first navigation, accessible bilingual question rendering, upload/review screens, Practice and Exam interfaces, charts, and API error states. |
| FastAPI API | Authentication, authorization, validation, versioned REST endpoints, orchestration, scoring, and audit events. |
| PostgreSQL | Authoritative identities, tenant membership, question content and verification history, attempts, events, and analytics source data. |
| Private object storage | Original PDFs, addressed by opaque keys; never public by default. Local development may use a private filesystem adapter. |
| Document worker | Bounded, retryable extraction jobs. PyMuPDF reads text and renders pages; a replaceable OCR adapter handles scanned pages in Hindi and English. |
| Recharts | Client-side visualization of server-computed subject/topic aggregates. Charts never calculate authoritative marks. |

### Document ingestion and verification

1. An authenticated user uploads a PDF to a personal workspace or an authorized institute workspace.
2. The API validates file type, size, ownership, and basic PDF readability; stores the original privately; records a checksum and creates an ingestion job.
3. A worker extracts text and page references using PyMuPDF, then invokes OCR only where needed. It creates question/option candidates and answer-key candidates, with extraction method and evidence.
4. The user reviews the parsed paper in a verification queue. Each question keeps its source PDF and page range. Extracted answers remain unverified; they cannot be served as authoritative keys or count in results/analytics.
5. An authorized reviewer confirms, edits, disputes, or leaves the answer unset. The review and the verified content version are auditable.
6. The student starts either Practice Mode or Exam Mode from the individual paper. No difficulty selector is presented.

### Deterministic examination behavior

- **Practice:** save each response; after a selection, return the verified answer and explanation if available. A question with no verified key can be practiced but is explicitly unscored.
- **Exam:** persist the attempt and answer state server-side; do not return correct options or explanations before submission. Enforce the configured deadline server-side and finalize once. At submit/expiry, calculate results from the attempt's pinned question versions and marking-scheme snapshot.
- **Marking:** persist positive, negative, and unanswered marks as a versioned scheme snapshot for each attempt. Do not derive a result from mutable current settings.
- **Analytics:** aggregate only eligible verified-key responses. Track attempted, correct, skipped, accuracy, and time separately; label low-sample topics as insufficient data rather than declaring them weak.
- **Events:** record selected browser signals (for example visibility changes, window blur, fullscreen exit, and reconnects) with timestamps. Display an honest notice that these signals are not proof of misconduct and do not lock down the operating system.

## 3. PostgreSQL schema

Use UUID primary keys, `timestamptz` timestamps in UTC, foreign keys, explicit unique/check constraints, and Alembic migrations. Names below are logical SQL names. Use PostgreSQL enums or constrained text values consistently in migrations. Store password hashes and refresh-token hashes only; never persist raw credentials or bearer tokens.

### 3.1 Identity and authorization

| Table | Important fields and constraints |
|---|---|
| `users` | `id`, normalized unique `email`, optional normalized unique `phone`, `password_hash`, `preferred_language` (`hi`/`en`), `is_active`, timestamps. Require at least one login identifier. |
| `refresh_tokens` | `id`, `user_id` FK, unique `token_hash`, `family_id`, `expires_at`, `revoked_at`, `replaced_by_id` self-FK, device/session metadata, timestamps. Rotate on use; revoke a token family on detected reuse or logout. |
| `institutions` | `id`, unique stable `slug`, `name`, `is_active`, timestamps. |
| `memberships` | `id`, `institution_id` FK, `user_id` FK, `role` (`institute_admin`, `teacher`, `student`), `is_active`, timestamps; unique `(institution_id, user_id)`. |

Every request has an authenticated user. Institute operations additionally require an active membership and a role allowed for that operation. Do not treat a client-supplied institution ID as authorization.

### 3.2 Examination taxonomy and source papers

| Table | Important fields and constraints |
|---|---|
| `subjects` | `id`, unique stable `code`, `name_hi`, `name_en`, `is_active`. Seed common subjects; names are editable/localizable without changing IDs. |
| `topics` | `id`, `subject_id` FK, stable `code`, `name_hi`, `name_en`, optional `parent_topic_id` FK, `is_active`; unique `(subject_id, code)`. |
| `papers` | `id`, `owner_user_id` nullable FK, `institution_id` nullable FK, `title`, optional `exam_name`/`exam_year`, `original_filename`, private `object_key`, `sha256`, `page_count`, `language_codes`, `status`, timestamps. A check requires exactly one owner scope: personal owner XOR institution. |
| `ingestion_jobs` | `id`, `paper_id` FK, `status` (`queued`, `processing`, `review_required`, `completed`, `failed`), `extractor_version`, `error_code`/safe message, retry count, start/end timestamps. A job never stores extracted answer as verified truth. |

The source PDF is immutable after upload. Re-uploading a corrected paper creates a new paper record; deletion is a separately authorized retention operation.

### 3.3 Question bank and verification

| Table | Important fields and constraints |
|---|---|
| `questions` | `id`, exactly-one owner scope (`owner_user_id` XOR `institution_id`), `created_by_user_id` FK, lifecycle `status` (`draft`, `in_review`, `published`, `archived`), timestamps. |
| `question_sources` | `id`, `question_id` FK, `paper_id` FK, `page_start`, `page_end`, optional source question number and extracted snippet; check `page_start >= 1` and `page_end >= page_start`. Preserve source references even after content correction. |
| `question_versions` | `id`, `question_id` FK, positive `version_number`, `question_hi` and `question_en` (at least one non-empty), optional explanation in each language, `answer_status` (`unverified`, `verified`, `disputed`, `no_key`), nullable `verified_option_number`, `created_by_user_id`, `created_at`; unique `(question_id, version_number)`. Require `verified_option_number` only when status is `verified`; require it when status is `verified`. Published versions are immutable. |
| `question_options` | `id`, `question_version_id` FK, `option_number` in 1..4, `text_hi` and `text_en` (at least one non-empty); unique `(question_version_id, option_number)`. A publish validation requires exactly four numbered options. |
| `question_topics` | `question_id` FK, `topic_id` FK; composite primary key. A question may have multiple topic tags, but tags must be from the same authorized content scope or the shared global taxonomy. |
| `answer_candidates` | `id`, `question_version_id` FK, nullable candidate option number, extraction method, confidence (0..1), evidence text, source page, created timestamp. Candidate values are never used by the scorer. |
| `answer_reviews` | `id`, `question_version_id` FK, `reviewer_user_id` FK, action (`verified`, `changed`, `disputed`, `no_key`), previous/new option numbers, note, timestamp. Append-only audit history; reviewer must have access to the question's scope. |

The verified key is stored on the immutable question version, not inferred from `answer_candidates`. Editing a published question creates a new version. This ensures existing attempts remain reproducible and keeps OCR evidence separate from trusted data.

### 3.4 Marking, attempts, and student activity

| Table | Important fields and constraints |
|---|---|
| `marking_schemes` | `id`, exactly-one owner scope, `name`, non-negative `correct_marks`, non-negative `wrong_penalty`, `unanswered_marks`, `is_active`, `created_by_user_id`, timestamps. Version changes create a new scheme record or immutable revision. |
| `attempts` | `id`, `user_id` FK, `paper_id` FK, `mode` (`practice`, `exam`), status (`in_progress`, `submitted`, `expired`, `abandoned`), `marking_scheme_id` nullable FK, JSONB immutable marking snapshot, `started_at`, `deadline_at`, `submitted_at`, aggregate counts/score. The paper must be visible to the user. |
| `attempt_items` | `id`, `attempt_id` FK, `question_id` FK, `question_version_id` FK, unique `(attempt_id, question_id)` and `(attempt_id, position)`, `position`, `selected_option_number` nullable, `correct_option_number_snapshot` nullable, `answer_status_snapshot`, `is_correct` nullable, `awarded_marks` nullable, `time_spent_ms`. The server populates key/result fields; clients cannot write them. |
| `bookmarks` | `id`, `user_id` FK, `question_id` FK, `created_at`; unique `(user_id, question_id)`. Access is limited to the owning user and question scope. |
| `question_reports` | `id`, `question_id` FK, `reporter_user_id` FK, reason, optional details, status (`open`, `reviewing`, `resolved`, `dismissed`), resolver and timestamps. Institute content reports route to authorized reviewers. |
| `attempt_events` | `id`, `attempt_id` FK, `event_type`, `occurred_at`, optional minimal JSONB metadata, received timestamp. Allowlisted browser events only; avoid collecting unrelated device data. |

### 3.5 Relationships and ER diagram

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ MEMBERSHIPS : joins
    INSTITUTIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ PAPERS : owns_personally
    INSTITUTIONS ||--o{ PAPERS : owns_institute
    USERS ||--o{ QUESTIONS : authors_personally
    INSTITUTIONS ||--o{ QUESTIONS : owns_institute
    PAPERS ||--o{ INGESTION_JOBS : processes
    PAPERS ||--o{ QUESTION_SOURCES : cited_by
    QUESTIONS ||--o{ QUESTION_SOURCES : sourced_from
    QUESTIONS ||--o{ QUESTION_VERSIONS : has_versions
    QUESTION_VERSIONS ||--|{ QUESTION_OPTIONS : offers
    QUESTION_VERSIONS ||--o{ ANSWER_CANDIDATES : extracts
    QUESTION_VERSIONS ||--o{ ANSWER_REVIEWS : reviewed_by
    QUESTIONS ||--o{ QUESTION_TOPICS : tagged
    TOPICS ||--o{ QUESTION_TOPICS : classifies
    SUBJECTS ||--o{ TOPICS : contains
    USERS ||--o{ ATTEMPTS : takes
    PAPERS ||--o{ ATTEMPTS : assessed_from
    MARKING_SCHEMES ||--o{ ATTEMPTS : configures
    ATTEMPTS ||--|{ ATTEMPT_ITEMS : contains
    QUESTIONS ||--o{ ATTEMPT_ITEMS : answers
    QUESTION_VERSIONS ||--o{ ATTEMPT_ITEMS : pins
    USERS ||--o{ BOOKMARKS : saves
    QUESTIONS ||--o{ BOOKMARKS : bookmarked
    USERS ||--o{ QUESTION_REPORTS : files
    QUESTIONS ||--o{ QUESTION_REPORTS : reported
    ATTEMPTS ||--o{ ATTEMPT_EVENTS : logs
```

### 3.6 Isolation and integrity rules

- A content record has one ownership scope: personal (`owner_user_id`) **or** institute (`institution_id`), never both or neither. Taxonomy may be global reference data.
- For institute-owned content, require an active membership for read/write and the appropriate role for mutation. Students cannot edit published keys or another student's attempts.
- Apply authorization in service/query layers and PostgreSQL row-level security for tenant-owned records where operationally supported. Set tenant context transaction-locally; never rely on a UI filter alone. Include negative cross-tenant tests.
- Use composite foreign keys or service validation where needed to prevent linking a question to a paper/version from another scope.
- Validate four options, non-empty bilingual content in at least one language, answer option membership, and valid source page ranges before publishing.
- Use transactions for submission/finalization and a unique idempotency constraint so simultaneous submit/expiry cannot score twice.
- Index normalized login identifiers, membership `(user_id, institution_id)`, content scope/status, question/version relations, paper job status, attempt `(user_id, started_at)`, and topic/report foreign keys.
- Retention and deletion must account for source PDFs, attempts, legal/audit needs, and institute ownership; no destructive cascade from a user deletion into shared institute content.

## 4. Authentication and authorization

### Authentication

- Registration creates an individual student account. Passwords are hashed with Argon2id; email verification and reset tokens are single-use and time-limited.
- Login returns a short-lived signed JWT access token and a rotating refresh token. Use an asymmetric signing key or a managed secret, explicit issuer/audience, expiry, and key rotation.
- Store only a cryptographic hash of each refresh token. Rotate on every refresh, link replacements in a token family, and revoke the family on reuse. Logout revokes the active token/session.
- On the web, keep access tokens in memory and refresh tokens in `Secure`, `HttpOnly`, `SameSite` cookies; protect cookie-authenticated refresh/logout endpoints with CSRF defenses. Never put tokens in local storage or URLs.
- Rate-limit login, registration, password reset, and upload endpoints. Return generic login failure messages and audit security-relevant events without logging secrets.

### Roles and enforcement

| Principal | Allowed scope |
|---|---|
| Student | Own profile, personal PDFs/questions, own attempts, bookmarks, reports, analytics; published content explicitly shared with their institute. |
| Teacher | Assigned institute scope; manage/review permitted papers/questions and view only authorized student/batch activity. Batch/course access is a later module. |
| Institute admin | Manage institution membership and institute content; no access to a student's personal workspace unless explicitly shared. |
| Platform admin | Operational support with separately audited, least-privilege access; not an ordinary tenant role. |

Authorization is deny-by-default and checked for every resource operation using `(user, role, institution, resource scope)`. JWT claims identify the user/session, not an enduring source of tenant authority; membership is checked from current server-side state. Never trust a role, owner ID, score, verified answer, or tenant ID sent by the browser.

## 5. API specification

Base path: `/api/v1`. JSON uses `snake_case`; timestamps are ISO-8601 UTC. All endpoints except registration/login/refresh are authenticated. Resource IDs are opaque UUIDs. Standard errors use `{ "error": { "code": "...", "message": "...", "request_id": "..." } }`; never return stack traces or private storage paths.

### Authentication and account

| Method and path | Purpose |
|---|---|
| `POST /auth/register` | Create an individual student account. |
| `POST /auth/login` | Issue access JWT and secure refresh cookie. |
| `POST /auth/refresh` | Rotate refresh token and issue a new access token. |
| `POST /auth/logout` | Revoke current refresh-token family. |
| `GET /users/me` | Return current profile and language preference. |
| `PATCH /users/me` | Update allowed profile preferences, including `preferred_language`. |

### Papers, extraction, and review

| Method and path | Purpose |
|---|---|
| `POST /papers` | Multipart PDF upload with optional title, exam, year, and explicit personal/institute destination. Creates paper and ingestion job; response includes job status. |
| `GET /papers` | List papers visible to the current principal, paginated and scope-filtered by authorization. |
| `GET /papers/{paper_id}` | Get paper metadata and processing/review status, not a public storage URL. |
| `GET /ingestion-jobs/{job_id}` | Poll job progress and counts. |
| `GET /papers/{paper_id}/review-queue` | Return extracted question candidates, answer candidates as visibly unverified, page references, and evidence. |
| `PATCH /questions/{question_id}/draft` | Correct bilingual text, options, tags, or provenance-linked draft before publishing. |
| `POST /questions/{question_id}/verify-answer` | Record reviewer decision and create/publish a verified version; requires authorized reviewer role. `no_key` and `disputed` are valid outcomes. |
| `POST /questions/{question_id}/publish` | Validate required source, content, options, and answer state before publishing. An unverified question may be published only as explicitly unscored. |
| `GET /papers/{paper_id}/questions` | List visible questions and verification state; answer keys are included only when the caller's workflow permits them. |

### Practice, exam, and results

| Method and path | Purpose |
|---|---|
| `POST /papers/{paper_id}/attempts` | Start an attempt with `mode: "practice" \| "exam"`, optional marking scheme, and exam duration. This is the only mode choice; no difficulty parameter exists. Returns a server-selected, authorized question set. |
| `GET /attempts/{attempt_id}` | Resume own active attempt. Exam responses omit correct options, answer status details, and explanations. |
| `PUT /attempts/{attempt_id}/items/{item_id}/response` | Idempotently save selected option and client timing. Server validates attempt state and option membership. In Practice mode, response includes immediate feedback only after selection. |
| `POST /attempts/{attempt_id}/events` | Append allowlisted browser event telemetry with server timestamp. |
| `POST /attempts/{attempt_id}/submit` | Finalize once; server enforces deadline and computes results from pinned versions and marking snapshot. |
| `GET /attempts/{attempt_id}/result` | Return score breakdown, skipped/unscored counts, and post-submission review. |
| `GET /users/me/attempts` | Paginated history for the authenticated student only. |
| `GET /users/me/analytics?period=...` | Deterministic subject/topic aggregates, sample counts, accuracy, and recommended verified questions. |

### Bookmarks and question reports

| Method and path | Purpose |
|---|---|
| `PUT /questions/{question_id}/bookmark` | Idempotently bookmark a visible question. |
| `DELETE /questions/{question_id}/bookmark` | Remove own bookmark. |
| `GET /users/me/bookmarks` | List own bookmarks with authorized question summaries. |
| `POST /questions/{question_id}/reports` | Report a visible question with a reason and optional detail. |
| `GET /institutions/{institution_id}/reports` | Reviewer queue; institute reviewer role and tenant membership required. |

### API contract rules

- Add pagination (`limit`, opaque `cursor`) to list endpoints and bound upload size/page count.
- Use `409` for invalid attempt transitions or stale review versions; `401` for missing/invalid authentication; `403` for authenticated but unauthorized scope; `404` for inaccessible resource where existence should not be disclosed; `422` for invalid input; `429` for throttling.
- Apply idempotency keys to attempt start/submit and other retry-sensitive mutations.
- A request cannot set verified-answer, correctness, score, owner, or role fields directly. Review and scoring routes are explicit and server-authorized.
- Keep OpenAPI generated from FastAPI schemas; add contract tests for the exam redaction rule and bilingual payload shapes.

## 6. Backend and frontend project layout

```text
backend/
  pyproject.toml
  alembic.ini
  alembic/
    versions/
  src/prepdesk/
    main.py
    core/                 # settings, logging, errors, security primitives
    db/                   # engine, session, base, tenant context
    auth/                 # registration, login, refresh rotation, dependencies
    users/                # profile and language preference
    institutions/         # membership and role policies
    taxonomy/             # subjects and topics
    papers/               # upload, private storage adapter, ingestion status
    ingestion/            # worker orchestration, PyMuPDF, OCR adapter, parsers
    questions/            # versions, options, provenance, verification, reports
    attempts/             # Practice/Exam state machine, marking, event allowlist
    analytics/             # deterministic aggregates and recommendations
    api/v1/                # routers and request/response schemas
  tests/
    unit/
    integration/
    api/
  worker.py
frontend/
  package.json
  src/
    app/                   # router, providers, route guards
    api/                   # typed API client and error handling
    features/
      auth/
      papers/              # upload, processing, question verification
      practice/
      exam/
      results/
      analytics/
      bookmarks/
      settings/
    components/            # shared bilingual, accessible UI
    i18n/                  # Hindi default and English resources
    styles/
```

Use SQLAlchemy 2 typed mappings, Alembic for all schema changes, Pydantic request/response models, dependency-injected authorization, and service-layer transactions. Keep routers thin. Extraction/OCR is behind an adapter so providers can be swapped and benchmarked. Add deployment/container files only when the first backend module is approved and being implemented.

## 7. Implementation roadmap and approval gates

Each phase is independently testable and leaves the current app available until its replacement slice is accepted.

| Phase | Deliverable | Exit checks |
|---|---|---|
| **1 — Design (this document)** | Architecture, schema, ER diagram, security model, API surface, project layout, roadmap. | Product owner approves scope, schema ownership model, and initial deployment assumptions. |
| **2 — Foundation** | Backend/frontend skeleton, configuration, health endpoint, PostgreSQL, SQLAlchemy/Alembic, CI checks, structured logs. | Fresh database migrates; health and smoke tests pass; secrets are environment-managed. |
| **3 — Accounts and isolation** | Student registration/login, refresh rotation, profile/language, memberships/roles, authorization policy and tenant context. | Auth integration tests, refresh-reuse tests, and cross-user/cross-institute denial tests pass. |
| **4 — PDF ingestion and verification** | Private upload, source metadata/checksum/page count, worker jobs, PyMuPDF text extraction, OCR adapter, candidate question parsing, human verification and audit. | Hindi/English fixture PDFs preserve page references; no extracted key is trusted without review; failures are visible and retryable. |
| **5 — Question bank and Practice Mode** | Bilingual versioned questions/options, taxonomy, bookmarks/reports, practice feedback, unscored no-key behavior. | API/UI tests verify version history, immediate feedback, and verified-key-only scoring. |
| **6 — Exam Mode and results** | Timed exam state machine, save/resume, server-side deadline and scoring, marking snapshots, result review, bounded browser event logging. | Race/idempotency and deadline tests pass; no answer leakage before submit; UX communicates browser-only limitations. |
| **7 — Analytics and recommendations** | Deterministic subject/topic aggregates, minimum sample rules, weak-topic classification, recommendation from verified questions, Recharts views. | Aggregate results match fixture attempts and exclude unverified keys; low sample sizes are not labeled weak. |
| **8 — Institute workflows** | Teacher/admin operations, memberships, institute review queues, courses/batches if approved, tenant reporting. | Automated isolation tests cover every institute endpoint and shared-content relationship. |
| **9 — Operational hardening** | Deployment, backups/restore, retention, observability, load/accessibility checks, security review, migration/import plan for existing local data. | Restore drill and release checklist pass; migration is opt-in and does not silently discard local data. |
| **10 — Optional AI** | Separately approved provider abstraction for assistive drafting or recommendations, never authoritative answer verification or scoring. | Deterministic product works without AI; AI output is labeled, reviewable, auditable, and cannot publish a key by itself. |

### Existing-app parity during migration

- Preserve the current sample/custom question and attempt flows until replacement features are accepted.
- The new system's PDF screen offers exactly Practice and Exam modes after the paper is ready; time/marking configuration may be presented within a chosen mode, not as a difficulty flow.
- Preserve manual correction and answer-key review. Do not silently import browser-extracted keys as verified.
- Plan an explicit, user-confirmed export/import path for existing local tests and sessions before retiring local storage. Do not automatically upload a student's existing data.

## 8. Proposed initial assumptions for approval

1. Deploy as a modular monolith; do not split services until measured needs justify it.
2. Treat each personal PDF/question collection as private to its uploader; institute content is separately owned and membership-protected.
3. Use private S3-compatible object storage in production and a private filesystem adapter for development.
4. Start with PyMuPDF text extraction and an interchangeable Tesseract Hindi/English OCR adapter; benchmark real papers before selecting PaddleOCR or another provider.
5. Keep account signup individual-first. Institute, teacher, course, and batch capabilities follow the core deterministic workflow.
6. The initial student-facing language is Hindi, with English available for navigation and question content; missing translations are displayed with a clear fallback rather than silently fabricated.

**Approval requested:** confirm this architecture and assumptions before creating the Phase 2 skeleton. Open decisions are hosting/object-storage provider, initial PDF upload/page limits, whether institutes are launch scope or a later phase, and the OCR engine selection after fixture-based quality testing.
