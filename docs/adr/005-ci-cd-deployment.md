# ADR-005: CI/CD and Homelab Deployment

## Status

Proposed

## Date

2026-12-09

## Context

The app runs on a single Beelink x86 host that already runs Caddy. The repository is public. Previously only development Dockerfiles and a PR-only CI existed.

## Decision

- Build production images (`docker/production/`) in GitHub Actions on every merge to `mainline` and publish them to GHCR (`sha-<short>` and `latest`).
- Deploy with a self-hosted runner on the Beelink (outbound connections only), triggered only by pushes to `mainline` or manual dispatch, using `docker-compose.prod.yml`.
- Caddy (running in Docker, on the shared external network `home-net`) terminates TLS and reaches the app by network alias; no host ports are published. It routes `/api/*` to the backend and everything else to the frontend (same origin, so no baked-in API URL or CORS issues). Interactive API docs are not exposed. The real hostname is kept out of the public repo.
- The frontend uses `adapter-node`; the backend runs uvicorn behind `--proxy-headers`. `ALLOWED_HOSTS` and `HTTPS_REDIRECT` are configurable.
- A test environment runs on the same host as a second compose project (`media-manager-test`, in `/opt/media-manager-test`) with its own database volume, secrets and Caddy aliases, on an internal-only hostname. `deploy-test.yml` deploys any branch to it, by manual dispatch only, with `test-<short sha>` images that never move `latest`. Its data can be refreshed from production, without user accounts.
- Container healthchecks (`compose up --wait`) gate each deploy and rolls back to the previous tag on failure.

## Consequences

### Positive

- Fully automated, reproducible deploys with one-click rollback by tag.
- No inbound ports, SSH keys or cloud credentials needed.

### Negative

- A self-hosted runner on a public repo needs the safeguards in `deploy/README.md`.
- Test and production share one host, Docker daemon and runner: they are isolated by compose project, not by machine, and a branch deployed to test runs its workflow with the runner's access to both.
- Single host: no zero-downtime deploys; Mongo backups are manual until automated.
