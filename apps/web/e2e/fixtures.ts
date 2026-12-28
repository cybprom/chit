// Every spec's `test`: fails a test on any Content Security Policy violation, in any page of
// any context it opened. The dev-server project runs without a policy, so it reports none.
// Each context also records when a sheet's uncovered rows take taps again, for `tap`.
import { test as base, type BrowserContext, expect, type Page, type PageScreenshotOptions } from '@playwright/test'
import { recordUncovered } from './touch.ts'

export type Violation = { readonly page: string; readonly directive: string; readonly blocked: string; readonly sample: string; readonly source: string }

// The running test's violations.
let current: Violation[] | undefined

type Report = (violation: Omit<Violation, 'page'>) => void

const watch = async (context: BrowserContext, violations: Violation[]): Promise<void> => {
  await context.exposeBinding('reportCspViolation', ({ page }, violation: Omit<Violation, 'page'>) => {
    violations.push({ page: page.url(), ...violation })
  })
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { reportCspViolation: Report }).reportCspViolation
      report({ directive: event.effectiveDirective, blocked: event.blockedURI, sample: event.sample, source: event.sourceFile })
    })
  })
  await context.addInitScript(recordUncovered)
}

export const test = base.extend<{ csp: Violation[] }>({
  csp: [
    async ({ browser, context }, use) => {
      const violations: Violation[] = []
      current = violations
      await watch(context, violations)
      const newContext = browser.newContext.bind(browser)
      browser.newContext = async (options) => {
        const created = await newContext(options)
        await watch(created, violations)
        return created
      }
      await use(violations)
      current = undefined
      browser.newContext = newContext
      expect(violations, 'Content Security Policy violations').toEqual([])
    },
    { auto: true },
  ],
})

// `caret: 'initial'`: hiding the caret inserts an inline <style> too, in every engine.
// Playwright's WebKit screenshot inserts an inline <style> (to hide scrollbars), which the
// policy rightly refuses: one report per shot, from no source file. Every screenshot goes
// through here, and that one report is set aside; anything else still fails the test.
const harness = (v: Violation) => v.directive === 'style-src-elem' && v.blocked === 'inline' && v.source === ''

export async function screenshot(page: Page, options: PageScreenshotOptions = {}): Promise<Buffer> {
  const png = await page.screenshot({ caret: 'initial', ...options })
  const violations = current
  if (violations === undefined || page.context().browser()?.browserType().name() !== 'webkit') return png
  for (let tries = 0; tries < 20; tries++) {
    const at = violations.findIndex(harness)
    if (at >= 0) {
      violations.splice(at, 1)
      break
    }
    await page.waitForTimeout(50)
  }
  return png
}
