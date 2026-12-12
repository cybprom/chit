import { describe, expect, it } from 'vitest'
import type { InstallFacts } from './install-model.ts'
import { atRisk, importWords, readCopy, RISK_AFTER, riskBody, riskFrom, riskLine, riskPill, riskTitle, type RiskFacts } from './storage-model.ts'

const DAY = 86_400_000
const at = (over: Partial<RiskFacts> = {}): RiskFacts => ({ held: 3, heldSince: 0, now: 6 * DAY, persisted: false, standalone: false, ...over })

describe('when state 06 shows (ADR-0014)', () => {
  it('shows with records only here, no persistence, and the oldest past its wait', () => {
    expect(atRisk(at())).toBe(true)
  })

  it('never with nothing held, persistence granted, or persistence not read yet', () => {
    expect(atRisk(at({ held: 0 }))).toBe(false)
    expect(atRisk(at({ heldSince: undefined }))).toBe(false)
    expect(atRisk(at({ persisted: true }))).toBe(false)
    expect(atRisk(at({ persisted: undefined }))).toBe(false)
  })

  it('waits a day in a browser tab and three days installed', () => {
    expect(RISK_AFTER).toEqual({ tab: DAY, installed: 3 * DAY })
    expect(atRisk(at({ now: DAY - 1 }))).toBe(false)
    expect(atRisk(at({ now: DAY }))).toBe(true)
    expect(atRisk(at({ now: 3 * DAY - 1, standalone: true }))).toBe(false)
    expect(atRisk(at({ now: 3 * DAY, standalone: true }))).toBe(true)
  })

  it('says when it will show, so an open screen can redraw then', () => {
    expect(riskFrom(at({ heldSince: 5 }))).toBe(5 + DAY)
    expect(riskFrom(at({ heldSince: 5, standalone: true }))).toBe(5 + 3 * DAY)
    expect(riskFrom(at({ persisted: true }))).toBeUndefined()
    expect(riskFrom(at({ held: 0 }))).toBeUndefined()
  })
})

describe('what the card says (10-sync-5, -6)', () => {
  it('counts in words in the title and as a figure in the pill', () => {
    expect(riskTitle(3)).toBe('These three exist only on this phone')
    expect(riskTitle(1)).toBe('This one exists only on this phone')
    expect(riskTitle(12)).toBe('These 12 exist only on this phone')
    expect(riskPill(3)).toEqual([3, ' exist only on this phone'])
    expect(riskPill(1)).toEqual([1, ' exists only on this phone'])
  })

  it('says how long they have been offline, in whole days', () => {
    expect(riskBody(3, 0, 6 * DAY + 5)).toBe('They’ve been offline for 6 days. If this phone is lost or reset before it reconnects, nobody else will have them.')
    expect(riskBody(1, 0, DAY)).toBe('It’s been offline for a day. If this phone is lost or reset before it reconnects, nobody else will have it.')
  })

  const facts = (over: Partial<InstallFacts>): InstallFacts => ({ loaded: true, platform: 'android', prompt: true, standalone: false, installed: false, saved: true, dismissed: true, ...over })

  it('points to installing on Android, to signal on iPhone, and to nothing once installed (§10.45)', () => {
    expect(riskLine(facts({}), 3)).toEqual({ text: 'Adding Tally to your Home Screen helps this phone keep them.', show: true })
    expect(riskLine(facts({ platform: 'iphone', prompt: false }), 1)).toEqual({ text: 'Get signal to send it.', show: false })
    expect(riskLine(facts({ standalone: true }), 3)).toBeNull()
    expect(riskLine(facts({ installed: true }), 3)).toBeNull()
    // Android with no prompt to open, desktop, and before the facts are read.
    expect(riskLine(facts({ prompt: false }), 3)).toBeNull()
    expect(riskLine(facts({ platform: null }), 3)).toBeNull()
    expect(riskLine(facts({ loaded: false }), 3)).toBeNull()
    expect(riskLine(undefined, 3)).toBeNull()
  })
})

describe('a saved copy brought back', () => {
  it('reads what Save a copy writes, and nothing else', () => {
    expect(readCopy(JSON.stringify({ tally: 1, group: 'g', name: 'Flat 4B', saved: '2026-12-12', records: [{ a: 1 }] }))).toEqual({ group: 'g', name: 'Flat 4B', records: [{ a: 1 }] })
    expect(readCopy('not json')).toBeNull()
    expect(readCopy('[]')).toBeNull()
    expect(readCopy(JSON.stringify({ tally: 2, group: 'g', name: 'x', records: [] }))).toBeNull()
    expect(readCopy(JSON.stringify({ tally: 1, group: 'g', name: 'x', records: {} }))).toBeNull()
  })

  it('says what happened, in one sentence', () => {
    expect(importWords({ status: 'added', count: 3 }, 'Ski house')).toBe('Added 3 from your copy. They send like anything else.')
    expect(importWords({ status: 'added', count: 1 }, 'Ski house')).toBe('Added 1 from your copy. It sends like anything else.')
    expect(importWords({ status: 'added', count: 0 }, 'Ski house')).toBe('Nothing new in that copy: this phone has all of it.')
    expect(importWords({ status: 'waiting' }, 'Ski house')).toBe('It adds once this phone is up to date with the group.')
    expect(importWords({ status: 'other-group', name: 'Flat 4B' }, 'Ski house')).toBe('That copy is of Flat 4B, not Ski house.')
    expect(importWords({ status: 'refused', reason: 'missing' }, 'Ski house')).toBe('Nothing added: that copy needs entries this phone doesn’t have.')
    expect(importWords({ status: 'refused', reason: 'mismatch' }, 'Ski house')).toBe('Nothing added: that copy disagrees with what this phone holds.')
    expect(importWords({ status: 'not-a-copy' }, 'Ski house')).toBe('That file isn’t a copy saved from Tally.')
  })
})
