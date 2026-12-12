import { describe, expect, it } from 'vitest'
import { type InstallFacts, installCard, installFirst, installRow, platformOf, readKept } from './install-model.ts'

const offered: InstallFacts = { loaded: true, platform: 'android', prompt: true, standalone: false, installed: false, saved: true, dismissed: false }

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

  it('shows nothing on Android without the browser prompt, or on any other platform', () => {
    for (const f of [{ prompt: false }, { platform: null }] as const) {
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

  it('on iPhone needs no browser prompt: the guide is the steps (DESIGN §10.45)', () => {
    const iphone = { ...offered, platform: 'iphone', prompt: false } as const
    expect(installCard(iphone)).toBe(true)
    expect(installRow(iphone)).toBe(true)
    expect(installCard({ ...iphone, standalone: true })).toBe(false)
    expect(installCard({ ...iphone, dismissed: true })).toBe(false)
  })

  it('offers installing first on an iPhone browser only, kept answers or not', () => {
    expect(installFirst({ ...offered, platform: 'iphone', loaded: false, saved: false, dismissed: true })).toBe(true)
    expect(installFirst({ ...offered, platform: 'iphone', standalone: true })).toBe(false)
    expect(installFirst(offered)).toBe(false)
    expect(installFirst({ ...offered, platform: null })).toBe(false)
  })

  it('reads the platform from the user agent: iPhone in any browser, Android, nothing else', () => {
    expect(platformOf('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('android')
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1')).toBe('iphone')
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1')).toBe('iphone')
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.4 Safari/605.1.15')).toBe(null)
  })

  it('reads what this phone kept, and nothing from damage', () => {
    expect(readKept('{"saved":true,"dismissed":true}')).toEqual({ saved: true, dismissed: true, installed: false })
    expect(readKept('not json')).toEqual({ saved: false, dismissed: false, installed: false })
    expect(readKept(undefined)).toEqual({ saved: false, dismissed: false, installed: false })
  })
})
