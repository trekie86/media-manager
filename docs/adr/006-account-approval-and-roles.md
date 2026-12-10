# Architecture Decision Record: Account Approval and Roles

## Status

Accepted

## Date

2026-12-10

## Context

`POST /api/auth/register` was open: anyone who could reach the app could create an account and use it. Content routes (movies, storage, genres) were not authenticated at all. Issue #37 asks for a seeding protection and basic roles.

## Decision

- Users have a `role` (`read`, `write`, `admin`) and an `is_approved` flag.
- `INITIAL_ADMIN_EMAIL` (env) names the one email that is auto-approved as `admin` when it registers, and only while no admin exists. All other registrations are created `read` + unapproved.
- Unapproved users cannot log in (403) and their tokens are rejected.
- Content routes require login: `read` for GET, `write` for POST/PUT/DELETE.
- Admins manage users under `/api/users` (list, approve, reject, set role, delete). Rejecting keeps the record (`is_rejected`) so the same username or email is refused on future registrations; deleting the record clears it. Admins cannot change or delete themselves, so the last admin cannot be locked out.
- Accounts created before this change have no role fields and are treated as approved `write` users. If one matches `INITIAL_ADMIN_EMAIL` and no admin exists, it becomes admin on next login.

## Consequences

### Positive

- Strangers cannot use the app by registering.
- Content endpoints are no longer anonymous.

### Negative

- Email ownership is not verified, so whoever registers `INITIAL_ADMIN_EMAIL` first becomes admin. Register the admin right after deploying.
- Existing API clients that call content routes without a token now get 401.

## Alternatives Considered

- Email OTP / setup token for the initial admin: deferred because no email is configured; tracked in a follow-up issue.
- Disabling public registration entirely and creating users only through admins: rejected because the issue asks for a request-and-approve flow.
