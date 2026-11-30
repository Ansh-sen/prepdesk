# Phase 2 Authentication and User Management

## Implemented

- Student registration and login.
- Short-lived JWT access tokens kept in frontend memory.
- Opaque refresh tokens stored as SHA-256 hashes.
- Refresh-token family rotation, reuse detection, single-session logout, and all-session logout.
- Argon2id password hashing.
- HttpOnly, Secure-configurable, SameSite=Strict refresh cookies.
- Double-submit CSRF validation for refresh and logout cookie operations.
- Reusable FastAPI role dependencies.
- Student profile and settings management, password changes, and account deletion.
- Super-admin user listing, status changes, and role assignment.
- Alembic tables for refresh, password-reset, and email-verification tokens.

## Environment

- `JWT_SECRET`: required in production; use at least 32 random characters.
- `ACCESS_TOKEN_MINUTES`: access-token lifetime (default 15).
- `REFRESH_TOKEN_DAYS`: refresh-token lifetime (default 30).
- `COOKIE_SECURE`: set to `true` behind HTTPS.
- `CSRF_COOKIE_SECURE`: set to `true` behind HTTPS.

## Security behavior

The API never returns password hashes or refresh-token hashes. Login errors are generic. Account deletion revokes refresh sessions and deletes the user and dependent identity data. Role changes are limited to super administrators, and public registration always assigns only the student role.
