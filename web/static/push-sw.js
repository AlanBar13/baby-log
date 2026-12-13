// Web Push handlers, loaded by the generated Workbox SW via importScripts (see vite.config.ts).
// Strings mirror web/src/lib/i18n/es-MX.ts (rem.notify.*); keep them in sync.
const BODY = {
  feeding: 'Recordatorio de toma',
  medication: 'Recordatorio de medicamento',
  appointment: 'Recordatorio de cita',
  vaccine: 'Vacuna próxima',
  test: 'Notificación de prueba'
};

self.addEventListener('push', (event) => {
  let p = {};
  try { p = (event.data && event.data.json()) || {}; } catch { /* malformed payload: show generic text */ }
  event.waitUntil(
    self.registration.showNotification('Baby Log', {
      body: (Object.hasOwn(BODY, p.kind) && BODY[p.kind]) || 'Recordatorio',
      tag: p.id || p.kind || 'reminder',
      icon: '/pwa-192x192.png'
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => 'focus' in c);
      return open ? open.focus() : self.clients.openWindow('/');
    })
  );
});
