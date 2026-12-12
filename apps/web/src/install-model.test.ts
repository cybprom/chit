import { describe, expect, it } from 'vitest'
import { type InstallFacts, installCard, installRow, isAndroid, readKept } from './install-model.ts'

const offered: InstallFacts = { loaded: true, android: true, prompt: true, standalone: false, installed: false, saved: true, dismissed: false }

describe('install guide', () => {
  it('shows the card on Android once an expense is saved and the browser offers its prompt', () => {
    expect(installCard(offered)).toBe(true)
    expect(installRow(offered)).toBe(true)
  })

  it('shows neither card nor row inside the installed app, after an install, or before storage is read', () => {
    for (const f of [{ standalone: true }, { installed: true }, { loaded: false }]) {
      expect(installCard({ ...offered, ...f })).toBe(false)
      expect(installRow({ ...offered, ...f })).toBe(false)
    }
  })

  it('shows nothing without the browser prompt, or off Android', () => {
    for (const f of [{ prompt: false }, { android: false }]) {
      expect(installCard({ ...offered, ...f })).toBe(false)
      expect(installRow({ ...offered, ...f })).toBe(false)
    }
  })

  it('keeps the row but not the card after Not now, and before the first expense', () => {
    for (const f of [{ dismissed: true }, { saved: false }]) {
      expect(installCard({ ...offered, ...f })).toBe(false)
      expect(installRow({ ...offered, ...f })).toBe(true)
    }
  })

  it('reads Android from the user agent, not iPhone or desktop', () => {
    expect(isAndroid('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(true)
    expect(isAndroid('Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1')).toBe(false)
    expect(isAndroid('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe(false)
  })

  it('reads what this phone kept, and nothing from damage', () => {
    expect(readKept('{"saved":true,"dismissed":true}')).toEqual({ saved: true, dismissed: true, installed: false })
    expect(readKept('not json')).toEqual({ saved: false, dismissed: false, installed: false })
    expect(readKept(undefined)).toEqual({ saved: false, dismissed: false, installed: false })
  })
})
