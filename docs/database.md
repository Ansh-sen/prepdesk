# Prepdesk Database Foundation

## Engine and migrations

- PostgreSQL is the target database; SQLAlchemy 2.0 typed declarative models live in `backend/src/prepdesk/models/`.
- Alembic configuration and the initial schema revision live in `backend/alembic.ini` and `backend/alembic/versions/`.
- UUID primary keys use SQLAlchemy's portable `Uuid(as_uuid=True)` type; timestamps are timezone-aware and default to UTC database time.
- Hindi is stored as ordinary PostgreSQL Unicode text. No lossy encoding or OCR answer trust is implied by storing extracted text.
- Configure the connection with `DATABASE_URL`; credentials are not hardcoded. See `.env.example`.
- Run `alembic -c backend\alembic.ini upgrade head` from the repository root (or `alembic upgrade head` in `backend/`).

## Tables

| Table | Purpose and key integrity rules |
|---|---|
| `users` | Unique login email/phone, active state, password hash only, and a requirement for at least one login identifier. |
| `profiles` | One-to-one user profile; language is constrained to Hindi (`hi`) or English (`en`). |
| `roles` | Unique role code and platform/institution scope. The composite `(id, scope)` key lets assignments reference a role only at its declared scope. |
| `institutions` | Institute records and stable unique slugs. |
| `role_assignments` | User/role/scope mapping; platform roles have no institution and institution roles require one; a composite role/scope FK and partial unique indexes prevent scope mismatches and duplicate assignments. Initial migration seeds student, teacher, institution-admin, and platform-admin roles. |
| `exams` | Bilingual examination catalog. |
| `subjects` | Bilingual subject catalog with stable unique codes. |
| `topics` | Subject-owned bilingual topics, optional parent topic, and subject index. |
| `question_papers` | Private storage key, source filename, checksum, page count, uploader, optional exam, and exactly one personal/institute owner scope. |
| `processing_jobs` | Paper-processing state, retry count, extractor version, timestamps, and safe failure details. |
| `questions` | Paper FK, source page range, bilingual content, answer-verification state, verified option index, and page/status indexes. |
| `question_options` | Zero-based option index (0..3), bilingual text, and unique option index per question. |
| `question_topics` | Composite primary key linking questions to topics. |
| `tests` | Exactly one owner scope and configurable correct, incorrect-penalty, unanswered marks, and optional duration. |
| `test_questions` | Ordered test membership; position is unique per test and question cannot appear twice in a test. |
| `attempts` | User/test/mode/state, deadlines, result summary, and immutable correct/wrong/unanswered marking snapshots. |
| `attempt_answers` | Unique answer per attempt/question, bounded option indexes, answer-time data, and JSON question snapshot for historical rendering. |
| `security_events` | User/optional attempt references, allowlisted browser event kinds, occurrence time, and minimal JSON metadata. |
| `bookmarks` | Unique user/question bookmark. |
| `question_reports` | Reporter, question, reason, review status, and resolution metadata. |
| `topic_performance` | Per-user/topic sample and correct counts, bounded accuracy, weak flag, and unique user/topic pair. |

`QuestionPaper.page_count`, `Question.page_start`, and optional `Question.page_end` retain source-page traceability. Application-level publish validation must also check that the question's final page does not exceed its paper's page count and that a verified answer points to one of the question's four persisted options.

Question text and options are not versioned in a separate table in this foundation. `AttemptAnswer.question_snapshot` and `correct_option_number_snapshot` preserve the content and key used by a historical attempt. Later question edits must not rewrite existing snapshots.

## Relationships

```mermaid
erDiagram
    USERS ||--o| PROFILES : has
    USERS ||--o{ ROLE_ASSIGNMENTS : receives
    ROLES ||--o{ ROLE_ASSIGNMENTS : grants
    INSTITUTIONS o|--o{ ROLE_ASSIGNMENTS : scopes
    SUBJECTS ||--o{ TOPICS : contains
    TOPICS o|--o{ TOPICS : parent_of
    EXAMS o|--o{ QUESTION_PAPERS : classifies
    USERS ||--o{ QUESTION_PAPERS : uploads
    INSTITUTIONS o|--o{ QUESTION_PAPERS : owns
    QUESTION_PAPERS ||--o{ PROCESSING_JOBS : processes
    QUESTION_PAPERS ||--o{ QUESTIONS : sources
    QUESTIONS ||--|{ QUESTION_OPTIONS : offers
    QUESTIONS ||--o{ QUESTION_TOPICS : tagged
    TOPICS ||--o{ QUESTION_TOPICS : classifies
    USERS ||--o{ TESTS : creates
    INSTITUTIONS o|--o{ TESTS : owns
    QUESTION_PAPERS o|--o{ TESTS : based_on
    TESTS ||--o{ TEST_QUESTIONS : orders
    QUESTIONS ||--o{ TEST_QUESTIONS : included
    USERS ||--o{ ATTEMPTS : takes
    TESTS ||--o{ ATTEMPTS : attempted
    ATTEMPTS ||--o{ ATTEMPT_ANSWERS : records
    QUESTIONS ||--o{ ATTEMPT_ANSWERS : answered
    USERS ||--o{ SECURITY_EVENTS : triggers
    ATTEMPTS o|--o{ SECURITY_EVENTS : observes
    USERS ||--o{ BOOKMARKS : saves
    QUESTIONS ||--o{ BOOKMARKS : bookmarked
    USERS ||--o{ QUESTION_REPORTS : files
    QUESTIONS ||--o{ QUESTION_REPORTS : reported
    USERS ||--o{ TOPIC_PERFORMANCE : aggregates
    TOPICS ||--o{ TOPIC_PERFORMANCE : summarizes
```

## Validation and operational rules

1. The ORM/database requires a question prompt and each option to contain Hindi or English text. Four choices are an application-level publish requirement; individual stored choices have unique indexes 0 through 3.
2. `answer_status='verified'` requires a verified option index from 0 through 3. Other statuses must not include a verified option. Candidate OCR answers are not represented as a verified key.
3. Paper and test ownership checks require exactly one owner (`owner_user_id` XOR `institution_id`).
4. Marks and duration have database checks. An attempt copies marking values on creation so edits to a test cannot change previous scores.
5. Foreign keys protect ownership references; restrictive deletion is used for source questions with historical answers. Application services must still authorize each resource and enforce same-scope relationships.
6. Topic-performance rows are derived data. Recompute them from submitted, eligible attempt answers; exclude unverified keys. This phase only defines storage and constraints, not the analytics worker/service.
7. Password hashes are required and there is no plain-text password column. Hashing and login behavior are not implemented in this phase.

## Schema diagram/source of truth

The ER diagram above is maintained with this document. The executable schema is the SQLAlchemy metadata and the Alembic revision. Update the migration and this document together when the schema changes.
