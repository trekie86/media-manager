# ADR-005: CI/CD and Homelab Deployment

## Status

Proposed

## Date

2026-12-09

## Context

The app runs on a single Beelink x86 host that already runs Caddy. The repository is public. Previously only development Dockerfiles and a PR-only CI existed.

## Decision

- Build production images (`docker/production/`) in GitHub Actions on every merge to `main` and publish them to GHCR (`sha-<short>` and `latest`).
- Deploy with a self-hosted runner on the Beelink (outbound connections only), triggered only by pushes to `main` or manual dispatch, using `docker-compose.prod.yml`.
- Caddy terminates TLS and routes `/api/*` to the backend and everything else to the frontend (same origin, so no baked-in API URL or CORS issues).
- The frontend uses `adapter-node`; the backend runs uvicorn behind `--proxy-headers`. `ALLOWED_HOSTS` and `HTTPS_REDIRECT` are configurable.
- A health check gates each deploy and rolls back to the previous tag on failure.

## Consequences

### Positive

- Fully automated, reproducible deploys with one-click rollback by tag.
- No inbound ports, SSH keys or cloud credentials needed.

### Negative

- A self-hosted runner on a public repo needs the safeguards in `deploy/README.md`.
- Single host: no zero-downtime deploys; Mongo backups are manual until automated.
