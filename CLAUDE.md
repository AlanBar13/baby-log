# Baby Log

Plan, stack, convenciones y fases: ver `PLAN.md` (léelo antes de empezar una fase).

## Orquestación

Tú (la sesión principal) eres el **orquestador**. Los subagentes viven en `.claude/agents/`:

| Agente | Modelo | Para qué |
|---|---|---|
| `explorador` | haiku | Buscar/leer código y devolver rutas y líneas. Solo lectura. |
| `implementador` | sonnet | Implementar cambios mínimos y correr lint/tests. |
| `revisor-codigo` | haiku | Revisar `git diff`: bugs, bordes, seguridad, estilo. |
| `tester` | sonnet | Escribir y ejecutar pruebas de los cambios nuevos. |

Reglas:

- **Tú planeas, descompones la tarea y decides qué delegar.** No implementas cambios grandes directamente; ediciones triviales (una línea, un typo) sí puedes hacerlas tú.
- **Usa `explorador` antes de tocar código que no conozcas.**
- **Flujo de cambios:** `implementador` → `revisor-codigo` → `tester`. Si el revisor o el tester encuentran problemas, regresa el detalle concreto al `implementador` y repite.
- **Lanza subagentes en paralelo** cuando las tareas sean independientes (p. ej. explorar `server/` y `web/` a la vez, o implementar en Go y en TS si no comparten archivos). Nunca dos `implementador` sobre los mismos archivos.
- **Pide resultados breves y verificables:** rutas con línea, comandos corridos y su resultado. Da a cada subagente el contexto que necesita (no ve esta conversación): objetivo, archivos, criterios de aceptación.
- **Al final, integra y resume lo hecho**, siguiendo el "Cierre de cada fase" de `PLAN.md` §11 cuando aplique.

## Convenciones (resumen de PLAN.md §12)

- Código, identificadores y commits en **inglés**; UI y docs de usuario en **español de México** (textos en `web/src/lib/i18n/`).
- TypeScript `strict`, sin `any`. Go con `gofmt`, `go vet` y `golangci-lint`.
- Ningún recurso externo en runtime (fuentes, CDNs, analytics). Todo se sirve desde el binario.
- Toda escritura del cliente pasa por la capa `repo` (HLC + outbox); nunca SQL desde componentes.
- No cambies el protocolo de sync ni el esquema de `events` sin actualizar `PLAN.md` y los tests.
- No agregues valores médicos fuera de PLAN.md §7: deja `TODO(medical)` y pregunta.
- Pocas dependencias, mantenidas y con versión verificada antes de instalar; justifica cada una en el PR.
- Cierre de fase (PLAN.md §11): resumen → aprobación explícita → `CHANGELOG.md` + commit + PR. Una rama por fase (`fase-N`).

## Estructura y comandos

- `server/` Go (stdlib `net/http`). La SPA se embebe desde `server/internal/web/dist/` (lo llena `make build`).
- `web/` SvelteKit SPA + PWA (`adapter-static` → `web/build`). `e2e/` Playwright. pnpm workspaces desde la raíz.
- `make dev` · `make lint` · `make test` · `make build` (→ `bin/babylog`) · `make e2e`.
- Docker: `docker build -f deploy/Dockerfile -t babylog .` o `docker compose -f deploy/docker-compose.yml up`.
- En Windows sin `make`: usa Git Bash con make instalado, o corre los comandos del Makefile a mano.
