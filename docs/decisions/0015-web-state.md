# 0015 — The replica is the store; no query cache, no animation library

**Status:** Accepted; the motion half superseded by [0025](0025-motion.md) (2026-12-17)
**Date:** 2026-11-14

## Context

The author's usual stack is TanStack Query for server state, Zustand for client state and
Framer Motion for animation. In this app the data is local, the fold already produces an
immutable view, and the motion specification is four transitions.

## Options

**State.**
(a) TanStack Query wrapping replica reads. It manages fetching, caching, staleness and
retries for remote data. None of those exist here; a local read cannot be stale or fail.
(b) Copy the view into a Zustand store. Two sources of truth to keep in step.
(c) Subscribe to the replica directly with `useSyncExternalStore`.

**Motion.**
(a) An animation library. Springs, layout animation, gestures, orchestration.
(b) CSS transitions driven by the duration and easing tokens.

## Decision

**State: (c).** The replica exposes `subscribe` and `getSnapshot`. The snapshot is the
immutable `View` produced by the fold, replaced on every change. Selector hooks derive
slices and compare by reference. Zustand is allowed only for ephemeral interface state
that is not in the ledger, such as whether the keypad is open, and only if component
state proves awkward.

**Motion: (b).** DESIGN §3 lists everything that animates: a rule's width, a sheet's
y-position, an opacity crossfade, a chip fill. Each is one CSS transition. Reduced motion
is one media query.

Query loses because it solves problems this app does not have and would add loading and
error states to reads that have neither, which invites exactly the spinner and error UI
the design bans. A library for motion loses on size and because its defaults (springs,
layout animation) are things the design forbids.

Related rule, stated here because it is a state decision: **the signal colours are
derived once per screen.** A function takes the `View` and returns the screen's single
obligation, or none. Components receive it as data. No component computes its own
yellow (DESIGN failure mode 1, assertion 01).

## Consequences

- No loading or error state exists for local data, so none can leak into the UI.
- Fewer dependencies in the shell, which helps cold-start size.
- Every render reads a consistent snapshot. There is no moment where half the screen
  shows the old balance.
- The portfolio shows less of the usual stack. The README should name the reason.

## Revisit if

- A genuinely remote, cacheable resource appears beyond exchange rates (which are a
  single fetch with a manual cache).
- A motion requirement appears that CSS cannot express. It would need a DESIGN.md change
  first.
- Profiling shows selector hooks re-rendering too broadly. Add memoised selectors before
  adding a store.
