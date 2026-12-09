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
