import { nudgeAll } from './device.ts'

// The browser's guesses about the network decide only when to retry, never what is shown:
// the footer comes from the socket (ADR-0013, DESIGN §3). The only file allowed them.
export function watchReconnect(): void {
  addEventListener('online', nudgeAll)
  addEventListener('pageshow', nudgeAll)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') nudgeAll()
  })
}
