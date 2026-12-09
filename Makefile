# Requires: go, pnpm, (optional) golangci-lint. Run from the repo root.
WEB_DIST := server/internal/web/dist

.PHONY: dev dev-web dev-server lint test e2e build clean

dev:
	$(MAKE) -j2 dev-web dev-server

dev-web:
	pnpm -C web dev

dev-server:
	cd server && go run ./cmd/babylog

lint:
	cd server && go vet ./...
	@if command -v golangci-lint >/dev/null; then cd server && golangci-lint run; else echo "golangci-lint not installed, skipped"; fi
	pnpm -r --if-present check

test:
	cd server && go test ./...
	pnpm -r --if-present --filter '!e2e' test

e2e: build
	pnpm -C e2e test

build:
	pnpm -C web build
	find $(WEB_DIST) -mindepth 1 ! -name .gitkeep -delete
	cp -r web/build/. $(WEB_DIST)/
	cd server && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o ../bin/babylog ./cmd/babylog

clean:
	rm -rf bin web/build
	find $(WEB_DIST) -mindepth 1 ! -name .gitkeep -delete
