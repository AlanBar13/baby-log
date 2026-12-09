import { test, expect } from '@playwright/test';

test('PWA installs and works offline', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  const wasm: string[] = [];
  page.on('response', (r) => { if (r.url().endsWith('.wasm')) wasm.push(r.url()); });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && u.origin !== origin) external.push(r.url());
  });

  await page.goto('/');
  await expect(page.getByText('No sustituye la opinión de tu pediatra')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');

  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const res = await page.request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.display).toBe('standalone');
  const sizes = (manifest.icons as { sizes: string }[]).map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));

  await expect.poll(() => wasm.length).toBeGreaterThan(0);
  expect(wasm.every((u) => new URL(u).origin === origin)).toBe(true);
  expect(external, 'requests to non-local hosts').toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('No sustituye la opinión de tu pediatra')).toBeVisible();
  await page.goto('/cualquier/ruta');
  await expect(page.locator("html")).toHaveAttribute("lang", "es-MX");
  await expect(page.getByText("No sustituye la opinión de tu pediatra")).toBeVisible(); // SW served the SPA shell (onboarding gate precedes router 404)
});
