# Deploying Media Manager (Beelink + Caddy)

Flow: merge to `main` → CI → images pushed to GHCR → self-hosted runner on the Beelink runs `docker compose pull && up -d` → health check (auto-rollback on failure).

## One-time host setup

1. **Docker** with the compose plugin installed on the Beelink.
2. **App directory**
   ```bash
   sudo mkdir -p /opt/media-manager && sudo chown $USER /opt/media-manager
   cp deploy/.env.production.example /opt/media-manager/.env   # then fill in
   chmod 600 /opt/media-manager/.env
   ```
   Generate `SECRET_KEY` with `openssl rand -hex 32`.
3. **Self-hosted runner** (Repo → Settings → Actions → Runners → New self-hosted runner, Linux x64).
   Add the label `homelab`, install as a service, and run it as a dedicated user in the `docker` group
   with write access to `/opt/media-manager`.
4. **GitHub Environment**: Settings → Environments → create `production`. Optionally restrict it to the `main` branch.
5. **Public-repo safety** (Settings → Actions → General):
   - "Fork pull request workflows": **Require approval for all outside collaborators**.
   - Only `release.yml` uses the self-hosted runner, and only on `push` to `main` / manual dispatch,
     never on pull requests. Do not add `runs-on: self-hosted` to PR-triggered workflows.
6. **GHCR packages**: after the first publish, set both packages
   (`media-manager-backend`, `media-manager-frontend`) to **Public** (Profile → Packages → Package settings),
   so the host can pull without credentials. Keep them private instead if you prefer, and run
   `docker login ghcr.io` on the host with a `read:packages` PAT.
7. **Caddy**: add `deploy/Caddyfile.snippet` (with your hostname) to your Caddyfile and `caddy reload`.
   It routes `/api/*`, `/health`, `/docs` to `127.0.0.1:8000` and everything else to `127.0.0.1:3000`.
8. **Branch protection** on `main`: require the CI checks to pass.

## Operations

- **Deploy**: automatic on merge to `main`.
- **Roll back / redeploy**: Actions → Release & Deploy → Run workflow → enter an earlier tag (e.g. `sha-1a2b3c4`).
- **Logs**: `cd /opt/media-manager && docker compose -f docker-compose.prod.yml --env-file .env logs -f`.
- **Backup** Mongo:
  `docker compose -f docker-compose.prod.yml --env-file .env exec -T mongodb mongodump -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --archive --gzip > backup-$(date +%F).gz`
- The Mongo init script only runs on first start of an empty volume.
