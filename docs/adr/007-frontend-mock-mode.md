# Architecture Decision Record: Front-end-only Mock Mode

## Status

Accepted. Supersedes the mock server part of [ADR-004](004-openapi-client-generation.md).

## Date

2026-12-22

## Context

Any UI work needed MongoDB in Docker, the FastAPI backend and seeded data. Empty collections, thousands of movies, deep storage trees and API failures were tedious to reproduce, and there were no browser-level UI tests (issue #56). The Prism mock server planned in ADR-004 returns schema-shaped responses but keeps no state and knows none of the backend's rules.

## Decision

- We will mock the API in the browser with [Mock Service Worker](https://mswjs.io/) (MSW). The real API client runs unchanged.
- The mock data and backend rules live in plain TypeScript (`frontend/src/mock/backend.ts`), separate from the MSW handlers, typed against the types in `frontend/src/lib/api/`.
- Mock mode is switched on by `VITE_API_MOCK` (`pnpm dev:mock`, or `dev.sh` / `dev.ps1 mock`). Vite turns it into the build-time constant `__API_MOCK__`, so a normal build contains none of it.
- The worker file is served by MSW's Vite plugin and never stored in `static/`.
- The production guard (`frontend/src/lib/server/mockGuard.ts`) refuses to serve a build containing the mock; `pnpm test:build` checks both directions.
- Browser UI tests use Playwright against mock mode on the Vite dev server, at desktop and mobile sizes. Vitest stays for unit and component tests.
- The Prism mock server scripts are removed, so there is one way to mock.

## Consequences

### Positive

- UI work and UI tests need only Node and pnpm.
- Any data state or failure can be set up from the panel, a URL or a script, and shared as JSON.

### Negative

- The backend's rules are written twice. A backend change to status codes, messages or rules must be copied into `frontend/src/mock/backend.ts`. Type checking catches changed response shapes only where the frontend types change too; nothing compares the mock to the OpenAPI spec.
- Service workers need `localhost` or HTTPS, so testing from a phone over the LAN needs HTTPS on the dev server (relevant to issue #54).
- Passing UI tests say nothing about the real backend.

## Alternatives Considered

### Prism mock server

No state, no rules, and needs a separate process and the generated spec.

### Swapping the API modules for fakes

The client's token headers and error handling would not run, and TMDB image requests would not be covered.

## Related Decisions

- [ADR-004](004-openapi-client-generation.md)
- [ADR-006](006-account-approval-and-roles.md)
