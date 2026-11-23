# 0020 — Visual redesign: Kitchen Table

**Status:** Accepted, amended twice 2026-11-23
**Date:** 2026-11-23
**Supersedes:** the visual parts of [0012](0012-tailwind-theme.md) and of the previous
DESIGN.md. 0012's mechanism stands.

## Context

The first design was dark-only: a petrol ground (`#0F2A28`), one yellow signal for "my
next move", a clay signal for "contested or losable", zero radius, hairline rules, Archivo
for names and numbers, and Spline Sans Mono for labels, status and every prose sentence,
mostly in tracked capitals (`OWED TO YOU, IN TOTAL`, `MAYA CHANGED THE AMOUNT`). The
balance screen, the shell, the group list, create group, first run and add expense were
built in it.

On review the owner judged that the look read as generated rather than designed. The
traits behind that reading, as recorded here:

- **A borrowed register.** A dark teal ground, one saturated accent, tracked monospace
  capitals and square hairline panels are the stock vocabulary of "technical" interfaces.
  They said *instrument*, which is wrong for money between friends.
- **Machine voice on human text.** The rule that every sentence a person reads is set in
  mono put a terminal's voice on explanations, apologies and questions. The register
  boundary was principled, and its effect was cold.
- **Austerity as the identity.** Zero radius, zero shadow and dark-only were load-bearing
  rules, so nothing else carried character.
- **Dark-only as a claim.** It was justified by reading in the sun at low brightness, which
  a light ground serves at least as well.

None of these is a defect in the rules about *what* gets a signal. Those survived every
screen. The problem was what the screens looked like.

The redesign explored eight directions in `design-reference/tally-design.pen` (Paper
Ledger, Daylight, Kitchen Table, After Dinner, Bands, Plain Words, Timetable, Swatches),
took two further (Daylight+, Kitchen Table+), refined one (Kitchen Table v3), and finished
it as "Tally — Kitchen Table, final", two boards of named frames with
`design-reference/tally-flows.md` and a token board, `13-tokens`.

## Options

**A. Keep the dark design.** No rework: the built screens stand, `scripts/check-design.ts`
and the e2e design checks stand. Costs the thing the app exists to demonstrate: a demo
that looks generated undersells a core that is not.

**B. Re-skin.** Swap the palette and faces through the tokens and keep every layout and
component: hero band, signal rail, command bar, caps labels, square panels. Cheapest real
change, since ADR-0012 routes every colour and size through tokens. It loses because the
layouts *were* the register: a rail down the left edge, a full-width command bar and a
square panel in new colours still read as an instrument. A re-skin changes the paint, not
the voice.

**C. Redesign.** New tokens, faces, radius scale and layouts. Keep the rules: what earns
the signal, what earns the second signal, the reversal rule, date versus order, causal
sync language, offline as a normal state, tabular figures. Costs a rebuild of every built
screen and a rewrite of the design checks.

## Decision

**C, the Kitchen Table design.** "Soft sheets of paper laid on a sage tablecloth: grouped,
rounded and unhurried, with one terracotta mark for the thing you can do."

A loses because the look was the problem. B loses because the layouts carried the look.
C costs more and is the only option that changes what the app says before anyone reads it.

### Kept (DESIGN.md §4–§5)

- **The action rule**, with terracotta in yellow's place: one next money move per screen;
  at most one region of three rows plus its control; the button repeats the row's words;
  above three rows, one summary row; never money owed to me. Narrowed: a *money* move
  (pay, settle up, I've sent, it arrived). Adding, saving and joining are confirm actions
  in ink outline, no longer signal-coloured.
- **The attend rule**, with the dark card in clay's place: contested or can be lost,
  nothing else, never in history.
- **The reversal rule** and its corollary: no confirmation dialogs, undo replaces them.
- **Date versus order; causal sync language; offline is not an error; tabular figures
  everywhere; no red or green; the 12px floor and 44px targets; the contrast floor**
  (4.5:1 at 16px and above, 5.5:1 below).
- **ADR-0012's mechanism**: Tailwind v4 with emptied namespaces, one bound utility per
  type role, restricted colours kept out of `--color-*`, and `scripts/check-design.ts`.

### Replaced

| | Was | Now |
|---|---|---|
| Ground | dark petrol, dark-only | light sage page `#E8ECE3`, white surfaces, light-only |
| Next money move | yellow `#F2C230` on rows (rail) and the command | terracotta `#A94B25` on the control, terracotta wash `#F7E7DD` on the rows |
| Contested or losable | clay `#D4764A` rules, rails, dots and labels | the dark card: an ink `#1D2920` fill with cream text |
| Words | Archivo for names, titles, buttons; mono for prose and labels | Bricolage Grotesque for every word, sentence case |
| Figures | Archivo (proportional face, tabular figures) | Roboto Flex, uniform digits by default |
| Machine text | Spline Sans Mono, tracked caps | gone; status and labels are words |
| Radius | 0 everywhere | a scale from 2 to 999 (pills) |
| Shadow | none | none |
| Depth | rules and rails | fill contrast; a scrim and a 45% dimmed screen behind sheets |
| Layouts | hero band, left rail, full-width command bar, square panels | lists as white sheets of rows, wash rows, a cards-and-pills vocabulary, sheets for every picker |
| People | initials chips in mono | a soft colour per person on their initials circle only |
| Marks | four drawn marks, no icon library | the frames use Lucide glyphs; policy open (DESIGN §10.4) |
| Footer | mono caps status line | one sentence-case line with a dot |

DESIGN.md is rewritten from the token board and the frames. Its section numbers are kept;
its assertions are renumbered (01–23) and its §10 items renumbered with a map from the
old numbers.

## Consequences

- **Every built screen is rebuilt**: the theme and specimen, the balance screen (still the
  reference implementation, once rebuilt), the shell, group list, create group, first run
  and add expense. Their behaviour and tests of behaviour stand; their e2e design checks
  are rewritten against the new assertions.
- **`scripts/check-design.ts` changes** (DESIGN §1, Tailwind): radius allowed only through
  tokens; `opacity` still banned with one sanctioned exception, the dimmed screen behind a
  sheet; `text-{surface}` banned; terracotta, ink-as-fill, cream and the person colours
  exposed only through purpose-named utilities. 0012's other bans stand.
- **Light-only.** The roadmap's list of things not in v1 named "a light theme"; it now
  names a second theme.
- **Contrast is tighter than before.** `--placeholder` fails the floor on every surface,
  and `--ink-secondary` on `--selected` fails below 16px (DESIGN §1). These are reported to
  the owner, not changed here.
- **Two fonts change**, both OFL 1.1, both self-hosted. Roboto Flex must be subset, and its
  uniform digits verified in a browser before anything is built on them (DESIGN §8).
- **The frames add scope** (People and invite sheets, renaming another member, several
  payers, a calendar for WHEN, group history, never-arrived and reopen flows, not-counted
  states with actions). Each is listed against its task, not built because it was drawn.

## Revisit if

- The terracotta wash stops reading as "yours to do" in use: people tap washed owed-to-me
  rows, or miss their move.
- The dark card is needed for a third kind of thing. That means the attend rule is wrong,
  not that the card should stretch.
- Roboto Flex's figures prove not to be uniform in a browser at the sizes used.

## Amendment, 2026-11-23: the owner's answers to the first DESIGN.md

- **Contrast.** `--placeholder` is darkened from `#8A968D` to `#565F58`, the lightest value
  of its hue that clears the floor on every surface it is used on; `--ink-secondary` from
  `#526057` to `#4F5C54`, to clear 5.5:1 on `--selected`. The two are now 1.06:1 apart and
  cannot be told apart by colour; form (field, inactive fill, words that say what is
  missing) separates them. `--terracotta-hover` is unchanged because no text on it is under
  16px. The design file's `$placeholder` variable holds the new value.
- **Button words.** A terracotta button names the same action, person and amount as its
  row; its amount is what the tap leads you to pay (assertion 04).
- **Time.** No clock times anywhere; coarse relative ages are allowed for human facts and
  the footer, never to order anything (assertion 15).
- **Icons.** The icons the frames use are copied in as inline SVG components; no icon
  package; a new icon needs the owner's approval (DESIGN §10.4).
- **Forms are not confirmations.** A sheet that collects input first, such as the reopen
  request with its note, is allowed (assertion 21). The payee's terracotta "Yes, it
  arrived" is confirmed.
- **Initials** beside a full name are decorative (`aria-hidden`) and exempt from the 12px
  floor; standalone initials are not (assertion 20).
- **Scope.** "Pick who Rui is" is not in v1. Inviting uses the OS share sheet with a
  copy-link fallback, not an app-target grid.

## Second amendment, 2026-11-23: a faint placeholder

The first amendment's `--placeholder` (`#565F58`) cleared the full text floor and could no
longer be told apart from `--ink-secondary` (1.06:1). The owner reversed it:
`--placeholder` is `#738177`, the closest value to the board's `#8A968D` that clears 3:1 on
every surface it is used on. Placeholders and inactive-control labels are exempt from the
house text floor, with a floor of 3:1, on one condition, now assertion 24: a placeholder is
never the only label, and inactive wording is never the only place its information
appears. `--ink-secondary` keeps `#4F5C54`. The design file's `$placeholder` and the
exported frames show `#738177`.

## Third amendment, 2026-11-23: opacity in motion

DESIGN.md said both that the summary row's rows "fade in 150ms" and that `behind-sheet` is
"the only opacity in the app", so the fade could not be built. The owner resolved it:
opacity may animate content entering or leaving (the summary row's fade, a new Recent row,
crossfades under reduced motion, the scrim); opacity as a resting state, dimming something
to mean "less", stays banned, and `behind-sheet` stays its one exception. The
alternative, keeping opacity out of motion and fading by colour alone, lost: a fade between
two fills is a colour animation the tokens do not define, and the frames' motion spec asks
for a fade. `opacity-*` utilities and opacity outside `theme.css` stay banned in
`scripts/check-design.ts`; animated opacity lives in `theme.css` utilities, and Playwright
checks that nothing visible rests below opacity 1 outside `behind-sheet`.
