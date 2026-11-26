// "Update Tally" (state 07, protocol): the one place the waiting worker is told to take
// over at once (ADR-0011 amendment); then the page reloads on the new version.
export async function updateTally(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  await registration?.update().catch(() => undefined)
  const installing = registration?.installing
  if (installing) await new Promise<void>((done) => installing.addEventListener('statechange', () => installing.state !== 'installing' && done()))
  const waiting = registration?.waiting
  if (waiting === null || waiting === undefined) return location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  waiting.postMessage('update')
}
