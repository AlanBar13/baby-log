export const messages = {
  'app.title': 'Baby Log',
  'home.offline_info': 'Esta app funciona sin conexión: tus registros se guardan en este dispositivo.',
  'disclaimer': 'Esta app es una bitácora. No sustituye la opinión de tu pediatra.',
  'conn.online': 'En línea',
  'conn.offline': 'Sin conexión'
} as const;

export type MessageKey = keyof typeof messages;

export function t(key: MessageKey): string {
  return messages[key];
}
