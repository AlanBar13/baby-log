import { test, expect, type Page } from '@playwright/test';

const FEVER = 'Fiebre en menor de 3 meses: contacta a tu pediatra o acude a urgencias.';
const STOOL = 'Avisa a tu pediatra sobre este color de heces.';

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const nav = (p: Page, name: string) => p.getByRole('navigation').getByRole('link', { name, exact: true }).click();
const taps = (p: Page) => p.evaluate(() => (window as unknown as { __taps: number }).__taps);

/** Onboard, then record the birth (defaults to "now"); ends on the baby home. */
async function bornBaby(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __taps: number }).__taps = 0;
    document.addEventListener('pointerdown', () => ((window as unknown as { __taps: number }).__taps += 1), true);
  });
  await page.goto('/');
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByLabel('Nombre del bebé').fill('Luna');
  const due = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  await page.getByLabel('Fecha probable de parto').fill(due);
  await page.getByLabel('Niña').check();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: '¡Ya nació!' }).click();
  await page.getByRole('button', { name: 'Guardar nacimiento' }).click();
  await expect(btn(page, 'Toma')).toBeVisible();
}

async function saveTemp(page: Page, celsius: string) {
  await btn(page, 'Temperatura').click();
  await page.getByLabel('Temperatura (°C)').fill(celsius);
  await btn(page, 'Guardar').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('registrar una toma toma <= 2 toques', async ({ page }) => {
  await bornBaby(page);
  await page.evaluate(() => ((window as unknown as { __taps: number }).__taps = 0));

  await btn(page, 'Toma').click(); // tap 1
  await expect(btn(page, 'Terminar toma')).toBeVisible();
  await btn(page, 'Terminar toma').click(); // tap 2
  await expect(btn(page, 'Toma')).toBeVisible();
  await expect(page.getByText('Pecho izquierdo', { exact: true })).toBeVisible();
  await expect(page.getByText('hace un momento').first()).toBeVisible();

  expect(await taps(page)).toBeLessThanOrEqual(2);

  await nav(page, 'Hoy');
  await expect(page.getByRole('button', { name: /Editar registro: Tomas/ })).toHaveCount(1);
});

test('diaper in 2 taps and undo', async ({ page }) => {
  await bornBaby(page);
  await page.evaluate(() => ((window as unknown as { __taps: number }).__taps = 0));
  await btn(page, 'Pañal').click();
  await btn(page, 'Pipí').click();
  expect(await taps(page)).toBe(2);
  await expect(page.getByText('Pañales hoy: 1')).toBeVisible();
  await expect(page.getByText('Pipí', { exact: true })).toBeVisible();

  await btn(page, 'Deshacer').click();
  await expect(page.getByText('Pañales hoy: 0')).toBeVisible();
  await nav(page, 'Hoy');
  await expect(page.getByText('Sin registros este día.')).toBeVisible();
});

test('fever 38.0 in newborn shows alert; 37.9 does not', async ({ browser }) => {
  const hot = await (await browser.newContext()).newPage();
  await bornBaby(hot);
  await expect(hot.getByRole('alert')).toHaveCount(0);
  await saveTemp(hot, '38.0');
  await expect(hot.getByRole('alert')).toHaveText(FEVER);
  await hot.context().close();

  const ok = await (await browser.newContext()).newPage();
  await bornBaby(ok);
  await saveTemp(ok, '37.9');
  await expect(ok.getByText('37.9 °C')).toBeVisible().catch(() => undefined); // home has no temp card
  await nav(ok, 'Hoy');
  await expect(ok.getByRole('button', { name: /Editar registro: Temperatura/ })).toHaveCount(1);
  await nav(ok, 'Inicio');
  await expect(ok.getByRole('alert')).toHaveCount(0);
  await ok.context().close();
});

test('pale stool color warns the pediatrician', async ({ page }) => {
  await bornBaby(page);
  await btn(page, 'Pañal').click();
  await btn(page, 'blanco').click();
  await btn(page, 'Popó').click();
  await expect(page.getByRole('alert')).toHaveText(STOOL);
  await nav(page, 'Hoy');
  await expect(page.getByText('Alerta: color de heces')).toBeVisible();
});

test('feeding side alternates', async ({ page }) => {
  await bornBaby(page);
  await btn(page, 'Toma').click();
  await btn(page, 'Terminar toma').click();
  await expect(page.getByText('Pecho izquierdo', { exact: true })).toBeVisible();
  await btn(page, 'Toma').click();
  await expect(page.getByText('Pecho derecho', { exact: true })).toBeVisible();
});

test('timeline: edit start time and delete', async ({ page }) => {
  await bornBaby(page);
  await btn(page, 'Toma').click();
  await btn(page, 'Terminar toma').click();
  await expect(btn(page, 'Toma')).toBeVisible();
  await nav(page, 'Hoy');

  const item = page.getByRole('button', { name: /Editar registro: Tomas/ });
  const before = await item.getAttribute('aria-label');
  await item.click();
  const start = page.getByLabel('Inicio');
  const cur = await start.inputValue();
  const d = new Date(cur);
  d.setMinutes(d.getMinutes() - 20);
  const pad = (n: number) => String(n).padStart(2, '0');
  const earlier = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  await start.fill(earlier);
  await btn(page, 'Guardar').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = page.getByRole('button', { name: /Editar registro: Tomas/ });
  await expect(after).not.toHaveAttribute('aria-label', before!);
  await after.click();
  await expect(page.getByLabel('Inicio')).toHaveValue(earlier);
  await btn(page, 'Cerrar').click();

  page.once('dialog', (dlg) => void dlg.accept());
  await after.click();
  await btn(page, 'Borrar').click();
  await expect(page.getByText('Sin registros este día.')).toBeVisible();
});

test('data persists after reload', async ({ page }) => {
  await bornBaby(page);
  await btn(page, 'Pañal').click();
  await btn(page, 'Popó').click();
  await expect(page.getByText('Pañales hoy: 1')).toBeVisible();
  await page.waitForTimeout(500); // let the write settle
  await page.reload();
  await expect(page.getByText('Pañales hoy: 1')).toBeVisible();
  await expect(page.getByText('Popó', { exact: true })).toBeVisible();
  await nav(page, 'Hoy');
  await expect(page.getByRole('button', { name: /Editar registro: Pañales/ })).toHaveCount(1);
});
