# Changelog

## Fase 1 — Núcleo local + modo embarazo

- Base de datos local: SQLite WASM en un Web Worker con OPFS (`opfs-sahpool`); si no hay OPFS abre en memoria y avisa que no se guardará nada.
- Capa `repo` tipada: cada escritura guarda fila, HLC y outbox en una sola transacción; los borrados son tombstones.
- `packages/schema`: HLC con vectores de prueba compartidos (TS/Go), UUIDv7 y esquemas Zod de tablas y eventos.
- Onboarding local (hogar, miembro, bebé con fecha probable de parto).
- Modo embarazo: cronómetro de contracciones con resumen de la última hora, sesiones de movimientos fetales y citas prenatales con preguntas.
- E2E: persistencia al cerrar y reabrir, y registro sin conexión.

## Fase 0 — Esqueleto

- Servidor Go (solo stdlib) que sirve la SPA embebida y `GET /api/health`; fallback SPA, 404 para assets faltantes, headers de caché y apagado ordenado.
- App SvelteKit 3 + Svelte 5 en modo SPA, PWA instalable que funciona sin conexión; tema oscuro, i18n es-MX y aviso médico.
- Monorepo con pnpm workspaces, Makefile, CI de GitHub Actions, Dockerfile multi-stage (distroless) y docker-compose.
- Prueba e2e con Playwright: service worker activo, recarga sin conexión, manifest y cero peticiones externas.
