import { test, expect, type Page } from '@playwright/test';

const startC = (p: Page) => p.getByRole('button', { name: 'Iniciar contracción' });
const stopC = (p: Page) => p.getByRole('button', { name: 'Terminar contracción' });

async function contraction(p: Page) {
  await startC(p).click();
  await p.waitForTimeout(1100);
  await stopC(p).click();
  await expect(startC(p)).toBeVisible();
}
const nav = (p: Page, name: string) => p.getByRole('navigation').getByRole('link', { name, exact: true }).click();

test('pregnancy mode persists and works without server', async ({ browser }) => {
  const context = await browser.newContext();
  let page = await context.newPage();
  await page.goto('/');

  // onboarding
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByLabel('Nombre del bebé').fill('Luna');
  const due = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
  await page.getByLabel('Fecha probable de parto').fill(due);
  await page.getByLabel('Niña').check();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page.getByRole('heading', { name: /Faltan \d+ días/ })).toBeVisible();
  await expect(startC(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // service worker active before going offline later
  await page.evaluate(() => navigator.serviceWorker.ready);

  // contractions
  await nav(page, 'Contracciones');
  await contraction(page);
  await contraction(page);
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.getByText('Contracciones: 2')).toBeVisible();
  await expect(page.getByText('Duración promedio: —')).toHaveCount(0);

  // movements
  await nav(page, 'Movimientos');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  for (let i = 1; i <= 3; i++) {
    await page.getByRole('button', { name: '+1 movimiento' }).click();
    await expect(page.getByText(`Movimientos: ${i}`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await expect(page.getByText(/3 movimientos en /)).toBeVisible();

  // appointment
  await nav(page, 'Citas');
  const future = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16);
  await page.getByLabel('Fecha y hora').fill(future);
  await page.getByLabel('Doctor(a)').fill('Dra. Pérez');
  const q = page.getByPlaceholder('Nueva pregunta');
  await q.fill('¿Dieta?');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await q.fill('¿Ejercicio?');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: /Dra\. Pérez/ }).click();
  await expect(page.getByText('¿Dieta?')).toBeVisible();
  await expect(page.getByText('¿Ejercicio?')).toBeVisible();
  await page.getByLabel('¿Dieta?').check();
  await expect(page.getByLabel('¿Dieta?')).toBeChecked();
  await expect(page.locator('span.done')).toHaveText('¿Dieta?'); // stored value re-rendered = write finished

  // persistence: close page, open a new one in the same context
  const verify = async (p: Page, contractions: number) => {
    await p.goto('/');
    await expect(startC(p)).toBeVisible();
    await expect(p.getByLabel('Tu nombre')).toHaveCount(0);
    await p.goto('/contracciones');
    await expect(p.locator('tbody tr')).toHaveCount(contractions);
    await p.goto('/movimientos');
    await expect(p.getByText(/3 movimientos en /)).toBeVisible();
    await p.goto('/citas');
    await p.getByRole('link', { name: /Dra\. Pérez/ }).click();
    await expect(p.getByLabel('¿Dieta?')).toBeChecked();
    await expect(p.getByLabel('¿Ejercicio?')).not.toBeChecked();
    await expect(p.getByRole('alert')).toHaveCount(0);
  };
  await page.close();
  page = await context.newPage();
  await verify(page, 2);

  // no server
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/contracciones');
  await contraction(page);
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await context.setOffline(false);
  await context.close();
});
