import { test, expect, type Page } from '@playwright/test';

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const nav = (p: Page, name: string) => p.getByRole('navigation').getByRole('link', { name, exact: true }).click();

async function bornBaby(page: Page) {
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

test('feeding reminder: create, next time, toggle, delete, persists on reload', async ({ page }) => {
  await bornBaby(page);
  await btn(page, 'Toma').click();
  await btn(page, 'Terminar toma').click();
  await expect(btn(page, 'Toma')).toBeVisible();

  await nav(page, 'Recordatorios');
  await expect(page.getByText('Aún no tienes recordatorios.')).toBeVisible();
  await page.getByLabel('Horas después de la última toma').fill('3');
  await btn(page, 'Agregar').click();

  const item = page.getByRole('listitem').filter({ hasText: 'Próxima toma' });
  await expect(item).toContainText('3 h después de la última toma');
  await expect(item).toContainText('Próximo:');

  await page.reload();
  await expect(item).toContainText('Próximo:');

  const box = item.getByRole('checkbox');
  await box.uncheck();
  await expect(item).not.toContainText('Próximo:');
  await page.reload();
  await expect(item.getByRole('checkbox')).not.toBeChecked();
  await item.getByRole('checkbox').check();
  await expect(item).toContainText('Próximo:');

  page.once('dialog', (d) => void d.accept());
  await item.getByRole('button', { name: 'Borrar' }).click();
  await expect(item).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Aún no tienes recordatorios.')).toBeVisible();
});
