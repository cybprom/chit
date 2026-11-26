# 0011 — Vite SPA PWA, not Next.js

**Status:** Accepted, amended 2026-11-26
**Date:** 2026-11-14

## Context

The demo must be installable and must work fully offline from a cold start. All data is
local. The server relays records and renders nothing.

The author's strongest framework is the Next.js App Router.

## Options

**A. Next.js App Router.** Familiar. Its strengths are server rendering, server
components and server-side data fetching, none of which apply: there is no server data to
render and the first paint must succeed with no network. Precaching an App Router build
for offline cold start means caching RSC payloads and route segments, which works against
the framework's assumptions.

**B. Next.js static export.** Removes the server. Leaves a router and build designed
around one, plus the same precache awkwardness.

**C. Vite single-page app** with `vite-plugin-pwa` (Workbox). A static shell, a
client-side router, a precache manifest generated from the build output.

## Decision

**C.**

An offline-first app is a static shell plus local data. A tool that builds exactly that,
and emits a precache list from the same build graph, has nothing to work around. A and B
lose because their advantages are unused and their defaults must be undone.

Supporting choices:

- Service worker precaches the shell, every route chunk and both font files. No runtime
  caching of API responses, because there are none.
- Update strategy: a new worker waits and activates on next launch. No reload prompt
  mid-session.
- Routing is client-side with a small router. Deep links to a group work offline.
- The invite link opens the app; the token is read from the URL fragment, which is never
  sent to a server.

## Consequences

- Cold offline start is the default behaviour, not a feature to build.
- No server rendering, so no content before JavaScript runs. Acceptable: the first paint
  is a `--field` background and the shell is small.
- The portfolio shows less Next.js. It shows instead that the framework was chosen for
  the problem. The writeup should say this in one line.
- Skills transfer: the app is still React, TypeScript and Tailwind.

## Revisit if

- A public, indexable surface is needed (marketing pages, shareable read-only views).
  Build that as a separate site rather than moving the app.

## Amendment, 2026-11-26

A new service worker still waits for the next launch, with one exception: "Update Tally",
offered only when the group's server has refused this version (`protocol`, DESIGN §3 Sync
footer state 07). Tapped, the page tells the waiting worker to `skipWaiting` and reloads
when it takes control. Nothing else activates a worker early.
