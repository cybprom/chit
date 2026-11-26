/// <reference lib="webworker" />
// Precaches the shell, every route chunk and both fonts, and answers every navigation with
// the shell, so a cold start with no network opens any route (ADR-0011). No runtime caching:
// there are no API responses. No skipWaiting by itself: a new worker activates on the next
// launch, or at once when the person taps "Update Tally".
import { cleanupOutdatedCaches, createHandlerBoundToURL, type PrecacheEntry, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { readonly __WB_MANIFEST: readonly (PrecacheEntry | string)[] }

precacheAndRoute([...self.__WB_MANIFEST])
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

// Only when the person asks, from a server that refused this version (ADR-0011 amendment).
self.addEventListener('message', (event) => {
  if (event.data === 'update') void self.skipWaiting()
})
