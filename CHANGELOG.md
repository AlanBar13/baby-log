# Changelog

## Fase 2 — Servidor, sincronización, emparejamiento y respaldo

- Servidor: SQLite (WAL) con migraciones `goose` y queries `sqlc`; push/pull con LWW por HLC y stream SSE; contrato en PLAN.md §5.1.
- Emparejamiento: crear hogar, código de invitación de un solo uso (10 min) con QR, canjear en `/unirme`, lista de dispositivos y desconexión.
- Rate limiting, rechazo de relojes adelantados (>24 h) y recuperación tras restaurar un respaldo del servidor (`cursor_ahead`).
- Cliente: motor de sync (outbox → push → pull → stream) que se dispara al abrir, al reconectar, con avisos del servidor, cada 30 s y tras escribir.
- Exportar e importar respaldo desde Ajustes; `babylog backup <archivo>` en el servidor; BD en volumen `/data` en Docker.
- La base local reintenta abrirse al recargar en vez de caer a memoria (y ya no se borra si falla).
- Pruebas: property test de convergencia (Go y TS) y e2e con dos navegadores emparejados.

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
