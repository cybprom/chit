// The install guide's state (DESIGN §10.45): the browser's held prompt, whether this is the
// installed app, and what this phone kept. A store for useSyncExternalStore (ADR-0015).
import { useSyncExternalStore } from 'react'
import { type InstallFacts, type Kept, NOTHING_KEPT, platformOf, readKept } from './install-model.ts'
import { saveInstall, storedInstall } from './ledger/device.ts'

type PromptEvent = Event & { prompt(): Promise<void>; readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }> }

let held: PromptEvent | null = null
let kept: Kept = NOTHING_KEPT
let loaded = false
let snapshot: InstallFacts | undefined
const listeners = new Set<() => void>()

// iPhone browsers say so through `navigator.standalone`; others through the media query.
const standalone = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

function publish(): void {
  snapshot = { loaded, platform: platformOf(navigator.userAgent), prompt: held !== null, standalone: standalone(), ...kept }
  for (const listener of [...listeners]) listener()
}

let saving: Promise<void> = Promise.resolve()
function keep(change: Partial<Kept>): void {
  kept = { ...kept, ...change }
  const text = JSON.stringify(kept)
  saving = saving.then(() => saveInstall(text)).catch(() => undefined)
  publish()
}

// Before anything renders: Chrome fires its event once, early.
export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Hold it for the card instead of Chrome's own bar.
    event.preventDefault()
    held = event as PromptEvent
    publish()
  })
  window.addEventListener('appinstalled', () => {
    held = null
    keep({ installed: true })
  })
  matchMedia('(display-mode: standalone)').addEventListener('change', publish)
  storedInstall()
    .then((text) => {
      // Anything kept before the read finished wins over what was stored.
      const stored = readKept(text)
      kept = { saved: stored.saved || kept.saved, dismissed: stored.dismissed || kept.dismissed, installed: stored.installed || kept.installed }
    })
    .catch(() => undefined)
    .finally(() => {
      loaded = true
      publish()
    })
  publish()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const getSnapshot = (): InstallFacts | undefined => snapshot

export const useInstall = (): InstallFacts | undefined => useSyncExternalStore(subscribe, getSnapshot)

export async function install(): Promise<void> {
  const event = held
  if (event === null) return
  // The browser lets its prompt be shown once.
  held = null
  publish()
  await event.prompt()
  const { outcome } = await event.userChoice
  if (outcome === 'accepted') keep({ installed: true })
}

export const notNow = (): void => keep({ dismissed: true })

export function expenseSaved(): void {
  if (!kept.saved) keep({ saved: true })
}
