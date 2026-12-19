// What moved, for the motion checks (DESIGN §3 Motion, ADR-0025).
import type { Page } from '@playwright/test'

export type Motion = { readonly on: string; readonly moves: string; readonly ms: number }

// Every animation that runs while `act` plays out: what it is on, what it moves, how long.
export async function motionDuring(page: Page, act: () => Promise<void>): Promise<Motion[]> {
  await page.evaluate(() => {
    const seen = new Map<string, Motion>()
    ;(window as unknown as { motions: Map<string, Motion> }).motions = seen
    const until = performance.now() + 700
    const tick = () => {
      for (const a of document.getAnimations()) {
        const effect = a.effect as KeyframeEffect | null
        const target = effect?.target ?? null
        const moves =
          a instanceof CSSTransition
            ? a.transitionProperty
            : [...new Set((effect?.getKeyframes() ?? []).flatMap((k) => Object.keys(k)))].filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join(',')
        const on = target === null ? '?' : `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ''}`
        seen.set(`${on} ${moves}`, { on, moves, ms: Number(effect?.getTiming().duration ?? 0) })
      }
      if (performance.now() < until) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await act()
  await page.waitForTimeout(800)
  return page.evaluate(() => [...(window as unknown as { motions: Map<string, Motion> }).motions.values()])
}

// What reduced motion allows (DESIGN §3 Motion): a crossfade of at most 120ms. Colour fades on
// release (120ms) are a press, not movement, and stay.
const CROSSFADE = /^(?:opacity|color|background-color|border(?:-(?:top|right|bottom|left))?-color|outline-color|fill)$/
export const offReduced = (motions: Motion[]) => motions.filter((m) => !m.moves.split(',').every((p) => CROSSFADE.test(p.trim())) || m.ms > 120)

export type Play = { readonly kind: 'roll' | 'slide' | 'draw' | 'words' | 'fade' | 'shift' | 'strike' | 'drop' | 'row' | 'list' | 'screen' | 'digit'; readonly was: string; readonly now: string }

// Every animation script starts, in any page this one becomes, and each `times` as long: what
// plays can be tapped through, and what should not play cannot be too quick to see.
export async function slowed(page: Page, times: number): Promise<void> {
  await page.addInitScript((times) => {
    const plays: unknown[] = []
    ;(window as unknown as { plays: unknown[] }).plays = plays
    addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--duration-screen', `${280 * times}ms`))
    const animate = Element.prototype.animate
    Element.prototype.animate = function (keyframes, options) {
      const { pseudoElement } = options as KeyframeAnimationOptions
      if (typeof pseudoElement === 'string') {
        // Its duration is the token, which is slowed below for the browser's own part too.
        plays.push({ kind: 'screen', was: '', now: pseudoElement })
        return animate.call(this, keyframes, options)
      }
      const blurs = Array.isArray(keyframes) && keyframes.some((k) => 'filter' in k)
      const kind = this.matches('h2') && blurs ? 'words' : blurs ? 'fade' : this.matches('[data-shift]') ? 'shift' : this.matches('[data-amount] span') ? 'digit' : this.matches('main ul') ? 'list' : this.matches('[data-strike]') ? 'strike' : this.matches('[data-count]') ? 'drop' : this.matches('main li, [data-grows]') ? 'row' : this.matches('.roll-column') ? 'roll' : this.matches('.roll-strip') ? 'slide' : this.matches('h2') ? 'words' : 'draw'
      plays.push({ kind, was: this.getAttribute('data-was') ?? '', now: this.textContent ?? '' })
      const timing = options as KeyframeAnimationOptions
      return animate.call(this, keyframes, { ...timing, duration: Number(timing.duration) * times, delay: (timing.delay ?? 0) * times })
    }
  }, times)
}

// What has played since this was last asked, or since the page loaded.
export const played = (page: Page): Promise<Play[]> => page.evaluate(() => (window as unknown as { plays: Play[] }).plays.splice(0))
