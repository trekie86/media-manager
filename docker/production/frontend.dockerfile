# Production frontend image. Build context: repository root
FROM node:25-slim AS builder
WORKDIR /workspace
RUN npm install -g pnpm
COPY pnpm-workspace.yaml pnpm-lock.yaml ./
COPY frontend/package.json ./frontend/
RUN pnpm install --filter frontend --frozen-lockfile
COPY frontend/ ./frontend/
# Empty string = same-origin API calls (Caddy routes /api/* to the backend)
ENV VITE_API_URL="" VITE_API_MOCK=false
RUN pnpm --filter frontend build
# The API mock must never ship (its source is excluded by frontend.dockerfile.dockerignore)
RUN test ! -e frontend/src/mock \
    && test -z "$(find frontend/build -name mockServiceWorker.js)" \
    && ! grep -rq __MEDIA_MANAGER_API_MOCK__ frontend/build/client

FROM node:25-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY --from=builder /workspace/frontend/package.json ./
# All deps are bundled by Vite (they are devDependencies), so no install step is needed
COPY --from=builder /workspace/frontend/build ./build
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "build"]
