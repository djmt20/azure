# Build from the repository root:  docker build -f web/Dockerfile .
# The web app depends on the @marketplace/shared workspace package.

FROM node:22-bookworm-slim AS build
ARG VITE_STRIPE_PUBLISHABLE_KEY
ENV VITE_STRIPE_PUBLISHABLE_KEY=$VITE_STRIPE_PUBLISHABLE_KEY
WORKDIR /src
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY shared/package.json shared/
COPY web/package.json web/
RUN npm ci
COPY shared/ shared/
COPY web/ web/
RUN npm run build --workspace shared && npm run build --workspace web

FROM nginx:1.27-alpine AS runtime
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 80
