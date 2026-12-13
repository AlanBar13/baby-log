# Changelog

## Fase 5 — Seguimiento médico

- Pestaña "Salud" en el modo bebé con Crecimiento, Vacunas, Tamizajes y Citas.
- Crecimiento: mediciones de peso, talla y perímetro cefálico; gráficas SVG propias con las curvas OMS P3/P15/P50/P85/P97 y el percentil de la última medición.
- Tablas LMS oficiales de la OMS (0–5 años) convertidas a JSON en `packages/medical-rules/who/`, con su URL de origen y el script de conversión; solo se cargan en la pantalla de Crecimiento.
- Vacunas: catálogo editable, dosis aplicadas (fecha, lote, lugar, reacción) y próximas con las vencidas resaltadas. La semilla de la Cartilla Nacional queda vacía (`TODO(medical)`) hasta tener una fuente verificable.
- Tamizajes neonatales: metabólico, auditivo, cardiaco, visual y cadera, con resultado y fecha.
- Citas pediátricas: las preguntas sin responder de citas pasadas se acumulan y se precargan en la siguiente; el modo embarazo sigue con citas prenatales.
- Recordatorio de vacuna próxima (cliente y servidor, vectores compartidos).
- Nuevas tablas sincronizadas: `measurements`, `vaccine_catalog`, `vaccine_doses`, `screenings` (migración v4 del cliente).
- Servidor: logs JSON estructurados (una línea por petición, sin rutas crudas, IPs, tokens ni datos de salud) con `BABYLOG_LOG_LEVEL`; los errores de push ya no exponen el endpoint del dispositivo.
- Pruebas: el percentil coincide con 126 valores de referencia de la OMS; migración v4 conserva los recordatorios; consulta de vacunas pendientes en Go.

## Diseño visual

- Design tokens en `web/src/lib/ui/tokens.css` a partir de `docs/design/`: glassmorphism con fondos pastel de día y modo noche azul marino con acento ámbar (según `05-modo-noche`), automático por la preferencia del sistema.
- Contraste WCAG AA verificado para texto sobre vidrio; objetivos táctiles ≥ 48 px; fondo sólido si no hay `backdrop-filter` o con transparencia reducida.
- Componentes base: tarjeta de vidrio, botón grande, pastilla, barra de pestañas e íconos SVG propios (sin dependencias).
- Todas las pantallas usan los tokens: inicio del bebé con botones grandes, línea de tiempo con insignias por categoría, modo embarazo, hojas, toast y formularios.
- Página `/dev/estilos` para revisar tokens y componentes, solo en desarrollo.

## Fase 4 — Recordatorios y push

- Recordatorios sincronizados: próxima toma (horas después de la última), medicamento (cada X h hasta una fecha) y cita (minutos antes). Pantalla `/recordatorios` para crearlos, activarlos y borrarlos, con la próxima hora.
- Web Push implementado con la stdlib de Go (cifrado aes128gcm + VAPID ES256), sin dependencias nuevas; claves VAPID generadas al primer arranque. `BABYLOG_VAPID_SUBJECT` opcional.
- Scheduler en el servidor (cada 30 s) que avisa a todos los dispositivos del hogar; payload sin datos médicos. Solo dispara instancias con ≤ 15 min de retraso y nunca repite una.
- Suscripciones solo a servicios de push conocidos (evita SSRF); revocar un dispositivo borra sus suscripciones.
- Activar, probar y desactivar notificaciones por dispositivo; sin servidor, los recordatorios suenan con la app abierta.
- Guía de instalación en iOS para recibir notificaciones.
- El recordatorio de vacuna se mueve a la fase 5 (depende del catálogo).
- Pruebas: vectores compartidos Go/TS, descifrado de push, e2e de la pantalla y test de aceptación con dos dispositivos emparejados.

## Fase 3 — Modo bebé: registro rápido

- "¡Ya nació!": formulario con los datos del nacimiento (no acepta fechas futuras) que cambia la app al modo bebé.
- Inicio del modo bebé: tarjetas de "hace cuánto" (última toma con lado, pañales del día, sueño), cronómetros de Toma y Sueño (un toque inicia, otro termina; la toma alterna el lado) y registros de pañal, temperatura, medicamento, cordón e ictericia con foto local.
- Deshacer durante 5 s después de cada registro; un solo cronómetro abierto por tipo, aun entre dispositivos.
- Línea de tiempo "Hoy" por día, filtrable por tipo, con edición de hora, datos y nota, y borrado.
- Paquete `@babylog/medical-rules`: alerta de fiebre (≥ 38.0 °C en menor de 90 días) y de heces pálidas, con los textos de PLAN §7; banners fijos arriba del inicio.
- Fotos guardadas en una tabla local de la base (no se sincronizan ni se exportan).
- Pruebas: umbrales exactos de las alertas y e2e que verifica que una toma se registra en 2 toques.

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
