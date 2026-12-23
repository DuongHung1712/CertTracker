# syntax=docker/dockerfile:1.7
# Build context: backend/. Extra context `migrations` = supabase/migrations (see compose.prod.yml), e.g.
#   docker build --build-context migrations=../supabase/migrations --target migrate -t certtracker-migrate backend
# Targets: `api` (default, the HTTP service) and `migrate` (one-shot database setup).

FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked \
 && cp target/release/certtracker-backend /certtracker-backend

FROM rust:1-bookworm AS sqlx
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    cargo install sqlx-cli --version '^0.8' --no-default-features --features postgres,rustls --locked --root /out

FROM debian:bookworm-slim AS migrate
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=sqlx /out/bin/sqlx /usr/local/bin/sqlx
COPY db/bootstrap.sql db/migrate.sh /app/db/
COPY --from=migrations . /app/migrations
USER nobody
ENTRYPOINT ["bash", "/app/db/migrate.sh"]

FROM debian:bookworm-slim AS api
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --no-create-home app
COPY --from=build /certtracker-backend /usr/local/bin/certtracker-backend
USER app
ENV BE_HOST=0.0.0.0 BE_PORT=3001
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3001/api/health || exit 1
CMD ["certtracker-backend"]
