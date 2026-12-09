import { expect, test } from 'vitest';
import { t } from './es-MX';

test('t returns the message for an existing key', () => {
  expect(t('app.title')).toBe('Baby Log');
});
