import { defineConfig, devices } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = 4173;
// Fresh DB per run. Only the main process (not workers, which re-evaluate this file) wipes it.
const dbDir = resolve(import.meta.dirname, 'test-results', 'db');
const db = resolve(dbDir, 'e2e.db');
if (process.env.TEST_WORKER_INDEX === undefined) {
  rmSync(dbDir, { recursive: true, force: true });
  mkdirSync(dbDir, { recursive: true });
}

export default defineConfig({
  testDir: '.',
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'go run ./cmd/babylog',
    cwd: '../server',
    env: { BABYLOG_ADDR: `127.0.0.1:${PORT}`, BABYLOG_DB: db },
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
