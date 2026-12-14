# Baby Log — Plan de implementación

> Documento para un agente de código (Claude Code). Léelo completo antes de empezar.
> Trabaja **una fase a la vez**, en orden. No pases a la siguiente fase sin cumplir sus criterios de aceptación.

---

## 1. Contexto

App web para que unos papás lleven el seguimiento médico y diario de su bebé (y de la recta final del embarazo).
Uso inicial: una familia (2 personas, 2 celulares). Meta a futuro: proyecto open source que otras familias
puedan hospedar ellas mismas, con posibilidad de vender una versión hospedada.

### Principios (no negociables)

1. **Local-first.** Toda la app funciona sin conexión y sin servidor. Los datos viven en el dispositivo; el servidor solo sincroniza.
2. **Self-hosting trivial.** El servidor es **un solo binario** (o un contenedor) con SQLite. Sin Postgres, Redis ni servicios externos.
3. **Privacidad.** Ningún dato sale a terceros: nada de analytics, CDNs externos ni fuentes remotas. Todo se sirve desde el binario.
4. **Registro en 2 toques.** La acción más común (registrar toma, pañal o sueño) se hace con una mano, de madrugada, en ≤2 toques.
5. **Los datos son del usuario.** Exportar e importar todo debe existir desde temprano (fase 2).
6. **No es un dispositivo médico.** La app registra y recuerda; no diagnostica. Las alertas médicas son umbrales fijos y documentados, con un texto que recomienda contactar al pediatra.

### Fuera de alcance (por ahora)

- Apps nativas (la PWA instalable cubre iOS y Android).
- Colaboración en tiempo real tipo documento (no hay texto colaborativo).
- Multi-tenant SaaS (el diseño no debe impedirlo, pero no se construye ahora).
- Integraciones con básculas, termómetros o wearables.

---

## 2. Stack

| Capa | Tecnología | Notas |
|---|---|---|
| Servidor | **Go** (versión estable más reciente) | `net/http` de la stdlib con el router de Go ≥1.22. Sin framework web. |
| BD servidor | **SQLite** vía `modernc.org/sqlite` | Sin CGO, para cross-compile fácil (amd64/arm64). WAL activado. |
| Migraciones | `pressly/goose` con migraciones embebidas (`embed`) | Se ejecutan al arrancar. |
| Queries | `sqlc` | SQL explícito y tipado. |
| Frontend | **SvelteKit** (Svelte 5 runes) + TypeScript estricto | `adapter-static`, modo SPA. El build se embebe en el binario Go con `embed`. |
| BD cliente | **SQLite WASM** (`@sqlite.org/sqlite-wasm`) con persistencia OPFS en un Web Worker | Fallback si no hay OPFS: verifícalo en Safari iOS y documenta el resultado. |
| PWA | `@vite-pwa/sveltekit` | Instalable, offline, ícono y splash. |
| Push | Web Push con VAPID (`SherClockHolmes/webpush-go` o equivalente mantenido) | Solo si hay servidor. |
| Estilos | CSS propio con variables, o Tailwind | Modo oscuro por defecto en la noche. Sin fuentes externas. |
| Tests | `go test`, Vitest, Playwright | Playwright incluye pruebas offline. |
| Empaquetado | Dockerfile multi-stage → imagen `distroless` o `scratch` | Más binarios en GitHub Releases. |

**Antes de instalar cualquier dependencia, verifica su versión actual y que siga mantenida.** Si alguna de las de arriba está abandonada, propón una alternativa y espera confirmación.

---

## 3. Arquitectura

```
┌──────────── Celular (PWA) ────────────┐          ┌──────── Servidor (opcional) ────────┐
│ Svelte UI                              │          │ Go binary                            │
│   │                                    │          │   ├─ /api/sync/push   (POST)         │
│   ▼                                    │  HTTPS   │   ├─ /api/sync/pull   (GET)          │
│ Repo layer (TS)  ──► SQLite WASM/OPFS  │ ◄──────► │   ├─ /api/sync/stream (SSE)          │
│   │                   ├─ tablas        │          │   ├─ /api/pair/*                     │
│   └─► Sync worker ──► └─ outbox        │          │   ├─ /api/push/*  (Web Push)         │
└────────────────────────────────────────┘          │   └─ /  (SPA embebida)               │
                                                    │ SQLite (baby.db)                     │
                                                    └──────────────────────────────────────┘
```

- La UI **solo** lee y escribe en la SQLite local. Nunca espera a la red.
- El sync worker corre en segundo plano: envía el outbox, trae cambios y escucha SSE.
- Sin servidor configurado, la app funciona completa (salvo sincronización y push).

---

## 4. Modelo de datos

### 4.1 Columnas de sincronización (en TODAS las tablas sincronizables)

```
id            TEXT PRIMARY KEY   -- UUIDv7 generado en el cliente
household_id  TEXT NOT NULL
hlc           TEXT NOT NULL      -- Hybrid Logical Clock, string ordenable lexicográficamente
device_id     TEXT NOT NULL      -- último dispositivo que escribió
deleted       INTEGER NOT NULL DEFAULT 0  -- tombstone; nunca se borra físicamente
server_seq    INTEGER            -- asignado por el servidor (solo en el servidor; en el cliente: último visto)
```

### 4.2 Tablas

- `households`: id, name, created_at
- `members`: id, household_id, display_name, role (`parent` | `caregiver`), color
- `devices`: id, household_id, member_id, name, token_hash, last_seen_at, revoked
  (**no se sincroniza**, solo existe en el servidor)
- `babies`: id, household_id, name, sex, birth_at (nullable si aún no nace), due_date,
  birth_weight_g, birth_length_cm, birth_head_cm, gestational_weeks, apgar_1, apgar_5, blood_type, notes
- `events`: tabla genérica para todo lo que es "algo pasó en un momento"
  - id, household_id, baby_id (nullable para eventos del embarazo/mamá), member_id,
    type, started_at, ended_at (nullable), data (JSON), note, + columnas de sync
- `measurements`: id, baby_id, measured_at, weight_g, length_cm, head_cm, source (`home` | `doctor`), + sync
- `vaccine_catalog`: id, household_id, name, dose_label, recommended_age_days (nullable: vacuna sin edad fija), source (`cartilla_mx` | `custom`), + sync
- `vaccine_doses`: id, baby_id, catalog_id, applied_at, lot, place, reaction_note, + sync
- `appointments`: id, household_id, baby_id (nullable), kind (`prenatal` | `pediatra` | `otro`),
  scheduled_at, doctor, location, questions (JSON array), summary, + sync
- `reminders`: id, household_id, kind, rule (JSON), enabled, + sync
  (sin `next_fire_at` guardado: se calcula de la regla y los datos en cliente y servidor; ver §8.1)
- `screenings`: id, baby_id, kind (`metabolico` | `auditivo` | `cardiaco` | `visual` | `cadera`),
  done_at, result (`normal` | `repetir` | `referido` | `pendiente`), note, + sync

### 4.3 Tipos de `events` y su `data`

Define cada tipo con un esquema **Zod** compartido (fuente de verdad en `packages/schema`) y valida al escribir.
En Go, valida al menos el `type` y que `data` sea JSON válido de tamaño razonable.

| type | data |
|---|---|
| `feeding` | `{ method: "breast" \| "bottle", side?: "L" \| "R" \| "both", milk?: "breast" \| "formula", ml?: number }` |
| `diaper` | `{ pee: boolean, poop: boolean, color?: StoolColor, consistency?: string }` |
| `sleep` | `{ location?: string }` (duración = ended_at − started_at) |
| `temperature` | `{ celsius: number, method: "axilar" \| "rectal" \| "oido" \| "frente" }` |
| `medication` | `{ name: string, dose: string, unit: string }` |
| `symptom` | `{ symptoms: string[], photo_ids?: string[] }` |
| `umbilical` | `{ status: "ok" \| "secrecion" \| "enrojecido" \| "cayo" }` |
| `jaundice_check` | `{ photo_id?: string, observation: string }` |
| `tummy_time` | `{}` |
| `contraction` | `{}` (embarazo; duración por started/ended) |
| `fetal_movement_session` | `{ count: number }` (embarazo) |
| `milestone` | `{ key: string }` (fase 7) |
| `food_intro` | `{ food: string, reaction?: string }` (fase 7) |
| `tooth` | `{ tooth: string }` (fase 7) |

`StoolColor` incluye explícitamente los colores pálidos (blanco, gris, amarillo muy claro) para poder disparar la alerta de la sección 7.

Fotos: se guardan como blobs en OPFS en el cliente. La sincronización de fotos es **fase posterior**; al principio solo son locales.

---

## 5. Protocolo de sincronización

Resolución de conflictos: **Last-Write-Wins por fila** usando HLC. Empate en HLC → gana el `device_id` mayor (lexicográfico).
No hace falta merge por campo: el dominio casi siempre agrega filas y las ediciones concurrentes de la misma fila son raras.

### HLC
- Formato: `<unix_ms 13 dígitos>-<contador 4 dígitos hex>-<device_id>`, comparable como string.
- Implementación idéntica en TS y Go, con tests compartidos (mismos vectores de prueba en JSON).

### Cliente
- Cada escritura local, en **la misma transacción**: actualiza la fila (con nuevo HLC) e inserta en `outbox(table, row_id)`.
- Sync loop: `push` del outbox → `pull` desde el último `server_seq` → aplicar LWW → guardar el cursor.
- Disparadores del sync: al abrir la app, al recuperar conexión, al recibir un evento SSE y cada N segundos con la app en primer plano.

### Servidor
- `POST /api/sync/push` — body `{ changes: Row[] }`. Por cada fila: si `incoming.hlc > stored.hlc` → upsert y asignar un `server_seq` nuevo (monotónico global). Responde `{ accepted, rejected[] }`.
- `GET /api/sync/pull?since=<seq>&limit=500` — filas del household con `server_seq > since`, ordenadas. Responde `{ rows, next, hasMore }`.
- `GET /api/sync/stream` — SSE; emite `{ seq }` cuando hay cambios en el household.
- Todo filtrado por el `household_id` del token del dispositivo. **Nunca** confiar en el `household_id` del body.

### Pruebas obligatorias
- Test de convergencia: N clientes simulados hacen escrituras aleatorias offline, sincronizan en orden aleatorio y terminan con el mismo estado. Hazlo como property test.
- Idempotencia: hacer push del mismo cambio dos veces no cambia nada.
- Reloj del dispositivo desfasado ±1 h: el HLC lo tolera.

---

### 5.1 Contrato de la API v1 (Fase 2)

Todas las respuestas son JSON. Errores: `{ "error": "<código>" }` con el status HTTP adecuado. Autenticación: `Authorization: Bearer <device_token>`; token inválido o revocado → `401 {"error":"unauthorized"}`.

**Fila en el cable (`WireRow`)** — igual para push, pull y export:
```json
{ "table": "events", "id": "<uuid>", "hlc": "<hlc>", "device_id": "<uuid>", "deleted": false,
  "cols": { "baby_id": "...", "member_id": "...", "type": "contraction", "started_at": 1, "ended_at": null, "data": {}, "note": null },
  "server_seq": 12 }
```
- `cols` = todas las columnas de la tabla **excepto** las de sync (`id`, `household_id`, `hlc`, `device_id`, `deleted`, `server_seq`), con los mismos nombres y tipos que en el cliente (JSON anidado como objeto, no string).
- `household_id` **no viaja**: el servidor usa el del token. Para la tabla `households`, `id` debe ser igual al household del token.
- `server_seq` solo aparece en pull y export.
- Tablas permitidas: `households`, `members`, `babies`, `events`, `appointments`, `reminders`, `measurements`, `vaccine_catalog`, `vaccine_doses`, `screenings` (se amplía por fase).

**Almacenamiento en el servidor:** una tabla genérica `rows(table_name, id, household_id, hlc, device_id, deleted, server_seq UNIQUE, cols JSON)` con PK `(table_name, id)`. El servidor solo interpreta las columnas de sync; `cols` es opaco salvo validaciones de tamaño (≤ 64 KB) y, para `events`, que `cols.type` sea string no vacío y `cols.data` un objeto. Así el esquema del servidor no cambia en cada fase. `server_seq` es un contador global monotónico asignado dentro de la transacción de escritura.

**Endpoints**
| Método y ruta | Auth | Body → Respuesta |
|---|---|---|
| `POST /api/pair/household` | `X-Setup-Token` si `BABYLOG_SETUP_TOKEN` está definido | `{household_id, device_id, device_name}` → `201 {token}`. `409` si el household o el device ya existen. |
| `POST /api/pair/invite` | sí | — → `201 {code, expires_at}`. Código de 8 caracteres Crockford base32 (sin I, L, O, U), un solo uso, expira en 10 min; se guarda solo su hash. |
| `POST /api/pair/redeem` | no | `{code, device_id, device_name}` → `201 {token, household_id}`. Código inválido, usado o expirado → `400 {"error":"invalid_code"}`. |
| `GET /api/pair/devices` | sí | → `{devices: [{device_id, name, created_at, last_seen_at, revoked, current}]}` |
| `POST /api/pair/devices/{id}/revoke` | sí | → `204`. Puede revocarse a sí mismo. |
| `POST /api/sync/push` | sí | `{changes: WireRow[]}` (≤ 500, body ≤ 2 MB) → `{accepted: number, rejected: [{table, id, reason}]}` |
| `GET /api/sync/pull?since=<seq>&limit=<n>` | sí | → `{rows: WireRow[], next: <seq>, hasMore: bool}`. `limit` default 500, máx 1000. |
| `GET /api/sync/stream` | sí | `text/event-stream`. Emite `data: {"seq":N}` cuando cambia el household; comentario `: ping` cada 25 s. El cliente lo consume con `fetch` (no `EventSource`, para poder mandar el header). |

**Reglas de push**
- Por fila: si no existe, o `incoming.hlc > stored.hlc` (comparación de string) → upsert con nuevo `server_seq`. Si es igual o menor → no cambia nada pero cuenta como `accepted` (idempotencia).
- `rejected` solo para filas inválidas: tabla desconocida, id de otro household, HLC mal formado, `cols` inválido o demasiado grande, o **HLC con más de 24 h en el futuro** respecto al reloj del servidor (`reason: "clock_skew"`). El cliente deja esas filas en el outbox y la UI avisa que revise la hora del dispositivo.
- `device_id` de la fila puede ser de otro dispositivo (reenvío de cambios importados); no se exige que coincida con el del token.

- El sufijo de `device_id` del HLC debe coincidir con `device_id` de la fila (si no → `bad_hlc`).

**Cursor adelantado (restauración de backup):** si en pull `since` es mayor que el `server_seq` máximo actual del servidor → `409 {"error":"cursor_ahead"}`. El cliente entonces vuelve a meter **todas** sus filas locales al outbox, pone `last_seq = 0`, hace push y luego pull completo. LWW hace que esto sea idempotente.

**Stream:** al conectar, el servidor envía de inmediato el `server_seq` máximo actual del household. Si el device se revoca, el stream se cierra.

**Rate limiting:** `pair/household`, `pair/redeem` e `invite`: 10 peticiones por minuto por IP (token bucket en memoria; IPv6 agrupado por /64) → `429`. Máximo 5 invitaciones vivas por household (`429 {"error":"too_many_invites"}`).

**Cliente**
- Aplicar una fila remota: si no existe localmente, o `remote.hlc > local.hlc` → upsert de la fila completa; luego `hlcReceive` con el HLC remoto. Nunca borra el outbox de una fila cuyo HLC local sea mayor.
- Después de un push aceptado, se borra del outbox solo la entrada cuya fila conserva el mismo HLC que se envió (si se editó mientras tanto, se queda).
- Cursor `last_seq` en `meta`. Token en `meta` (local, nunca se exporta).

**Export/import (JSON versionado):** `{ "format": "babylog-export", "version": 1, "exported_at": <ms>, "household_id": "...", "rows": WireRow[] }` con todas las filas, tombstones incluidos. Importar aplica cada fila con la misma regla LWW y agrega al outbox las que ganaron.

**Logs (Fase 5):** el servidor escribe logs JSON en stderr (`slog`). Una línea por petición con `route` (el patrón, nunca la ruta cruda ni la query), `status`, `dur_ms` y `bytes`; sin IP, token ni datos de salud. API en info (5xx en error), archivos de la SPA en debug. Nivel con `BABYLOG_LOG_LEVEL` (`debug|info|warn|error`, default `info`). Cada recordatorio disparado registra `push: fired` con `kind`, `subs` y `failed`.

**Respaldo del servidor:** `babylog backup <archivo>` ejecuta `VACUUM INTO`. La BD vive en `BABYLOG_DB` (default `./data/babylog.db`; en Docker `/data/babylog.db` con volumen).

## 6. Identidad y emparejamiento ("básico, sin auth tradicional")

No hay usuarios con contraseña. El modelo es **hogar + dispositivos emparejados**:

1. El primer dispositivo crea el hogar en el servidor → recibe un `device_token` (32 bytes aleatorios; el servidor guarda solo su hash).
2. Para agregar otro dispositivo: el primero genera un **código de invitación** de un solo uso que expira en 10 min, mostrado como QR y como código de 6–8 caracteres.
3. El segundo dispositivo canjea el código → recibe su propio `device_token`.
4. Cada dispositivo elige qué `member` es ("Alan", "Mamá"). Solo es una etiqueta para saber quién registró qué.
5. Cualquier dispositivo puede revocar a otro.
6. Rate limiting en los endpoints de emparejamiento.

Modo sin servidor: el hogar y el dispositivo se crean solo localmente; al configurar un servidor después, se "sube" el hogar.

Variable `BABYLOG_SETUP_TOKEN` opcional: si está definida, crear un hogar requiere ese token. Así el dueño del servidor evita que extraños lo usen.

---

## 7. Reglas médicas codificadas

Ponlas todas en un solo módulo (`packages/medical-rules`), con fuente y fecha de revisión en un comentario. **No inventes valores médicos.** Si algo no está en esta lista, deja un TODO y pregunta.

| Regla | Comportamiento |
|---|---|
| Temperatura ≥ 38.0 °C con bebé < 90 días | Banner rojo: "Fiebre en menor de 3 meses: contacta a tu pediatra o acude a urgencias." |
| Heces de color pálido (blanco, gris, amarillo muy claro) | Banner: "Avisa a tu pediatra sobre este color de heces." |
| Tomas: tiempo desde la última | Solo muestra el dato; el umbral del recordatorio lo configura el usuario (default 3 h). |
| Pañales del día | Solo muestra el conteo; sin alerta automática en la v1. |
| Curvas de crecimiento | Tablas LMS de los estándares de crecimiento de la OMS (0–5 años: peso, longitud y perímetro cefálico por edad y sexo). Descarga los archivos oficiales de la OMS, conviértelos a JSON en `packages/medical-rules/who/` y documenta la URL de origen. |
| Catálogo de vacunas | Semilla basada en la Cartilla Nacional de Salud de México, **marcada como "verificar con tu pediatra" y editable**. Deja la semilla en un JSON separado y pide al usuario revisarlo; no lo inventes de memoria. |

Texto fijo y visible en Ajustes y en la primera apertura: "Esta app es una bitácora. No sustituye la opinión de tu pediatra."

---

## 8. Recordatorios y notificaciones

- **Con servidor:** el servidor guarda los `reminders` (se sincronizan), calcula `next_fire_at` y envía Web Push a los dispositivos del hogar. El payload lleva lo mínimo ("Recordatorio de toma"), nunca datos médicos.
- **Sin servidor:** los recordatorios solo funcionan con la app abierta (las PWA no pueden programar notificaciones locales de forma confiable). Explícalo en la UI.
- iOS: Web Push solo funciona con la PWA instalada en la pantalla de inicio. Muestra una guía de instalación.
- Tipos de recordatorio v1: próxima toma (relativa a la última), medicamento (cada X h, hasta una fecha), cita, vacuna próxima
  (vacuna se implementa en la fase 5, junto con el catálogo).

### 8.1 Contrato (Fase 4)

**Reglas (`reminders.rule`, por `kind`)** — instancias = momentos en que el recordatorio "toca":
| kind | rule | instancias |
|---|---|---|
| `feeding` | `{ after_min: int 15..1440 }` | una: `started_at` de la última toma no borrada + `after_min` |
| `medication` | `{ name: string, every_min: int ≥ 15, start_at: ms, until: ms \| null }` | `start_at + k·every_min` (k ≥ 0) mientras ≤ `until` |
| `appointment` | `{ before_min: int 0..10080 }` | `scheduled_at − before_min` de cada cita no borrada con `scheduled_at > now` |
| `vaccine` (Fase 5) | `{ before_min: int 0..10080 }` | igual que `appointment`, sobre `due = birth_at + recommended_age_days·1 día` de cada entrada no borrada del catálogo con `recommended_age_days` y sin dosis no borrada para ese bebé, con `due > now` |

- `latestDue(now)` = la instancia más reciente ≤ `now` (o ninguna). Un recordatorio dispara cuando `enabled`, no borrado, `latestDue(now) > last_fired` y `now − latestDue(now) ≤ 15 min`; luego `last_fired = latestDue(now)`. Así nunca se repite la misma instancia, y nada viejo suena al crear o reactivar un recordatorio ni tras una caída larga del servidor.
- Misma lógica en TS y Go con vectores compartidos en `packages/schema/reminder-vectors.json`.
- `last_fired` no se sincroniza: el servidor lo guarda en su tabla `reminder_fired`; el cliente sin servidor, en `meta`.

**Web Push (RFC 8030/8291/8292)** — implementado con la stdlib de Go (`crypto/ecdh`, `crypto/hkdf`, AES-GCM, ES256), sin dependencias.
- Claves VAPID P-256 generadas al primer arranque y guardadas en la BD del servidor (entran en el respaldo). `BABYLOG_VAPID_SUBJECT` (default `https://github.com/AlanBar13/baby-log`).
- Scheduler en el servidor: cada 30 s evalúa los recordatorios de los hogares con suscripciones y manda push a **todas** las suscripciones de dispositivos no revocados del hogar. Payload: `{"kind":"feeding"|"medication"|"appointment"|"vaccine"|"test","id":"<reminder id>"}` — nunca datos médicos; el service worker pone el texto en español. Respuesta 404/410 del push service → se borra la suscripción. `TTL: 3600`, `Urgency: high`.

| Método y ruta | Auth | Body → Respuesta |
|---|---|---|
| `GET /api/push/key` | no | → `{key}` (clave pública VAPID, base64url sin padding, punto sin comprimir de 65 bytes) |
| `POST /api/push/subscribe` | sí | `{endpoint, keys: {p256dh, auth}}` (forma de `PushSubscription.toJSON()`; `endpoint` https ≤ 2 KB, p256dh 65 bytes, auth 16 bytes) → `204`. Upsert por `endpoint`, ligado al dispositivo del token. Inválido o host fuera de la allowlist (`fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com`; evita SSRF) → `400 bad_request`. Endpoint ya registrado por otro hogar → `409 conflict`. |
| `POST /api/push/unsubscribe` | sí | `{endpoint}` → `204` (solo borra si es del mismo hogar) |
| `POST /api/push/test` | sí | → `204`; manda `{"kind":"test"}` a las suscripciones del dispositivo que llama |

Revocar un dispositivo borra sus suscripciones.

---

## 9. UX clave

- **Inicio** = panel de registro rápido:
  - Botones grandes: Toma · Pañal · Sueño · Temperatura · Medicamento.
  - Arriba, tarjetas de "hace cuánto": última toma (con lado), último pañal y sueño en curso.
  - Toma y Sueño son **cronómetros**: un toque empieza y otro termina. Se puede ajustar la hora después.
  - Pañal: un toque abre una hoja con 3 opciones grandes (Pipí / Popó / Ambos); el color es opcional.
- **Deshacer** durante 5 s después de cada registro rápido (toast).
- Toda hora es editable (registrar "hace 20 min").
- Línea de tiempo del día, filtrable por tipo.
- Si aún no nace: el inicio muestra el **modo embarazo** (contracciones, movimientos, citas prenatales). Un botón "¡Ya nació!" captura los datos del nacimiento y cambia al modo bebé.
- Modo oscuro automático; contraste alto; objetivos táctiles ≥ 48 px.
- UI en español de México; textos en archivos i18n desde el día 1 (aunque solo exista `es-MX`).
- Unidades métricas; horas en formato de 24 h configurable.

---

## 10. Estructura del repo

```
baby-log/
├── PLAN.md
├── CLAUDE.md                 # convenciones para el agente (créalo en la fase 0 a partir de la sección 12)
├── server/                   # Go
│   ├── cmd/babylog/main.go
│   ├── internal/{api,sync,pair,push,store,hlc}/
│   ├── migrations/
│   └── sqlc.yaml
├── web/                      # SvelteKit
│   ├── src/lib/{db,sync,repo,ui,i18n}/
│   ├── src/routes/
│   └── static/
├── packages/
│   ├── schema/               # Zod + tipos compartidos + vectores de prueba HLC
│   └── medical-rules/
├── e2e/                      # Playwright
├── deploy/{Dockerfile,docker-compose.yml}
└── .github/workflows/
```

Gestor JS: **pnpm workspaces**. Comandos raíz: `make dev`, `make test`, `make build` (genera un binario con la SPA embebida).

---

## 11. Fases

### Cierre de cada fase (obligatorio)

1. Tests verdes y `make build` funcionando.
2. **Detente y presenta un resumen de cambios para revisión.** Todavía no hagas commit final, push ni PR. El resumen incluye:
   - **Qué se hizo:** funcionalidades, en lenguaje simple.
   - **Archivos:** los principales creados o modificados, agrupados por área (server, web, packages, deploy).
   - **Decisiones tomadas** que no estaban en el plan, con su razón.
   - **Desviaciones del plan**, si las hubo, y por qué.
   - **Criterios de aceptación:** cada uno marcado ✅ o ❌, con cómo se verificó.
   - **Cómo probarlo:** comandos y pasos manuales (incluyendo en el celular cuando aplique).
   - **Pendientes y riesgos** para la siguiente fase.
3. **Espera la respuesta del usuario.**
   - Si pide cambios: aplícalos, vuelve a correr los tests y presenta un resumen actualizado (solo lo que cambió). Repite hasta que apruebe.
   - Solo con aprobación explícita ("aprobado", "adelante", "crea el PR"): actualiza `CHANGELOG.md`, haz commit, crea el PR usando el resumen como descripción y espera instrucción antes de empezar la siguiente fase.

### Fase 0 — Esqueleto
- Monorepo, Makefile, CI (lint + test + build), Dockerfile.
- Servidor Go que sirve la SPA embebida y `GET /api/health`.
- SvelteKit SPA con PWA instalable y funcionando offline (shell).
- `CLAUDE.md` con las convenciones.
- **Aceptación:** `docker run` levanta la app; se instala en el celular y abre en modo avión.

### Fase 1 — Núcleo local + modo embarazo
- SQLite WASM + OPFS en un worker, migraciones del cliente, capa `repo` tipada.
- HLC en TS con sus vectores de prueba.
- Onboarding local: crear hogar, miembro y bebé (con fecha probable de parto).
- Modo embarazo: cronómetro de contracciones (lista con duración e intervalo, más un resumen de la última hora), sesiones de movimientos fetales y citas prenatales con lista de preguntas.
- **Aceptación:** todo funciona sin servidor y persiste al cerrar y reabrir; tests de repo y HLC pasan.

### Fase 2 — Servidor, sincronización, emparejamiento y respaldo
- Migraciones del servidor, `sync/push`, `sync/pull`, SSE, emparejamiento por QR/código, revocación.
- Sync worker en el cliente con outbox.
- **Exportar e importar** el hogar completo (JSON versionado) desde Ajustes.
- Respaldo del servidor: comando `babylog backup <archivo>` (usa `VACUUM INTO`).
- **Aceptación:** dos navegadores emparejados convergen; property test de convergencia pasa; e2e: escribir offline en ambos → reconectar → mismo estado.

### Fase 3 — Modo bebé: registro rápido
- "¡Ya nació!" con datos del nacimiento.
- Toma, pañal, sueño, temperatura, medicamento, cordón e ictericia (foto local).
- Panel de "hace cuánto", línea de tiempo y deshacer.
- Reglas médicas de temperatura y color de heces.
- **Aceptación:** registrar una toma toma ≤ 2 toques (test e2e que lo cuente); las alertas se disparan con los umbrales exactos (tests unitarios).

### Fase 4 — Recordatorios y push
- VAPID, suscripción, scheduler en el servidor y los tipos de recordatorio de la sección 8.
- Guía de instalación en iOS.
- **Aceptación:** el recordatorio de toma llega a los dos dispositivos emparejados.

### Fase 5 — Seguimiento médico
- Mediciones + gráficas de percentiles OMS (SVG propio o librería ligera sin CDN).
- Catálogo de vacunas (semilla editable) + dosis aplicadas + próximas.
- Tamizajes neonatales.
- Citas pediátricas con preguntas pendientes que se acumulan entre citas.
- **Aceptación:** el percentil calculado coincide con valores de referencia de la OMS en ≥ 5 casos de prueba.

### Fase 6 — Robustez para terceros
- Docs de self-hosting (Docker, Raspberry Pi, reverse proxy con HTTPS).
- Imágenes multi-arch y releases automáticos.
- Sincronización de fotos (opcional, con límite de tamaño).
- Auditoría básica de seguridad: headers, CSP sin orígenes externos, rate limits.

### Fase 7 — Crecimiento posterior
- Hitos del desarrollo, ablactación con reacciones, dientes, tummy time, seguimiento posparto de la mamá, varios bebés por hogar, más idiomas.

---

## 12. Convenciones para el agente

- Código, identificadores y commits en **inglés**; UI y documentación de usuario en **español de México**.
- TypeScript `strict`, sin `any`. Go con `golangci-lint`.
- Ningún recurso externo en runtime (fuentes, CDNs, analytics). Revisa la CSP.
- Toda escritura del cliente pasa por la capa `repo` (que gestiona HLC y outbox); nunca escribas SQL desde los componentes.
- No cambies el protocolo de sync ni el esquema de `events` sin actualizar este documento y los tests.
- No agregues valores médicos que no estén en la sección 7: deja un TODO y pregunta.
- Prefiere pocas dependencias y bien mantenidas; justifica cada dependencia nueva en el PR.
- Al terminar cada fase, sigue el **Cierre de cada fase** (sección 11): resumen para revisión → esperar aprobación → PR. Nunca crees un PR ni empieces la siguiente fase sin aprobación explícita.

---

## 13. Decisiones abiertas (pregunta antes de asumir)

1. **Licencia:** AGPL-3.0 (protege el modelo de vender la versión hospedada) vs MIT (más adopción).
2. **Nombre** del proyecto.
3. ~~**Fallback de almacenamiento** si OPFS falla en algún navegador objetivo.~~ **Decidido (Fase 1):** VFS `opfs-sahpool`; si no hay OPFS, la app abre en memoria y muestra un aviso de que no se guardará nada. Sin segundo almacenamiento.
4. **Cifrado de extremo a extremo** de los datos en el servidor (deseable para una versión hospedada; no es necesario para el self-hosting de la v1).

## Diseño visual

Las imágenes en `docs/design/` son **referencia de estilo**, no diseño pixel-perfect
(se generaron con IA y el texto puede venir deformado).

- Estilo: glassmorphism (tarjetas translúcidas con blur, bordes de 1px, fondos con gradientes pastel).
- Antes de construir pantallas, extrae los **design tokens** (colores, radios, sombras, blur,
  tipografía, espaciado) a `web/src/lib/ui/tokens.css` y presenta una página
  `/dev/estilos` con los componentes base para revisión.
- Prioridad sobre la imagen: legibilidad (contraste WCAG AA), objetivos táctiles ≥ 48 px
  y rendimiento (`backdrop-filter` con moderación; fallback sólido si no hay soporte).
- Modo noche según `05-modo-noche.png`.
- Si una imagen contradice el plan (por ejemplo, botones distintos), gana el plan; avísame.