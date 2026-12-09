# Changelog

## Fase 0 — Esqueleto

- Servidor Go (solo stdlib) que sirve la SPA embebida y `GET /api/health`; fallback SPA, 404 para assets faltantes, headers de caché y apagado ordenado.
- App SvelteKit 3 + Svelte 5 en modo SPA, PWA instalable que funciona sin conexión; tema oscuro, i18n es-MX y aviso médico.
- Monorepo con pnpm workspaces, Makefile, CI de GitHub Actions, Dockerfile multi-stage (distroless) y docker-compose.
- Prueba e2e con Playwright: service worker activo, recarga sin conexión, manifest y cero peticiones externas.
