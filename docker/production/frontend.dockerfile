# Production frontend image. Build context: repository root
FROM node:22-slim AS builder
WORKDIR /workspace
RUN npm install -g pnpm
COPY pnpm-workspace.yaml pnpm-lock.yaml ./
COPY frontend/package.json ./frontend/
RUN pnpm install --filter frontend --frozen-lockfile
COPY frontend/ ./frontend/
# Empty string = same-origin API calls (Caddy routes /api/* to the backend)
ENV VITE_API_URL=""
RUN pnpm --filter frontend build

FROM node:22-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY --from=builder /workspace/frontend/package.json ./
# adapter-node leaves runtime "dependencies" external, so install them
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=builder /workspace/frontend/build ./build
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "build"]
