import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

const SYNC_PORT = 8787
// A fresh local Durable Object store per run, so groups never leak between runs.
const state = mkdtempSync(join(tmpdir(), 'tally-e2e-'))

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Pixel 7'],
    // PLAYWRIGHT_CHANNEL=chrome runs against an installed Chrome; CI uses the bundled Chromium.
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  },
  webServer: [
    {
      // The real Worker and Durable Object, for sync (ADR-0008).
      command: `pnpm --filter chit-server exec wrangler dev --port ${SYNC_PORT} --ip 127.0.0.1 --persist-to ${state} --log-level warn`,
      port: SYNC_PORT,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm build && pnpm preview',
      url: 'http://localhost:4173',
      // Never reuse: a running preview serves whatever dist/ it was started on.
      reuseExistingServer: false,
      env: { VITE_DEV_HOOK: '1', VITE_SYNC_URL: `ws://127.0.0.1:${SYNC_PORT}/g/` },
    },
  ],
})
