# Deploying Media Manager (Beelink + Caddy)

Flow: merge to `mainline` → CI → images pushed to GHCR → self-hosted runner on the Beelink runs `docker compose pull && up -d` → health check (auto-rollback on failure).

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
4. **GitHub Environment**: Settings → Environments → create `production`. Optionally restrict it to the `mainline` branch.
5. **Public-repo safety** (Settings → Actions → General):
   - "Fork pull request workflows": **Require approval for all outside collaborators**.
   - Only `release.yml` (`push` to `mainline` / manual dispatch) and `deploy-test.yml` (manual dispatch) use the self-hosted runner,
     never on pull requests. Do not add `runs-on: self-hosted` to PR-triggered workflows.
6. **GHCR packages**: after the first publish, set both packages
   (`media-manager-backend`, `media-manager-frontend`) to **Public** (Profile → Packages → Package settings),
   so the host can pull without credentials. Keep them private instead if you prefer, and run
   `docker login ghcr.io` on the host with a `read:packages` PAT.
7. **Caddy** (running in Docker):
   - Make sure the Caddy container is attached to the external Docker network `home-net`
     (`docker network create home-net` if it doesn't exist yet; the app's compose file expects it to exist).
   - Add `deploy/Caddyfile.snippet` to your Caddyfile (it matches `media.{$DOMAIN}`, so set `DOMAIN` in Caddy's environment) and reload
     (`docker exec <caddy-container> caddy reload --config /etc/caddy/Caddyfile`).
   - It routes `/api/*` and `/health` to `media-manager-backend:8000` and everything else to
     `media-manager-frontend:3000`. No host ports are published, and `/docs` is deliberately not exposed.
   - Keep your real hostname out of the repo: it only belongs in the host's Caddyfile and `/opt/media-manager/.env`.
     Prefer a wildcard cert or Caddy's internal CA so the name doesn't appear in public certificate-transparency logs.
8. **Branch protection** on `mainline`: require the CI checks to pass.

## Test environment

A second copy of the stack on the same host, for trying a branch before it is merged. It uses the same compose file and runner, with its own folder, database volume, secrets and hostname.

| | Production | Test |
|---|---|---|
| Folder | `/opt/media-manager` | `/opt/media-manager-test` |
| Compose project | `media-manager` | `media-manager-test` |
| Hostname | `media.$DOMAIN` | `media-test.local.$DOMAIN` (internal DNS only) |
| Workflow | `release.yml`, on merge | `deploy-test.yml`, manual, any branch |
| Images | `sha-<short>`, `latest` | `test-<short>` |

### One-time setup

1. **Folder and empty `.env`**, with production's owner, mode and ACLs. The runner's access may come from an ACL (a `+` in `ls -l`), which `chown` and `chmod` do not copy:
   ```bash
   sudo mkdir -p /opt/media-manager-test
   sudo touch /opt/media-manager-test/.env
   for f in "" /.env; do
     sudo chown --reference="/opt/media-manager$f" "/opt/media-manager-test$f"
     sudo chmod --reference="/opt/media-manager$f" "/opt/media-manager-test$f"
     sudo getfacl -p "/opt/media-manager$f" | sudo setfacl --set-file=- "/opt/media-manager-test$f"
   done
   ```
   Check it as the runner's user (here `actions-runner`):
   ```bash
   sudo -u actions-runner test -w /opt/media-manager-test && echo "folder ok"
   sudo -u actions-runner test -r /opt/media-manager-test/.env && echo ".env ok"
   ```
2. **`.env`**: paste in `deploy/.env.test.example` and fill it in with new secrets (not production's). Keep `COMPOSE_PROJECT_NAME`: without it, compose commands in this folder would act on production.
3. **Caddy**: add the `@media_test` block from `deploy/Caddyfile.snippet` inside the site that serves `*.local.$DOMAIN`, and reload. A wildcard covers one level only, so use `media-test.local`, not `test.media.local`.
4. **First deploy**, then register with `INITIAL_ADMIN_EMAIL` to become the test admin.

### Use

```bash
gh workflow run deploy-test.yml --ref my-branch                         # deploy a branch
gh workflow run deploy-test.yml --ref my-branch -f refresh_data=true    # ...and copy production's data in
```

- There is one test slot: the latest deploy replaces the previous one. Redeploy `mainline` to put it back.
- `refresh_data` runs `deploy/copy-prod-to-test.sh`. It replaces movies, storage and genres, including their validators and indexes, and leaves the test accounts alone. Production is only read.
- To start from an empty database: `cd /opt/media-manager-test && docker compose -f docker-compose.prod.yml --env-file .env down -v`, then deploy again. Check the folder first: `-v` deletes the database.
- There is no automatic rollback: a failed deploy stays up so you can read its logs.
- `deploy-test.yml` uses the self-hosted runner, so it must stay `workflow_dispatch` only.

## Accounts, approval and roles

- Roles are `read` (view only), `write` (view and edit) and `admin` (also approves accounts and changes roles). Every content page requires sign-in.
- Set `INITIAL_ADMIN_EMAIL` in `/opt/media-manager/.env`. The account that registers with that email becomes admin automatically, but only while no admin exists. **Register it right after deploying**: the email is not verified, so whoever registers it first gets the seat.
- Every other registration is created as `read` and waits in **Admin → Users** until an admin approves it. Admins can also reject (the username/email is then refused on future registrations until the record is deleted), change roles, and delete records.
- Accounts that existed before roles were introduced keep working as approved `write` users.

### Promoting an existing account to admin from the host

If you already have an account and no admin exists (or you are locked out of the only admin), someone with shell access to the host can promote it directly in MongoDB:

```bash
cd /opt/media-manager
set -a; . ./.env; set +a
docker compose -f docker-compose.prod.yml --env-file .env exec -T mongodb \
  mongosh -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin "$MONGO_DB" \
  --eval 'db.users.updateOne({username: "YOUR_USERNAME"}, {$set: {role: "admin", is_approved: true, is_rejected: false}})'
```

`matchedCount: 1` in the output means it worked. Sign out and back in. Alternatively, set `INITIAL_ADMIN_EMAIL` to that account's email and sign in: it claims the admin seat on login if no admin exists.

## Operations

- **Deploy**: automatic on merge to `mainline`.
- **Mock excluded from images**: the production frontend image leaves the mock source out of the build and fails if mock content is in the output.
- **Mock guard**: if the frontend build contains the API mock (or `VITE_API_MOCK` is set), every page returns 503, the container healthcheck fails and the deploy rolls back. The reason is in the frontend logs.
- **Roll back / redeploy**: Actions → Release & Deploy → Run workflow → enter an earlier tag (e.g. `sha-1a2b3c4`).
- **API docs** (not exposed via Caddy): `docker exec media-manager-backend-1 python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/openapi.json').status)"` or temporarily add a Caddy route.
- **Logs**: `cd /opt/media-manager && docker compose -f docker-compose.prod.yml --env-file .env logs -f`.
- **Backup** Mongo:
  `docker compose -f docker-compose.prod.yml --env-file .env exec -T mongodb mongodump -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --archive --gzip > backup-$(date +%F).gz`
- The Mongo init script only runs on first start of an empty volume.
