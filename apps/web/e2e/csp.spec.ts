// The built app runs under its Content Security Policy, and the fixture that fails every
// test on a violation can see one.
import { expect } from '@playwright/test'
import { test } from './fixtures.ts'

test('the built app carries its policy; an inline script and a connection elsewhere are refused and reported', async ({ page, csp }, info) => {
  test.skip(info.project.name === 'chromium-dev', 'the dev server runs without a policy')
  await page.goto('/')
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /script-src 'self'; style-src 'self';/)
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.ranInline = true'
    document.head.append(script)
  })
  expect(await page.evaluate(() => (window as unknown as { ranInline?: boolean }).ranInline)).toBeUndefined()
  expect(await page.evaluate(() => fetch('https://example.com/').then(() => 'fetched', () => 'refused'))).toBe('refused')
  await expect.poll(() => csp.map((v) => v.directive).sort()).toEqual(['connect-src', 'script-src-elem'])
  // Seen, so this test's own check passes.
  csp.length = 0
})
