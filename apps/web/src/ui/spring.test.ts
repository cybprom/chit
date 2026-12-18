import { readFileSync } from 'node:fs'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { give, release, SETTLE, springAt, springEasing } from './spring.ts'

// The stops of --ease-spring, as theme.css has them.
const theme = readFileSync(new URL('../styles/theme.css', import.meta.url), 'utf8')
const token = /--ease-spring:\s*linear\(([^)]*)\)/.exec(theme)?.[1] ?? ''
const stops = (easing: string) =>
  [...easing.matchAll(/(-?[\d.]+)(?:\s+([\d.]+)%)?/g)].map((m) => ({ value: Number(m[1]), at: m[2] === undefined ? null : Number(m[2]) / 100 }))
const inner = (easing: string) => /^linear\((.*)\)$/.exec(easing)?.[1] ?? ''

describe('the released sheet (DESIGN §3 Motion 8, ADR-0025)', () => {
  it('is the app spring when let go at rest', () => {
    expect(token).not.toBe('')
    for (const { value, at } of stops(token)) if (at !== null) expect(Math.abs(springAt(at, 0) - value)).toBeLessThan(0.002)
  })

  it('starts where it was let go and ends exactly in place', () => {
    for (const speed of [0, 1, 4, SETTLE]) {
      expect(springAt(0, speed)).toBe(0)
      expect(springAt(1, speed)).toBe(1)
    }
  })

  it('leaves at the finger’s speed', () => {
    for (const speed of [0, 0.5, 2, 6]) expect(springAt(1e-6, speed) / 1e-6).toBeCloseTo(speed, 3)
  })

  it('never passes its end and never turns back, however fast or odd the finger', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: false }), (speed) => {
        const values = stops(inner(springEasing(speed))).map((s) => s.value)
        for (const [i, v] of values.entries()) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(1)
          if (i > 0) expect(v).toBeGreaterThanOrEqual(values[i - 1] ?? 0)
        }
      }),
    )
  })

  it('caps a speed that would overshoot, and ignores one away from where it goes', () => {
    expect(springEasing(1000)).toBe(springEasing(SETTLE))
    expect(springEasing(Number.POSITIVE_INFINITY)).toBe(springEasing(SETTLE))
    expect(springEasing(-3)).toBe(springEasing(0))
    expect(springEasing(Number.NaN)).toBe(springEasing(0))
    // Just past the cap it would rise above 1 and come back.
    const over = SETTLE * 1.5
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => 1 - (1 + (SETTLE - over) * (i / 100)) * Math.exp(-SETTLE * (i / 100))))).toBeGreaterThan(1)
  })

  it('is a linear() easing from 0 to 1, its stops in order', () => {
    const easing = springEasing(2)
    expect(easing).toMatch(/^linear\(0, .*, 1\)$/)
    const at = stops(inner(easing)).flatMap((s) => (s.at === null ? [] : [s.at]))
    expect(at.length).toBeGreaterThan(8)
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1] ?? 0)
  })
})

describe('above its top, the sheet gives a third of the finger’s distance, 24 at most', () => {
  it('follows exactly downward and gives upward', () => {
    expect(give(0)).toBe(0)
    expect(give(37.5)).toBe(37.5)
    expect(give(-3)).toBe(-1)
    expect(give(-60)).toBe(-20)
    expect(give(-72)).toBe(-24)
    expect(give(-500)).toBe(-24)
  })
})

describe('let go, it springs open or closed (thresholds as before)', () => {
  const height = 300
  const at = (dy: number, speed: number, since = 16, cancelled = false) => release({ dy, height, speed, since, cancelled, duration: 260 })

  it('closes past a third of its height, and not at a third', () => {
    expect(at(101, 0).to).toBe('closed')
    expect(at(100, 0).to).toBe('open')
  })

  it('closes on a flick down faster than 0.5 px/ms in the last 100ms, however short', () => {
    expect(at(10, 0.6).to).toBe('closed')
    expect(at(10, 0.5).to).toBe('open')
    expect(at(10, 0.6, 100).to).toBe('open')
    expect(at(10, -2).to).toBe('open')
  })

  it('springs back when the touch is cancelled, wherever it is', () => {
    expect(at(250, 3, 16, true).to).toBe('open')
  })

  it('carries the finger’s speed, as progress per spring, towards where it goes', () => {
    // 1 px/ms over the 180px still to go, for 260ms: 1.44 of the way per spring.
    expect(at(120, 1).speed).toBeCloseTo(260 / 180, 6)
    // Drifting down, too slowly to close: springs back, carrying nothing away from open.
    expect(at(100, 0.4)).toEqual({ to: 'open', speed: 0 })
    expect(at(80, -1).speed).toBeCloseTo(260 / 80, 6)
    // An old movement carries nothing.
    expect(at(120, 1, 150).speed).toBe(0)
    // Already in place: nowhere to carry it.
    expect(at(0, -1).speed).toBe(0)
    expect(at(0, 0.4).speed).toBe(0)
  })
})
