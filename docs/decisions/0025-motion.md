# 0025 — Motion shows cause and effect, built on the platform

**Status:** Accepted, amended 2026-12-17
**Date:** 2026-12-17

Supersedes the motion half of [0015](0015-web-state.md). Its state half stands.

## Context

ADR-0015 chose CSS transitions and no animation library because the motion specification
was four transitions, and because springs and layout animation were "things the design
forbids". DESIGN §3 went further: numbers never roll, a settlement "simply appears", and
everything but sheets, the summary row and a new Recent row cuts.

Those rules kept the app calm, and they also hid what it does. The moments that make Chit
worth using are changes: a balance agreeing across phones, eleven debts becoming four
payments, two versions becoming one. Each is a cut today, so a person sees a different
screen and has to work out what happened.

The owner asked for ten motions (2026-12-17) under one principle: **playful in how it
responds, calm about the money.** ADR-0015 named this as its own reason to reopen.

Facts about the app that shape the answer:

- The balance is a different screen from the form that changes it, so the figure is mounted
  fresh on return. "Never on load" taken literally would mean an expense you add never rolls
  the balance.
- A payment is confirmed on the balance, after an 8 second undo (DESIGN §10.36). The
  settlement line is drawn in History, another screen.
- Choosing a version ends on the expense's own screen, not the decision screen.

## Options

**What a motion may say.**
(a) Keep the ban and polish the cuts. Safe, and the app goes on hiding its best moments.
(b) Animate freely, with a library's defaults. Lively, but balances bounce, taps wait and
every screen performs on opening.
(c) Motion only where something changed, from what it was to what it is.

**How it is built.**
(a) The platform: CSS transitions with `linear()` springs, the Web Animations API, and
same-document View Transitions. No bytes, and compositor-driven for transforms. Without
support for one of them the app cuts, as it does today.
(b) The Motion library. Measured with esbuild at version 15.0.3, minified and gzipped, React
excluded: 3.7 KB for `motion/mini`, 33.1 KB for the full `animate`, 59.7 KB for `motion/react`
with `AnimatePresence`.

**How a screen change is animated.**
(a) Keep both screens mounted and animate between them. Every screen would need to live on
after its route has gone, with its own focus, inertness and subscriptions.
(b) View Transitions: the browser holds a picture of the old element while the new screen
is already real.

## Decision

**Meaning: (c).** A motion belongs to a change. Seven rules, in DESIGN §3 Motion:

1. **It shows a cause.** Opening a screen, reloading and a cold start play nothing.
2. **It plays once, where the change is first seen.** A person's own change plays on the
   screen it happens on, or on the first screen that shows it in that visit: an expense
   just saved rolls the balance it lands on, and a payment just confirmed draws its line
   when History is opened. Somebody else's change plays only on a screen already showing.
   Otherwise the screen opens already changed.
3. **It never delays.** The record is written, the screen is real and every control works
   before the motion starts. A tap during a motion does what it would do after it.
4. **It never shows an amount that was not true.** A digit goes straight from the old value
   to the new one, never counting through those between. Screen readers get the final value
   once, at the start.
5. **No motion on being offline, on sync or on risk.** The footer's states, "Waiting for
   signal", and the storage and refused cards appear at once. Terracotta and the dark card
   still appear at once, everywhere.
6. **It settles.** Springs are critically damped, so nothing overshoots. No confetti,
   bouncing, shaking or looping, except the presence dots.
7. **It has a reduced version:** instant, or a fade of at most 120ms.

Option (a) loses because it answers a risk these rules already remove. Option (b) loses
on rules 3, 4 and 6.

**Building: (a), the platform, with no library.** None of the ten needs one. The closest is
the sheet that takes the flick's speed, which is one closed-form function: a critically
damped spring started at the finger's speed, sampled into a `linear()` easing for the Web
Animations API. `motion/mini` would cost 3.7 KB and still leave that gesture to us;
`motion/react` would cost 59.7 KB to replace things the browser does.

| Motion | Mechanism |
|---|---|
| Digits, plan count, settlement line, arrivals, staggered rows | Web Animations API or CSS, on `transform`, `clip-path` and grid rows |
| Choosing a version; a name growing into a title | View Transitions |
| Keys, initials circles, presence dots | CSS only |
| Sheets | Pointer events while dragging, Web Animations API on release |

**Screen changes: (b), View Transitions**, under three conditions, because by default they
break rule 3. The browser's picture of a captured element does not take taps, and the
default captures the whole page.

- The root is never captured (`view-transition-name: none`). Only the elements that move
  are named, so the rest of the new screen is live from its first frame.
- The overlay takes no pointer events, and a touch anywhere ends the transition at once
  (`skipTransition()`), so that touch reaches the real screen.
- When the browser has drawn its own back-swipe (`hasUAVisualTransition`), ours does not run.

**One module owns motion in script** (`apps/web/src/ui/motion.ts`). It reads durations from the
tokens and answers the reduced-motion question in one place. `scripts/check-design.ts` will
refuse `.animate(` and `startViewTransition` anywhere else.

**What stays from before.** The pressed fill is there on touch-down, at 0ms. The sync footer
does not move, except the catching-up bar and the presence dots. Reduced motion is honoured
everywhere. The opacity rule of ADR-0020's third amendment stands. The settlement line is
drawn in its place and never moves from it (assertion 18).

## Consequences

- ADR-0015's "Motion: (b)" and its line about springs no longer apply. DESIGN §3 Motion is
  rewritten, and §3 States, §10.21 and §10.32 are amended to match.
- The app needs a small memory, for one visit, of the change a person has just made, so the
  next screen knows what to play. It holds no ledger state and is lost on reload, which is
  what rule 1 wants.
- A settlement confirmed on the balance is not seen being drawn until History is opened. The
  balance has its own answer: the total rolls, to 0.00 if the group is square.
- Rule 3 becomes a test. Each motion gets one that slows it down and taps through it, and one
  that runs it with reduced motion. The e2e `tap` helper waits for a control to stop
  moving, so it cannot be the one that proves this.
- The presence dots can move for minutes. WCAG 2.2.2 asks for a way to pause motion that runs
  beside other content for more than five seconds; here the only way is the phone's
  reduced-motion setting. Accepted for now as the one loop, and to be looked at on a real phone.
- The amount caret still blinks. It is a text cursor, not a motion: it changes
  visibility, and nothing moves.
- A person left out of a split loses their colour from that sheet's circle. That is a new
  resting look, recorded in DESIGN §3 Motion.

## Proposed, not decided

Three further motions. None is part of this decision, and none is to be built until the
owner approves it and it moves into DESIGN §3.

1. **What you sent travels.** *Moment:* tapping "I've sent Nkem 22.20". The plan's "Your
   move" card becomes the waiting card on the balance, where the app lands. *Why:* the payee
   gets the settlement line, and the payer, who did the harder part, gets a cut to another
   screen. It would show that the claim was kept, and where it now waits. It reuses the
   mechanism for choosing a version.
2. **Shares re-deal.** *Moment:* taking someone out of a split, or putting them back. The
   other people's shares roll to their new figures, in the changed digits only. *Why:* that
   tap moves money between people, and the figures it moves are on the same sheet, easy to miss. It
   would carry the odd cent visibly to whoever gets it (assertion 22). It reuses the digit roll.
3. **Put it back.** *Moment:* "Remove" on an expense, then "Put it back". A line is drawn
   through the amount, and then drawn back out the way it came. *Why:* the app has no
   confirmation dialogs (assertion 21), so it depends on people believing an action can be
   undone. This would show the undo as the same action in reverse. It needs a resting line
   through a removed amount, which the frames do not have.

## Revisit if

- A motion cannot meet rule 3 in WebKit or Chromium. It is cut, not excused.
- A motion needs gestures or layout animation the platform cannot express. Then the smallest
  library that does it, with its size stated here.
- People ask what the balance was before it rolled. Then the motion is hiding the change
  instead of showing it.

## Amendment, 2026-12-17: accepted, and the three proposals approved

The owner accepted this ADR, naming five of its readings: a person's own change plays on the
first screen that shows it; the settlement line draws when History opens; someone left out of a
split has an empty circle; the amount caret is a text cursor; and the starting timings.

The three proposals are approved and are motions 11, 12 and 13 in DESIGN §3 Motion. The seven
rules bind them as they do the first ten.

Motion 13 needed a resting look for a removed amount. The owner chose a line through it in
`--ink-secondary`, the same on the expense's own screen and in History. Until now both showed
a removed expense in `--ink-secondary` with no line, so History gains the line too. An expense
from before a settlement shares that colour in History and is not struck: it still happened.
Colour alone could not tell the two apart.

## Amendment, 2026-12-17: the words over the total fade in

Motion 1 changed the total's label at once. The figure has no sign, so the words alone say which
way the money goes, and going from owing 18.00 to being owed 18.00 rolls no digit at all. When
the words change, the old go at once and the new fade in over 200ms (owner).

The owner's first idea was opacity, scale 0.5 to 1 and a 4px blur, with the reverse on the way
out. The way out lost: old words fading over a new total say something untrue, which rule 4
forbids for amounts. Scale lost because it moves a whole line of text and competes with the
roll. Blur hides an overlap that is no longer there; it is the first thing to try if the fade
reads as too plain.

The note of a person's own change now holds the words as well as the figure, and
`check-design` lets `ui/motion.ts`, like `theme.css`, name opacity.

Tried on a phone the same day, it could not be seen, least of all on arriving from the add form,
where the whole screen changes in the same frame. It ran on the spring, which is half done in its
first fifth: right for something that travels, wrong for a fade. It is now 400ms, ease-out, out
of a 4px blur (owner). The old words still go at once, and nothing scales.

## Amendment, 2026-12-17: the three conditions on View Transitions, tried

Tried on a bare page before any screen used them, in Chromium 159 and WebKit 27.2.

- **The root is not captured:** holds in both. A control outside what moves is the topmost thing
  at its place from the first frame.
- **A tap reaches the new screen:** holds in both for touch. `::view-transition` needs
  `pointer-events: none`, and a captured element takes no taps even so, which is why a touch ends
  the transition: the click that follows finds the real control. A mouse click on a captured
  element is lost, as the browser has already chosen its target. So **a control is never put
  inside a captured element**; the expense's back link, buttons and footer are outside it.
- **Ours stays out of a back-swipe:** holds in both for `history.back()` and for an event that
  says `hasUAVisualTransition`. Ours starts only from a decision, never from going back, and any
  navigation ends it, so the rule does not rest on the flag. A finger's own swipe could not be
  made by Playwright or by the iOS simulator's test driver, and is to be tried on a phone.

Two things the browser does that the code has to answer. A captured element is drawn outside its
scroller, so what the scroller hid is clipped again. And a script animation on a pseudo-element
outlives it and would take hold of the next transition's, so each is cancelled at the end.

"No blank frame" needed more than holding the decision on screen until the route changes. Every
screen drew nothing in its first frame, waiting for a ledger that was already open. An open one
is now there at once, for every screen.

## Amendment, 2026-12-17: tried on a phone

The owner tried motions 2 and 3 in Safari. The strike was over before the eye found it, behind
the dropping number, so it is now 300ms and ease-out: the spring is mostly done in its first
third. Motion 13 shares its token. The struck count's colour goes into DESIGN §3.

A finger's own swipe right after a choice went back as Safari always does, twice, so the third
condition holds there too. The swipe shows the balance as it was before the choice, for a moment, with its
dark card. That is Safari's own picture of the page, taken on leaving it; the app draws no such
frame, and a page cannot change it. Then the total rolls, by rule 2.
