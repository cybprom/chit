import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { SYNC_PORT } from './e2e/ports.ts'

const SYNC_URL = `ws://127.0.0.1:${SYNC_PORT}/g/`
const PREVIEW = 'http://localhost:4173'
// The dev server runs React in StrictMode with development checks, as a person testing
// locally sees it; the preview build does neither.
const DEV = 'http://localhost:5174'
// A fresh local Durable Object store per run, so groups never leak between runs.
const state = mkdtempSync(join(tmpdir(), 'tally-e2e-'))

// PLAYWRIGHT_CHANNEL=chrome runs the Chromium projects against an installed Chrome.
const channel = process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // In CI, list as well: the log names every test and whether it ran, skipped or passed.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  projects: [
    { name: 'chromium', use: { ...devices['Pixel 7'], ...channel, baseURL: PREVIEW } },
    // WebKit's focus and timing tests flaked only beside other workers (GOTCHAS 2026-12-10);
    // two at a time, they hold.
    { name: 'webkit', use: { ...devices['iPhone 14'], baseURL: PREVIEW }, workers: 2 },
    // The screen-by-screen design checks run on the preview build: styling is the same here.
    { name: 'chromium-dev', use: { ...devices['Pixel 7'], ...channel, baseURL: DEV }, testIgnore: /assertions\.spec\.ts/ },
  ],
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
      url: PREVIEW,
      // Never reuse: a running preview serves whatever dist/ it was started on.
      reuseExistingServer: false,
      env: { VITE_DEV_HOOK: '1', VITE_SYNC_URL: SYNC_URL },
    },
    {
      command: 'pnpm exec vite --port 5174 --strictPort',
      url: DEV,
      reuseExistingServer: false,
      env: { VITE_SYNC_URL: SYNC_URL },
    },
  ],
})
