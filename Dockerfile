# syntax=docker/dockerfile:1
# The whole app in one image: the API, which also serves the built web client.

# ---- Web client ----
FROM node:26-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- API: compile TypeScript, then keep only production dependencies ----
FROM node:26-alpine AS api
WORKDIR /api
COPY appointment_api/package.json appointment_api/package-lock.json ./
RUN npm ci
COPY appointment_api/tsconfig.json appointment_api/tsconfig.build.json ./
COPY appointment_api/src ./src
RUN npm run build && npm prune --omit=dev

# ---- Runtime: small image, non-root user ----
FROM node:26-alpine
ENV NODE_ENV=production PORT=4000 STATIC_DIR=/app/public
WORKDIR /app
COPY --from=api /api/package.json ./
COPY --from=api /api/node_modules ./node_modules
COPY --from=api /api/dist ./dist
COPY --from=web /web/dist ./public
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:$PORT/healthz" || exit 1
CMD ["node", "dist/server.js"]
