import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

type Row = { table: string; id: string; [k: string]: unknown; server_seq?: unknown };
type Exported = { household_id: string; rows: Row[] };

const startC = (p: Page) => p.getByRole('button', { name: 'Iniciar contracción' });
const stopC = (p: Page) => p.getByRole('button', { name: 'Terminar contracción' });
const nav = (p: Page, name: string) => p.getByRole('navigation').getByRole('link', { name, exact: true }).click();

async function contraction(p: Page) {
  await nav(p, 'Contracciones');
  await startC(p).click();
  await p.waitForTimeout(1100);
  await stopC(p).click();
  await expect(startC(p)).toBeVisible();
}

async function newDevice(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  return { ctx, page };
}

async function onboard(page: Page) {
  await page.goto('/');
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByLabel('Nombre del bebé').fill('Luna');
  await page.getByLabel('Fecha probable de parto').fill(new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page.getByRole('heading', { name: /Faltan \d+ días/ })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
}

async function exportOf(page: Page): Promise<Exported> {
  await nav(page, 'Ajustes');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar mis datos' }).click();
  return JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
}

const normalize = (e: Exported) =>
  e.rows
    .map(({ server_seq: _s, ...rest }) => rest)
    .sort((a, b) => a.table.localeCompare(b.table) || a.id.localeCompare(b.id));

const live = (e: Exported, table: string, type?: string) =>
  e.rows.filter((r) => r.table === table && !r.deleted && (!type || (r.cols as { type?: string }).type === type));

async function syncNow(page: Page) {
  await nav(page, 'Ajustes');
  await page.getByRole('button', { name: 'Sincronizar ahora' }).click();
  await expect(page.getByText('Sincronizado', { exact: true })).toBeVisible();
}

async function addAppointment(page: Page, doctor: string) {
  await nav(page, 'Citas');
  await page.getByLabel('Fecha y hora').fill(new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16));
  await page.getByLabel('Doctor(a)').fill(doctor);
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('link', { name: new RegExp(doctor) })).toBeVisible();
}

test('two paired browsers converge, revocation and backup restore', async ({ browser }) => {
  test.setTimeout(90_000);
  const A = await newDevice(browser);
  const B = await newDevice(browser);
  const a = A.page;
  const b = B.page;

  // 1. A onboards, records a contraction, connects and creates an invite
  await onboard(a);
  await contraction(a);
  await nav(a, 'Ajustes');
  await a.getByRole('button', { name: 'Conectar con este servidor' }).click();
  await expect(a.getByRole('button', { name: 'Sincronizar ahora' })).toBeVisible();
  await a.getByRole('button', { name: 'Agregar dispositivo' }).click();
  const code = ((await a.getByLabel(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/).first().textContent()) ?? '').replace(/\W/g, '');
  expect(code).toHaveLength(8);

  // 2. B joins
  await b.goto('/unirme');
  await b.getByLabel('Código de invitación').fill(code);
  await b.getByLabel('Nombre de este dispositivo').fill('Celular de Beto');
  await b.getByRole('button', { name: 'Unirme', exact: true }).click();
  await expect(b.getByRole('heading', { name: '¿Quién eres?' })).toBeVisible({ timeout: 20_000 });
  await b.getByRole('button', { name: 'Soy alguien nuevo' }).click();
  await b.getByLabel('Tu nombre').fill('Beto');
  await b.getByRole('button', { name: 'Continuar' }).click();
  await expect(b.getByRole('heading', { name: /Faltan \d+ días/ })).toBeVisible({ timeout: 20_000 });
  await b.evaluate(() => navigator.serviceWorker.ready);
  await nav(b, 'Contracciones');
  await expect(b.locator('tbody tr')).toHaveCount(1);

  // 3. real time via SSE
  await contraction(a);
  await expect(b.locator('tbody tr')).toHaveCount(2, { timeout: 15_000 });
  await expect(b.getByText('en curso')).toHaveCount(0, { timeout: 15_000 }); // end update arrived too

  // 4. offline on both
  await A.ctx.setOffline(true);
  await B.ctx.setOffline(true);
  await nav(a, 'Movimientos');
  await a.getByRole('button', { name: 'Iniciar sesión' }).click();
  await a.getByRole('button', { name: '+1 movimiento' }).click();
  await expect(a.getByText('Movimientos: 1')).toBeVisible();
  await a.getByRole('button', { name: '+1 movimiento' }).click();
  await expect(a.getByText('Movimientos: 2')).toBeVisible();
  await a.getByRole('button', { name: 'Terminar', exact: true }).click();
  await expect(a.getByText(/2 movimientos en /)).toBeVisible();
  await addAppointment(a, 'Dra. Pérez');

  await contraction(b); // 3 on B
  await nav(b, 'Contracciones');
  await expect(b.locator('tbody tr')).toHaveCount(3);
  await b.locator('tbody tr').first().getByRole('button', { name: 'Borrar' }).click();
  await expect(b.locator('tbody tr')).toHaveCount(2);

  await A.ctx.setOffline(false);
  await B.ctx.setOffline(false);
  // two rounds so each side pulls what the other pushed
  for (const p of [a, b, a, b]) await syncNow(p);

  const ea = await exportOf(a);
  const eb = await exportOf(b);
  expect(normalize(eb)).toEqual(normalize(ea));
  expect(live(ea, 'events', 'contraction')).toHaveLength(2);
  expect(live(ea, 'events', 'fetal_movement_session')).toHaveLength(1);
  expect(live(ea, 'appointments')).toHaveLength(1);
  await nav(a, 'Contracciones');
  await expect(a.locator('tbody tr')).toHaveCount(2);
  await nav(b, 'Contracciones');
  await expect(b.locator('tbody tr')).toHaveCount(2);

  // 6. backup restore in a fresh context C (before revocation, same household)
  const C = await newDevice(browser);
  const exp = await exportOf(a);
  await C.page.goto('/');
  await C.page.locator('input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exp))
  });
  await expect(C.page.getByRole('heading', { name: '¿Quién eres?' })).toBeVisible({ timeout: 20_000 });
  await C.page.getByRole('button', { name: 'Ana' }).click();
  await expect(C.page.getByRole('heading', { name: /Faltan \d+ días/ })).toBeVisible({ timeout: 20_000 });
  await nav(C.page, 'Contracciones');
  await expect(C.page.locator('tbody tr')).toHaveCount(2);
  const ec = await exportOf(C.page);

  expect(normalize(ec)).toEqual(normalize(ea));
  await C.ctx.close();

  // 5. revocation: A disconnects B
  await nav(a, 'Ajustes');
  const item = a.locator('li', { hasText: 'Celular de Beto' });
  await item.getByRole('button', { name: 'Desconectar' }).click();
  await expect(a.locator('li', { hasText: 'Celular de Beto' })).toHaveCount(0);
  await syncNow(b).catch(() => {});
  await expect(b.getByText('Este dispositivo fue desconectado del hogar')).toBeVisible({ timeout: 15_000 });
  await nav(b, 'Contracciones');
  await expect(b.locator('tbody tr')).toHaveCount(2);

  await A.ctx.close();
  await B.ctx.close();
});
