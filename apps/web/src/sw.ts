/// <reference lib="webworker" />
// Precaches the shell, every route chunk and both fonts, and answers every navigation with
// the shell, so a cold start with no network opens any route (ADR-0011). No runtime caching:
// there are no API responses. No skipWaiting: a new worker activates on the next launch.
import { cleanupOutdatedCaches, createHandlerBoundToURL, type PrecacheEntry, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { readonly __WB_MANIFEST: readonly (PrecacheEntry | string)[] }

precacheAndRoute([...self.__WB_MANIFEST])
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))
