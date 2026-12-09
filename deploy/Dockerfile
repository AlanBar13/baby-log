# Build from the repo root: docker build -f deploy/Dockerfile -t babylog .
FROM node:24-alpine AS web
RUN corepack enable
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile --filter "web..." && pnpm -C web build

FROM golang:1.27-alpine AS server
WORKDIR /src
COPY server/ .
COPY --from=web /src/web/build/ internal/web/dist/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /babylog ./cmd/babylog

RUN mkdir /data

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=server /babylog /babylog
COPY --from=server --chown=65532:65532 /data /data
ENV BABYLOG_DB=/data/babylog.db
VOLUME /data
ENV BABYLOG_ADDR=:8080
EXPOSE 8080
ENTRYPOINT ["/babylog"]
