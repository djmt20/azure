# Build from the repository root:  docker build -f api/Dockerfile .
# The API compiles ../shared into its own dist, so the context must include both.

FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY shared/package.json shared/
COPY web/package.json web/
RUN npm ci --workspace api --workspace shared
COPY shared/ shared/
COPY api/ api/
RUN npm run build --workspace api

# This build stage also runs the database migrations (knex is a dev dependency).
FROM build AS migrate
WORKDIR /src/api
CMD ["npx", "knex", "migrate:latest", "--knexfile", "knexfile.cjs"]

FROM node:22-bookworm-slim AS runtime
ENV FUNCTIONS_WORKER_RUNTIME=node
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libicu72 libssl3 \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global azure-functions-core-tools@4 --unsafe-perm --no-audit --no-fund \
    && npm cache clean --force
WORKDIR /home/site/wwwroot
COPY api/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY api/host.json ./
COPY --from=build /src/api/dist ./dist
CMD ["func", "start", "--address", "0.0.0.0", "--port", "80", "--verbose"]
