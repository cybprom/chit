# 0025 — Motion shows cause and effect, built on the platform

**Status:** Accepted, amended 2026-12-17 and 2026-12-18 (three times)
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

## Amendment, 2026-12-17: rows that open, and rows that arrive

Motions 5 and 6 are built. What they settled:

**Going back plays too, so the back-swipe rule now rests on the flag.** An earlier amendment
said no transition of ours starts from going back. Motion 5 reverses on the way back, by the app's
link or the browser's button, so `hasUAVisualTransition` is now what keeps ours out of a swipe the
phone has drawn. The alternative, reversing only on the app's own link, would leave an Android
back button cutting where the link beside it does not. If a phone is found to draw its swipe
without setting the flag, that alternative is the fallback.

**A captured element may sit inside a control, never a control inside a captured element.** On
the way back the name lands in a row, which is a link. The link itself is not captured, so it
takes the click, a mouse's included.

**Only the new words are drawn.** A crossfade was built first. The row and the title are set at
different weights and spacing, so the two figures did not lie over each other, and 1,284.50 read for
a moment as 1,284.500, against rule 4. The old words now go at once and the new start at exactly
the old length. Both directions of the picture are scaled alike, so nothing stretches; a long name
shows the first line of its title from the start, and the rest is uncovered.

**A screen that is being touched holds still.** Motion 6 says an arrival waits for a finger to lift.
Holding back only the new row is not enough: the same record can add a row above Recent and
push the whole list down. So while a finger is down on what scrolls, the balance keeps the whole
view it shows, total and all, and catches up when the finger lifts. A row already opening stops
where it is. Nothing is lost or delayed in the ledger, only on screen. The finger is followed
by touch events, as pointer events end when a scroll begins, with the finger still down.

**New means new to the group, not new to the list.** When an expense is removed, an older one moves
up into Recent. It did not arrive, so it cuts.

**A layout property moves.** The room a row is given is a negative margin running to zero, and the
list's own height, not a transform. What is below has to move by the same amount, and a row's own
height stays readable throughout, so a second arrival can go on from the middle of the first.

## Amendment, 2026-12-18: things under the thumb

Motions 7 to 10 are built. What they settled:

**The released sheet is the app's own spring.** `--ease-spring` is a critically damped spring
whose ω times its duration is 9.25: that fits every stop of the token within 0.001. So a released
sheet is the same curve started at the finger's speed (`ui/spring.ts`, pure and tested), taking
`--duration-sheet-open` like a tap's open (no token names a release; a local choice). The speed is
counted in progress per spring and capped at 9.25, above which the curve passes its end; a property
test holds that it never does, for any speed. A speed away from where the sheet is going is
dropped, not carried: the sheet would first go the wrong way. Today's thresholds are unchanged and
now tested as a pure function.

**Held, it is placed by hand; let go, three things spring together.** While a finger holds it, the
sheet, the scrim (a mix of `--color-scrim` into `--color-page`) and the screen behind (from
`behind-sheet`'s opacity to 1) follow how far open it is. Let go, all three run on the one easing.
A touch on the handle while it springs catches it where it is, with no slop to cross. Only a
release can be caught: a tap's close runs a pick or a commit at its end. A tap's close while it
springs slides from where it is, and the scrim now fades with it.

**Handing back to the stylesheet is done with transitions held off.** WebKit runs a transition
from a hand-set value even when an animation over it ended in the same place, so the sheet jumped
back under the finger and the screen behind dipped after a close.

**A sheet that is leaving still holds the screen behind.** It is a modal dialog until it closes,
so a tap behind it during its last 200 to 260ms finishes the close and does not reach the screen.
This was true of the tap's close before; rule 3 asks otherwise. Not fixed here: closing the dialog
as it starts to leave means drawing it some other way.

**A key's face dips; the key does not.** The fill moved from the button to a face inside it, so the
button keeps its 50 and its width, and its ring its radius. Both follow `:active`, as the pressed
fill did.

**A typed digit rises into its line.** It moves up from one line below while a clip keeps it inside
its own line, so nothing is drawn under the amount.

**The person's colour is a layer.** Left out of an equal split, their circle rests `--field` with
the initial in `--initials-ink`, and the colour drains to the bottom; put back, it fills from
below. Filled is `inset(0)`, not `none`, which does not interpolate.

**The dots.** DESIGN gives the round, 2.4s. Each dot rises and falls on the spring in a quarter of
it, an eighth after the one before; then all three rest. Those two fractions are local choices. A
check in the theme's tests holds that the dots and the caret are the only infinite animations.

**Groups after a move.** Each fades in over `--duration-arrive`, placed on the animations' own
timeline at least 60ms after the last, however close together the joins land and across renders.
A row is a link from its first frame. Nothing plays on opening or reloading the list.

## Amendment, 2026-12-18: two more motions, from trying the sheets

The owner tried motions 7 to 10 on a phone and asked for two more. Both are in DESIGN §3 Motion,
and the seven rules bind them.

**14, a sheet changes.** Switching Equally to By amount, or stepping into "Several people paid",
changed the sheet's height in one frame. Now the height moves on the sheet's own curve,
`--ease-sheet` at 260ms, so it reads as the same sheet. A step also slides, forward from the right
and back the way it came, with the height and on the same curve. The alternatives were
`--duration-expand`, as the summary row, and the spring at the screen's 280ms. They lost because
the sheet's height and its step move as one thing and should share one curve.

**15, Copied.** The chip changed width when its word changed, which moved what was beside it, and
never went back. It keeps the width of the longer word now, and the new word fades in as the words
over the total do (motion 1's second amendment): the old at once, the new out of a 4px blur over
400ms. A copy icon was the alternative. It lost because the frames draw the word, and a new icon
needs the owner's approval.

Beside these, and not motion: the split and several-payers sheets type on the app's keypad, as the
form does, so the phone's keyboard no longer hides Done and the running total (DESIGN §3 Surface,
SHEET FIELD). An empty split field suggests what the "left blank" button would put there (DESIGN
§10.47).

## Amendment, 2026-12-18: the payer's moment, shares and undoing

Motions 11 to 13 are built. With them all fifteen motions in DESIGN §3 are built. What they settled:

**The plan holds still while the claim is written.** The claim is written before anything moves, and
the plan re-renders as soon as the claim is stored. Its Your move card could then be gone before
the browser takes its picture of the old screen. So from the tap until the write is answered, the
plan shows the view it was tapped on. Written, the balance opens inside the transition and the
card of that claim grows out of the plan's card, clipped from the move card's radius to the row's,
the old words fading out before the new fade in, as for a chosen version. The terracotta button is
not captured, so it is simply not on the new screen. Refused, nothing is captured and the plan lets
go of the held view, showing what is true. Under reduced motion the balance's content fades in;
its actions do not.

**A share that rolls is named as it reads at rest.** A rolling figure is a row of columns. A name
built from a button's content spelled it out digit by digit, and read the old digits drawn above
each column. Each person in the split is now named by their words ("Inés R. 3.34"), as the total
is by its own label, and the old digits have empty alternative text (`content: attr(data-was) / ""`),
so no name built from content can include an amount that is no longer true. Who gets the odd cent
follows the member ids, as the core's split does.

**The line through a removed amount is an element, not a text decoration.** It is 1px of
`--ink-secondary`. It can be drawn across from the left by `scale`, and drawn back out to the left, the way it came.
It exists only while the expense is removed or the line is leaving, so that what measures a figure's words
(motion 5) is not measuring the line. A second tap while it moves starts the reverse from where
the line is. Rule 2 applies as written: a removal from another phone, while the expense's own
screen is showing, draws the line too. History shows a removed amount at rest. Nothing is drawn
there, as the remove was made, and played, on the expense's own screen.

## Amendment, 2026-12-19: words that change in place

Tried on a phone, the words that changed at once beside the motions felt abrupt: "3 of 4
sharing" and the line beside it next to shares that roll, most of all. The owner approved motion
16: words that change in place take motion 1's fade out of a 4px blur, and whatever they move
slides to its new place on the sheet's curve. It is a list of places, not a rule for all words.
The alternative, every label in the app fading when its text changes, lost: figures already roll
and a blur over a roll fights it, words that change on every key would trail the finger, and
rule 2 keeps the network's words still.

**What counts as a change is said by the screen.** A fade keys on what was chosen (the When
row's date, the payer and split drafts) or on the words with their figures taken out, so a typed
amount that changes a number in "By amount, 3.00 to go" changes it at once. In the equal split
the count alone fades, the only part of "3 of 4 sharing" that changes.

**Where the parts were is read before the change.** Each part of a box is read in the render that
changes it, while the old screen is still drawn, and slides from there after the commit. A part
still sliding is read where it is seen, so a second tap turns it back from there. A part that changes
height (the running total's card) moves its height rather than its place, clipped, and what follows
it comes with it in layout. A new part fades in where it stands while what it pushed slides; a
part that goes, goes at once and what it held up slides back.

**A toggle that wraps the line resizes the sheet as motion 14.** The toggle runs through the
sheet's change, so a line that wraps differently moves the sheet's height on the same curve.

**Extended to the balance and to every undo (owner, 2026-12-19).** Tried on a phone, the quiet card
fading in and the list sliding under it felt right, and the owner asked for the same around the
app. The balance watches its own content on every commit: a card that comes (from your tap or
another phone, while it shows), goes or changes fades in where it stands, and what is under it
slides from where it was seen. One already sliding and not moved again keeps going, so an
unrelated render does not restart it. The parts of the balance that change on their own (an undo
on a card, a note told once) ask the same box from inside. Arrivals in Recent keep motion 6: the
list's height is opened first, so nothing under it is slid twice. An action and the undo that
takes its place fade, held in one box across both. A person's sheet moves to its new height when
an undo or the write it waited for changes what it holds, but not while the sheet is still
opening: what it loads as it opens is part of opening.

**A sheet's body scrolls; nothing in it shrinks.** On a short window the person sheet's content
was already taller than the sheet, and its buttons were squeezed to just over 44. A box that
holds a button across an undo does not shrink, so the others were squeezed under 44. Nothing in
a sheet's body shrinks now; what does not fit scrolls, as it always should have.
