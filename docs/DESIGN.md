# DESIGN.md

The single authority for what Tally looks like. If the question is "what does this look
like", the answer is here. If it is "how is this built", it is in ARCHITECTURE.md.

The visual system is finished. This file formalises and enforces it. It does not improve it.

**Precedence, highest first:** tokens (§1–3) → rules and assertions (§4–5) → this file's
other sections → reference screenshots. Where a screenshot disagrees with a token or a
rule, the screenshot is wrong.

## Find it fast

| I need to know... | Go to |
|---|---|
| A colour value, or what a colour is for | §1 Colour |
| A font size, weight or tracking | §2 Type |
| Padding, gaps, borders, rails | §3 Spacing · Surface · Motion · Focus |
| Whether yellow is allowed here | §4 The yellow rule, assertions 01–06 |
| Whether clay is allowed here | §4 The clay rule, assertion 07 |
| Archivo or mono for this text | §6 Register boundary |
| Whether something may animate | §3 Motion |
| What a focus ring looks like | §3 Focus |
| Whether an action needs the other person | §4 The reversal rule, assertions 17–18 |
| Which fallback font and why | §8 Fonts |
| What a given screen is meant to show | §9 Screen index |
| Something this file does not answer | §10 What is not specified |

---

## 1. Colour

Verbatim. Do not edit values here without an ADR.

```css
:root {
  /* petrol ramp — ground to hairline */
  --field:            #0F2A28;  /* app background, every screen  */
  --field-raised:     #17403C;  /* hero band, sheets, keypad gaps */
  --line:             #17403C;  /* 1px and 2px rules on --field   */
  --line-strong:      #2A5652;  /* panel borders, inactive chips  */

  /* ink — every value here clears the text floor */
  --ink:              #E8E3D6;  /* primary text and numerals 13.20:1 */
  --ink-quiet:        #CFC9BB;  /* secondary rows          10.09:1 */
  --ink-meta:         #9AAEA5;  /* ALL mono metadata        6.40:1 */
  --ink-disabled:     #8CA39C;  /* excluded people, 0.00    5.65:1 */

  /* non-text — banned from text, see assertion 11 */
  --nontext:          #7C9089;  /* dots, fills, borders     4.57:1 */

  /* the two signals */
  --action:           #F2C230;  /* my next move             9.04:1 */
  --attend:           #D4764A;  /* contested or losable: rules,
                                   rails and dots only      4.68:1 */
  --attend-text:      #DF8A5C;  /* the same signal as text  5.71:1 */

  /* on-colour */
  --on-action:        #0F2A28;
  --on-ink:           #0F2A28;

  /* focus — never --action, never a rail */
  --focus:            #E8E3D6;  /* on --field and --ink surfaces */
  --focus-on-action:  #0F2A28;  /* on --action surfaces          */
  --focus-width:      2px;
  --focus-offset:     2px;      /* buttons, chips                */
  --focus-offset-in: -2px;      /* rows, keypad keys, fields     */
}
```

Tailwind v4 theme, verbatim:

```css
@theme {
  --color-field:        #0F2A28;
  --color-field-raised: #17403C;
  --color-line:         #17403C;
  --color-line-strong:  #2A5652;
  --color-ink:          #E8E3D6;
  --color-ink-quiet:    #CFC9BB;
  --color-ink-meta:     #9AAEA5;
  --color-ink-disabled: #8CA39C;
  --color-nontext:      #7C9089;
  --color-action:       #F2C230;
  --color-attend:       #D4764A;
  --color-attend-text:  #DF8A5C;
  --color-focus:        #E8E3D6;

  --font-sans: "Archivo", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --font-mono: "Spline Sans Mono", ui-monospace, "SF Mono", Menlo, monospace;

  /* Archivo */
  --text-hero:        76px;
  --text-hero--line-height: 0.9;
  --text-hero--letter-spacing: -0.045em;
  --text-hero--font-weight: 700;
  --text-entry:       64px;
  --text-entry--line-height: 1;
  --text-entry--letter-spacing: -0.045em;
  --text-entry--font-weight: 700;
  --text-field:       44px;     /* a name or title being typed (2026-11-21) */
  --text-field--line-height: 1.1;
  --text-field--letter-spacing: -0.03em;
  --text-field--font-weight: 700;
  --text-count:       62px;
  --text-count--line-height: 0.9;
  --text-count--letter-spacing: -0.045em;
  --text-count--font-weight: 700;
  --text-amount:      34px;
  --text-amount--line-height: 1;
  --text-amount--letter-spacing: -0.03em;
  --text-amount--font-weight: 700;
  --text-amount-sm:   24px;
  --text-amount-sm--line-height: 1.1;
  --text-amount-sm--letter-spacing: -0.02em;
  --text-amount-sm--font-weight: 600;
  --text-title:       22px;
  --text-title--line-height: 1.15;
  --text-title--letter-spacing: -0.01em;
  --text-title--font-weight: 700;
  --text-figure:      20px;
  --text-figure--line-height: 1.1;
  --text-figure--letter-spacing: -0.02em;
  --text-figure--font-weight: 600;
  --text-row:         19px;     /* person rows; 20px when set in caps */
  --text-row--line-height: 1.2;
  --text-row--letter-spacing: 0.01em;
  --text-row--font-weight: 600;
  --text-body:        17px;
  --text-body--line-height: 1.4;
  --text-list:        16px;
  --text-list--line-height: 1.4;
  --text-list--font-weight: 500;
  --text-button:      17px;
  --text-button--letter-spacing: 0.03em;
  --text-button--font-weight: 700;
  --text-button-sm:   15px;
  --text-button-sm--letter-spacing: 0.03em;
  --text-button-sm--font-weight: 700;

  /* Spline Sans Mono */
  --text-sentence:    15px;
  --text-sentence--line-height: 1.65;
  --text-sentence-sm: 14px;
  --text-sentence-sm--line-height: 1.6;
  --text-meta:        13px;
  --text-meta--line-height: 1.6;
  --text-meta--letter-spacing: 0.06em;
  --text-label:       12px;
  --text-label--line-height: 1.5;
  --text-label--letter-spacing: 0.2em;
  --text-status:      12px;
  --text-status--line-height: 1.5;
  --text-status--letter-spacing: 0.1em;

  --spacing-0:   0px;
  --spacing-1:   4px;
  --spacing-2:   8px;
  --spacing-3:  12px;
  --spacing-4:  16px;
  --spacing-5:  20px;
  --spacing-6:  22px;   /* screen gutter */
  --spacing-7:  26px;
  --spacing-8:  32px;
  --spacing-9:  40px;
  --spacing-tap:     44px;
  --spacing-command: 56px;
  --spacing-row:     14px;   /* row padding, vertical */

  /* named sizes; in the spacing namespace because Tailwind sizes w-/h- from it */
  --spacing-status-square: 8px;
  --spacing-audit-bar:     4px;   /* height; --nontext fill */
  --spacing-header-chip:  26px;   /* height; status, not a tap target */

  --radius-none: 0px;

  --duration-flip:  120ms;
  --duration-sheet: 200ms;
  --duration-sync:  320ms;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-exit:     cubic-bezier(0.4, 0, 1, 1);
}
```

> The values above are the specification. How the two blocks are wired into the build —
> including the fact that `--color-nontext` and `--color-attend` must not be allowed to
> generate text utilities — is ADR-0012. Values never change there; only exposure does.

### Colour by job

| Job | Token |
|---|---|
| Every screen background | `--field` |
| Hero band, sheets, the gaps of the keypad grid | `--field-raised` |
| Hairlines and section rules on `--field` | `--line` |
| Panel borders, inactive chips | `--line-strong` |
| Primary text, all primary numerals | `--ink` |
| Secondary rows | `--ink-quiet` |
| All mono metadata | `--ink-meta` |
| Excluded people, a 0.00 that means nothing | `--ink-disabled` |
| Dots, bar fills, borders. Never text | `--nontext` |
| My next move | `--action` |
| Contested or losable, as rule, rail or dot | `--attend` |
| Contested or losable, as a label | `--attend-text` |
| Text on `--action` or `--ink` fills | `--on-action`, `--on-ink` |

There is no red, no green, no error, success or warning colour (assertion 14).

---

## 2. Type

```
TOKEN         SIZE  WGT  LH    TRACKING   FACE     USED FOR
hero          76    700  0.9   -0.045em   Archivo  balance total
entry         64    700  1.0   -0.045em   Archivo  amount being typed
field         44    700  1.1   -0.03em    Archivo  name or title being typed
count         62    700  0.9   -0.045em   Archivo  payment count, 9-up
amount        34    700  1.0   -0.03em    Archivo  person-row numerals
amount-sm     24    600  1.1   -0.02em    Archivo  split rows, ledger
title         22    700  1.15  -0.01em    Archivo  group name, subject
figure        20    600  1.1   -0.02em    Archivo  collapsed lists
row           19    600  1.2   +0.01em    Archivo  person rows (20 caps)
body          17    400  1.4    0         Archivo  plain list items
list          16    500  1.4    0         Archivo  secondary rows
button        17    700  1     +0.03em    Archivo  command bar
button-sm     15    700  1     +0.03em    Archivo  in-panel actions
sentence      15    400  1.65   0         Mono     explanation register
sentence-sm   14    400  1.6    0         Mono     in-panel explanation
meta          13    400  1.6   +0.06em    Mono     secondary actions
label         12    400  1.5   +0.20em    Mono     section labels, caps
status        12    400  1.5   +0.10em    Mono     sync footer, chips

FLOOR         12px. Nothing smaller ships.
CAPS          tracking is not optional: +0.01em at row,
              +0.20em at label. Caps below 12px never.
FIELD         narrows on the width axis only when the text
              would overflow, down to wdth 85; past that
              the field scrolls. (2026-11-21; line height
              1.1 confirmed 2026-11-22)
NUMERALS      font-variant-numeric: tabular-nums on :root,
              inherited everywhere, including buttons.

CONTRAST      >=16px must clear 4.5:1 on --field
              <16px must clear 5.5:1 on --field  (house floor)
              AA minimums for reference: 11px 4.5, 12px 4.5,
              20px/600 4.5 (large starts at 24px, or 18.66px
              only at 700+), 34px 3:1 — we hold 4.5 anyway.
```

---

## 3. Spacing · Surface · Motion · Focus

```
SPACING  0  4  8  12  14  16  20  22  26  32  40
  0     none (--spacing-0)
  22    screen gutter, left and right, no exceptions
  8/12  inside a row (name to meta)
  14/16 row padding, vertical (14 is --spacing-row)
  20/22 between sections
  26    above the command bar
  44    minimum tap target
  56    command-bar button height

SURFACE
  radius        0     everywhere, always
  shadow        none  everywhere, always
  hairline      1px   --line
  section rule  2px   --line
  line on --field-raised  1px  --line-strong
                (--line equals --field-raised there, so
                --line would not show; intended)
  panel border  1px   --line-strong
  signal rail   3px   left edge, full bleed to screen edge
  barrier rule  1px   --ink, full width, centred label
  keypad grid   1px   gaps, --field-raised showing through

SIZES
  chip          min height --spacing-tap (44),
                horizontal padding --spacing-4 (16)
  status square 8px   --spacing-status-square
  audit bar     4px high, --spacing-audit-bar, --nontext fill
  header chip   26px high, --spacing-header-chip,
                horizontal padding --spacing-2 (8),
                type-status. Status, not a tap target,
                so the 44px minimum does not apply

MOTION
  --duration-flip   120ms  --ease-standard
  --duration-sheet  200ms  --ease-standard
  --duration-sync   320ms  linear

  ANIMATES
    sync progress rule width          320 linear
    sheet and keypad entry, y-axis    200 standard
    amount crossfade on change        120 opacity only
    chip toggle fill                  120
    hover and press fill              120  standard

  MUST NOT ANIMATE
    --action or --attend appearing — instant, always
    numbers counting, rolling or ticking up — never
    the settlement barrier — it never moves
    skeletons, shimmer, pulsing dots, spinners
    anything in the sync footer but the progress rule

  @media (prefers-reduced-motion: reduce)
    all durations 0ms; the sync rule stops animating
    and reads "3 OF 7" as text.

FOCUS
  ring          2px solid --focus
  offset        +2px  buttons, chips
                -2px  rows, keypad keys, text fields
  on --action   ring colour flips to --focus-on-action and
                the offset is -2px: the ring sits on the
                yellow. Outside, it would land on --field
                in the same colour. (2026-11-21)
  never         yellow, dashed, removed, or a left rail
  co-exists     a focused railed row shows both
  text fields   no ring. The 1px hairline under the field
                becomes 2px --focus across the field's full
                width, on any focus, pointer or keyboard.
                caret-color --ink. Buttons, chips, rows and
                keys keep the ring. (2026-11-21)
```

Focus versus rail, so nobody has to work out which is which:

| | Focus ring | Signal rail |
|---|---|---|
| Geometry | outline that encloses | bar down the left edge |
| Size | 2px, all four sides | 3px, left only, bleeds to screen edge |
| Colour | `--focus` (or `--focus-on-action`) | `--action` or `--attend` |
| Appears | only while keyboard or switch control drives | while the obligation exists |
| Goes away | on blur | when the obligation is discharged |

---

## 4. The rules

```
THE YELLOW RULE
  A screen has one next action. --action may mark it
  twice and only twice: once in content, as one
  contiguous region of at most three rows, and once on
  the control that performs that same action. The pair
  only holds if the button repeats the row's words —
  PAY NKEM 82.20, never CONTINUE. Above three rows,
  content yellow collapses one level up to a single
  summary row. Two content regions means two next
  actions, which means two screens.

  One further permitted use, and no others: the row or
  field currently receiving keypad input carries the
  rail as a CURSOR while the keypad is open. It is the
  same next action mid-flight. It disappears on blur.
  It is not, and never becomes, the focus colour.

  --action never marks money owed to me. Owed-to-me
  needs the other person, not me.

THE CLAY RULE
  --attend appears where something is contested, or
  where something can be lost. Nowhere else. Not for
  errors, not for warnings, not for anything the app
  can fix by itself — both halves are cases only a
  person can resolve. Never a fill: rules, rails, dots
  and labels only, and --attend-text for the labels.
  Never in history: a resolved conflict is not
  contested, and an app that keeps flagging it is
  holding a grudge on your behalf.

THE REVERSAL RULE
  A person may move a balance against themselves
  instantly and alone. A person may never move one in
  their own favour, or undo something two people
  agreed, without the other side answering. The
  direction of the change is the permission — so no
  confirmation dialogs. A pending request leaves the
  settlement barrier standing until it is answered.

THE REGISTER BOUNDARY
  Archivo: names, numerals, titles, buttons.
  Spline Sans Mono: machine text (labels, status,
  counts, sync lines) and full prose sentences.
  The test: if a human wrote it to be read as a
  sentence, it is mono. If it is a name or a number,
  it is Archivo. Prose set in Archivo means somebody
  has invented a third register.

DATE VS ORDER
  The expense DATE is a human assertion: the user says
  when it happened, it is editable, it is wall-clock,
  and it is written as words ("Sat 7 March", "Last
  night"). Sync ORDER is computed causality: never
  editable, never shown as a timestamp, always phrased
  causally ("while you were offline"). They are
  different concepts and must never share a line. A
  date is never used to resolve a conflict — two
  people's clocks disagree, and the later date is not
  the truer edit.
```

---

## 5. Assertions

Each is checkable. Cite the number in code review and in commit messages.

```
01  A screen has at most one next action.
02  --action appears at most twice per screen: one
    contiguous content region, and the control that
    performs that same action.
03  That region is at most three rows. At four or
    more, rows revert to --ink and --action moves up
    one level to a single summary row.
04  An --action control repeats the words of its
    content region. Never OK, CONTINUE, DONE.
05  --action never marks money owed to me.
06  --action has exactly one further use: the row or
    field taking keypad input, while the keypad is
    open. Never keyboard focus.
07  --attend appears only where something is contested
    or can be lost. Never as a fill. Never in history.
08  Direction of money is carried by a word (PAY,
    PAYS, OWES, IS OWED, FROM) or an arrow. Colour may
    reinforce it and may never be the only carrier.
    Labels carry sign; numerals never print + or -.
09  Every numeral is tabular-nums, including inside
    buttons and mono text.
10  Register boundary as stated: prose is mono, names
    and numbers are Archivo.
11  Text floor: >=16px clears 4.5:1 on --field, <16px
    clears 5.5:1. --nontext (#7C9089, 4.57:1) is
    banned from text because it fails the small-text
    floor — not because it fails AA. It passes AA;
    AA's floor is calibrated for indoor screens and
    this app is read in sun at 30% brightness.
12  Keyboard focus is a 2px --focus outline enclosing
    the control. Never yellow, never a left rail,
    never removed, always visible on every
    interactive type: buttons, chips, rows, keypad
    keys. A text field shows focus as its hairline
    turned 2px --focus, never an outline
    (2026-11-21).
13  radius: 0 and box-shadow: none, globally.
14  No red, no green, no --error, --success or
    --warning. Offline is not an error state.
15  Sync language is causal, never wall-clock.
16  Expense date and sync order are separate concepts
    and never share a line. Date never resolves a
    conflict.
17  A balance may be moved against oneself alone; in
    one's own favour, or undoing a two-party
    agreement, only by request the other side answers.
18  The settlement barrier never moves without both
    parties. Late arrivals land after it.
19  Joining a group needs signal exactly once.
    Nothing else in the app requires it, and no
    network warning may appear outside the sync
    footer and the storage state.
20  Type floor 12px. Tap targets at least 44px.
```

How each is checked:

| # | Check |
|---|---|
| 01–06 | Per-screen review against the yellow rule. Automated: a screen rendered with no obligation contains zero `--action` pixels. |
| 07 | Review. Automated: history views contain zero `--attend` pixels. |
| 08 | Review: remove colour (greyscale screenshot) and confirm direction still reads. |
| 09 | Automated: computed `font-variant-numeric` on every element containing a digit. |
| 10 | `scripts/check-design` bans raw size utilities; type utilities bind the face (ADR-0012). |
| 11 | `text-nontext` and `text-attend` do not exist as utilities (ADR-0012). |
| 12 | Playwright: tab through every interactive type; outline present, never `--action`. Fields: no outline, a 2px `--focus` line beneath. |
| 13 | `scripts/check-design` bans `rounded-*` and `shadow-*`; theme namespaces are emptied. |
| 14 | `scripts/check-design` bans hex literals and off-token colour names in app code. |
| 15–16 | Copy review. Core types make it hard: the fold never sees a wall-clock (ARCHITECTURE §Invariants). |
| 17–18 | Enforced in the core, not the UI (ADR-0004). Property-tested. |
| 19 | Playwright offline suite: every flow but join completes with the network off. |
| 20 | Automated: computed font-size ≥ 12px; interactive bounding boxes ≥ 44px. |

---

## 6. The register boundary, with examples

The test, restated: **a name or a number is Archivo. A sentence a human reads, or text the
machine emits, is mono.**

| Text | Face | Why |
|---|---|---|
| `THEO B.`, `Inés R.`, `You` | Archivo | a name |
| `128.40`, `18.00`, `0.00` as a row or hero value | Archivo | a number that is the value |
| `LISBON, MARCH`, `BOAT TO CACILHAS`, `TALLY` | Archivo | a title |
| `PAY THEO 18.00`, `ADD`, `BACK TO GROUP` | Archivo | a button |
| `MAYA CHANGED THE AMOUNT`, `MERGED WITHOUT A CLASH` | Archivo | a panel title |
| `PAY → NKEM A.` | Archivo | a name with a direction word |
| `Dinner at Ramiro`, `Tram tickets ×4` | Archivo | an expense is named, like a person |
| `A transfer between banks is still moving.` (screen 13) | Archivo `body` | see ruling 3 below |
| `OWED TO YOU, IN TOTAL`, `RECENT`, `YOUR MOVE` | Mono `label` | section label |
| `OWES YOU · 12 ENTRIES`, `9 PEOPLE` | Mono `meta` | machine count |
| `■ 3 HELD OFFLINE`, `CATCHING UP · 3 OF 7` | Mono `status` | sync line |
| `MO` `IR` `TB` `YO` `+6` chips in the header | Mono `status` | machine abbreviation |
| `CLOSE`, `JOIN WITH A LINK →`, `ASK THEM BOTH FIRST →` | Mono `meta` | secondary action |
| `YOU OWE 50.00` inside a secondary button | Mono `meta` | consequence label, not the command |
| `Maya and Theo both changed this expense while...` | Mono `sentence` | prose |
| `She noted: return tickets, not one way.` | Mono `sentence-sm` | prose in a panel |
| `14.17 each, three of you` | Mono | a sentence that contains a number |
| `11 the direct way` (struck through) | Mono | a sentence that contains a number |

Rulings for the arguments that will come up:

1. **A number inside a sentence stays mono.** `Your share would be 50.00.` is one sentence.
   Do not switch face mid-line.
2. **A number that is the value of a row is Archivo**, even in a dense list. The row's
   label may be mono; its value is not.
3. **Screen 13's three explanations are set in Archivo `body`.** The screenshot is
   deliberate ("at full size, in the middle of the screen"), and the type scale's `body`
   token exists for "plain list items". Treat them as list items, not prose. This is the
   only place prose-like text is Archivo; do not generalise from it.
4. **Direction words inside a row meta line are mono** (`YOU OWE — YOUR MOVE`). Direction
   words inside a title are Archivo (`PAY → NKEM A.`).
5. **Chips containing a name are Archivo** (`You` `Maya` `Inés` in the split picker).
   Chips containing initials are mono `status`.
6. **If it is not in this table and the test does not settle it, stop and ask.** Do not
   pick and move on.

One known disagreement between screenshots and the rule: on screens 03 and 07 the amounts
in the Recent list and the merge receipt (`36.20`, `11.00`, `150.00`) are drawn in mono.
By ruling 2 they are row values, so the token system says Archivo `list`. **Decided
2026-11-16: build them in Archivo.**

---

## 7. The five failure modes

What each looks like when it happens.

```
1  YELLOW BECOMES "PRIMARY BUTTON".
   The moment a Button component takes
   variant="primary" and paints it --action, every
   screen has a yellow CTA and the signal is dead.
   Yellow is a state of the screen, not a style of
   the button. Testable: a screen with no obligation
   renders zero --action pixels.

2  TABULAR FIGURES LOST IN FALLBACK.
   One component missing the stack, or a fallback
   without uniform digits, and every column jitters
   as balances update. Test with the webfont blocked.

3  A RED TOAST FOR NETWORK FAILURE.
   Some HTTP layer ships its own error UI and offline
   becomes an error again — the one thing this design
   exists to prevent. Sync failures are not
   user-facing events; they change the footer's words
   and nothing else.

4  --nontext ALIASED AS "TEXT-MUTED".
   #7C9089 is a beautiful text colour that dies in
   sun. Someone will name it text-muted. Delete it
   from the text scale in code, not in a comment.

5  A UI KIT'S DEFAULTS.
   rounded-lg, shadow-sm, a 4px accent focus ring, an
   accent-coloured switch. Any one re-registers the
   app as generic software. Zero radius, zero shadow
   and an --ink focus ring are load-bearing, not
   taste.
```

What you will actually see in a diff or on a screen:

| # | In a diff | On screen |
|---|---|---|
| 1 | `variant="primary"`, `<Button primary>`, `bg-action` inside a shared button | "Everyone's square" still has a yellow button; BACK TO GROUP is yellow |
| 2 | `font-family` set locally; `system-ui` in a stack; a `text-[..]` class | Decimal points move sideways when a balance changes |
| 3 | `toast(`, `onError: show...`, an error boundary with a colour | A banner or popover mentioning network, failed, retry, error |
| 4 | `text-nontext`, `text-muted`, `#7C9089` on text, an alias like `--ink-subtle` | Grey-green text that disappears outdoors |
| 5 | `rounded-*`, `shadow-*`, `ring-*`, a component-library import | Soft corners, a glow, a blue or yellow focus ring |

---

## 8. Fonts

```
ARCHIVO           Omnibus-Type
  Licence         SIL Open Font License 1.1
  Variable        yes — wght 100..900, wdth 62..125
  Why             signage grotesque: flat-sided
                  numerals, huge apertures, and a
                  width axis that narrows a five-digit
                  total without changing weight or
                  colour.

SPLINE SANS MONO  Spline / Sorkin Type
  Licence         SIL Open Font License 1.1
  Variable        yes — wght 300..700
  Why             uniform by construction; reads as
                  instrumentation, not as voice.

Self-host both. A font CDN in an offline-first PWA is
a contradiction; ship woff2 with the app shell.

font-family: "Archivo", "Helvetica Neue",
  Helvetica, Arial, sans-serif;

font-family: "Spline Sans Mono", ui-monospace,
  "SF Mono", Menlo, Consolas, monospace;

Both fallbacks are chosen for digit behaviour:
Helvetica and Arial have uniform-width lining
figures, and every mono fallback is uniform by
definition. A stack ending in system-ui would not be
— that is how you get jitter on the one device you
did not test.
```

Consequences a developer must honour:

- Never append `system-ui`, `-apple-system` or `Roboto` to either stack.
- Both woff2 files are in the service worker precache. A cold offline start renders in
  the real faces, not the fallbacks.
- OFL 1.1 requires the licence text to ship with the fonts. Keep `OFL.txt` beside each
  woff2 in the repo.
- **Decided 2026-11-21.** Arial, and Liberation Sans (which Linux substitutes for
  Helvetica and Arial), kern `1` against `1`, so `11.00` sets narrower than `18.00` even
  with `tabular-nums`. When either woff2 fails to load, the app turns kerning off
  (`font-kerning: none` on the root). The real faces keep their kerning; Archivo's
  tabular figures do not kern.
- The mono stack in the `@theme` block omits `Consolas`; the stack printed here includes
  it. Use the longer one (it is a strict superset and the reasoning covers it).

---

## 9. Screen index

Reference images live in `docs/design-reference/`. They show intent. They contain fake data,
one-off layout choices, and some things later corrected. Nobody pixel-matches them.

| # | Screen | File | Read it for | Do not copy |
|---|---|---|---|---|
| 01 | Add expense, equal split | `01-02-add-expense.png` | keypad up, pre-answered defaults, per-head line | the mock OS status bar |
| 02 | Add expense, exact amounts | `01-02-add-expense.png` | rail as cursor, button holding the incomplete state | — |
| 03 | **Balance** (reference implementation) | `03-04-balance-group-list.png` | hero band, rail row, command bar, footer | mono amounts in Recent (§6) |
| 04 | Group list | `03-04-balance-group-list.png` | yellow and clay at group level, three-row cap | — |
| 05 | Expense detail | `05-expense-detail.png` | causal history, no clay after resolution | — |
| 06 | Two versions of one expense | `06-07-conflict-caught-up.png` | equal weight panels, buttons that name outcomes | — |
| 07 | Caught up, nothing to resolve | `06-07-conflict-caught-up.png` | same geometry as 06 with no signal colour | mono amounts in receipt (§6) |
| 08 | Settlement plan, action view | `08-09-settlement-plan.png` | count block, your move, the other payments | — |
| 09 | Settlement plan, three people | `08-09-settlement-plan.png` | same slot when nothing simplifies | — |
| 10 | Settlement plan, audit view | `10-11-audit-claim.png` | net positions with routing, bars | bar lengths (data is fake) |
| 11 | A claim, both sides | `10-11-audit-claim.png` | same fact, sand for payer, yellow for payee | — |
| 12 | Confirmed, and a late arrival | `12-13-barrier-missing-money.png` | the barrier rule, late expense above it | `REOPEN THE SETTLEMENT` (superseded by 14) |
| 13 | The money isn't there | `12-13-barrier-missing-money.png` | neutral framing, clay label, no accusation | — |
| 14 | The reversal rule | `14-reversal-rule.png` | `ASK NKEM TO REOPEN`, pending line under barrier | — |
| 15 | The sync sheet | `15-sync-sheet.png` | five quiet states and one that is not | — |
| 16 | Storage under pressure | `16-storage-pressure.png` | state 06 replacing the footer, non-blocking | — |
| 17 | Nine people | `17-18-nine-people-threshold.png` | size follows actionability | the totals (they do not add up) |
| 18 | Yellow's threshold | `17-18-nine-people-threshold.png` | left panel only | **the right panel is the counter-example** |
| 19 | Create a group | `19-20-create-join.png` | offline creation, names before phones | — |
| 20 | Join a group | `19-20-create-join.png` | waiting without spinner, retry or error | the preview figures (see §10.14) |
| 21 | Empty states | `21-empty-states.png` | which emptiness is yellow and which is not | — |
| 22 | First run | `22-first-run.png` | one question | — |
| — | Focus specimen | `focus-specimen.png` | ring per control type | — |

Known screenshot-versus-system disagreements. In every case the system wins:

- Rendered colours in the PNGs do not match the hex tokens exactly. Use the tokens.
- Every phone frame shows a status bar (`21:47 · NO SIGNAL · 22%`). That is the mock
  standing in for the OS. The app does not draw it.
- Screen 12 says `REOPEN THE SETTLEMENT`; screen 14 corrects it to `ASK NKEM TO REOPEN`.
- Screen 15 says `SEND THEM NOW`; screen 16 says `TRY SENDING NOW`. **Decided 2026-11-16:
  `SEND THEM NOW`.** The sync sheet is the system; "try" implies failure.
- Screen 17's figures are internally inconsistent. It is illustrating layout.

---

## 10. What is not specified

The design does not answer these. Each needs a decision during the build. **A decision
made here is a local choice, not a rule.** Record it in the task's commit and, if it will
recur, raise it with the owner so it can be added to this file deliberately. Do not
promote a pattern to a rule by repeating it.

For each: what is missing, and the principle that should guide the choice.

### Structure

1. **Component boundaries and props.** Not a design question (ARCHITECTURE.md), with one
   design constraint: no component may own `--action` or `--attend`. Signal colour is
   passed down from the one place per screen that knows the obligation. Principle:
   failure mode 1.
2. **A full expense list.** Only "Recent" (three rows) is drawn. A group with 31 expenses
   needs a ledger view. Principle: reuse 05's and 10's row grammar (`list`/`amount-sm`,
   hairlines, no signal colour). The barrier rule from 12 is the only divider.
3. **Group settings**: rename, change who is in it, leave. Not drawn. Principle: prefer
   editing in place on existing screens over a settings screen.
4. **Where an invite is issued and shared.** 19 shows `NOT INVITED YET` rows but no
   action. Principle: tapping that row is the action; hand off to the OS share sheet.
5. **Destinations of drawn links**: `ASK THEM BOTH FIRST →`, `COPY NKEM'S PAYMENT
   DETAILS →`, `SHOW ME WHAT I SENT AND WHERE →`, `USE A DIFFERENT NAME →`, `Add a backup`
   (22). None is drawn. Principle: if the target is out of v1 scope, omit the link rather
   than stub it. **Decided 2026-11-16:** omit payment details, "ask them both first" and
   "show me what I sent". Keep `USE A DIFFERENT NAME →` on the join screen: it edits the
   name in place (ADR-0007). Drop the sentence "Add a backup any time you like" from
   first run, because v1 has no identity backup (ADR-0014).
6. **Pickers.** Currency, WHEN, PAID BY, split mode all show a `▾` and no open state. The
   motion spec mentions sheets and `--field-raised` is assigned to them. Principle: one
   sheet pattern, entering on the y-axis at `--duration-sheet`, rows in the 05 grammar.
   Never a native `<select>` popup styled by the OS.

   **Decided 2026-11-22.** WHEN stores a calendar date, so the sheet offers `Today` (the
   default), `Yesterday`, then each earlier day as a word row (`Thu 19 November`), going
   back one year, in the sheet's scrolling list. `Last night` is not offered: it would
   write the same date as `Yesterday`. No month grid and no native date picker.
7. **Percentage split.** Described as "the same screen with a % on each row". Principle:
   literally that; change nothing else from 02.

### States

8. **Loading.** Skeletons, shimmer and spinners are banned. The data is local, so there
   is nothing to wait for once storage is open. Principle: before storage opens, render
   `--field` and nothing else. Never a placeholder shaped like content.
9. **Pressed, hover, disabled.** Only focus is specified. 20 shows one disabled-looking
   button. Principle: state changes are fill or border swaps between existing tokens at
   `--duration-flip`. No scale, ripple, opacity dimming or new colours.

   **Decided 2026-11-21.** Outlined buttons and tappable rows fill `--field-raised` on
   hover (only where the device can hover) and on press, at `--duration-flip`,
   `--ease-standard`. The yellow command on press is `--ink` with `--on-ink` text. An
   inactive button has a `--line-strong` border and `--ink-disabled` text, is
   `aria-disabled`, and its words say what is missing (`TYPE A NAME`, `NAME THE GROUP`),
   as on screens 02 and 20. It never looks like an enabled outlined button.

   **Decided 2026-11-22.** An enabled outlined button has a 1px `--ink` border and `--ink`
   text; an inactive one keeps the `--line-strong` border with `--ink-disabled` text. They
   differ in both border and text. Chips are not buttons in this sense: an inactive chip
   keeps `--line-strong` (§1).
10. **Real failures.** Assertion 14 removes error styling but things still fail: an
    expired invite, a full disk, a malformed link. Principle: say it as one mono sentence
    in the place the result would have appeared. Use clay only if something can be lost.
11. **Footer precedence.** Several sync states can be true at once (held offline *and*
    Inés adding something). Order is not given. Proposed until ruled: 06, 03, 02, 05, 04,
    01. Which screens show the footer at all is also not given; the screenshots suggest
    every screen with a command bar.
12. **Conflicts beyond the drawn case.** 06 shows edit-versus-remove on an amount. Three
    versions, a split-versus-split clash, or a clash on the description are not drawn.
    Principle: same geometry, one panel per version, equal size, equal wording, buttons
    that name their outcome.
13. **Foreign-currency expenses.** How the original amount and the frozen rate appear on
    05 and in lists is not drawn. Principle: the group-currency figure is the Archivo
    value; the original amount and rate are a mono `meta` line beneath it.
14. **Join preview data.** 20 shows expense count and balance with no signal, before the
    phone has ever reached the group. That data can only come from the invite link itself
    (ADR-0007 puts a hint in the link). It may be stale. Principle: label it as of the
    invite, or omit it; never present it as current. "Your name in it" shows the name the
    joiner chose at first run, not the label the inviter typed; the two need not match.

### Layout

15. **Above phone width.** Not drawn. Principle: one centred column at phone width on a
    full-bleed `--field`. No second pane, no desktop layout. Rails bleed to the column
    edge, not the window edge.
16. **Copy that differs between screenshots.** The storage action is settled (§9).
    Principle for any other: ask. Words are design here.
17. **Long content.** Long names, long group titles, six-digit totals, more than four
    header chips (`+6` appears, the threshold does not). Principle: narrow Archivo on its
    width axis before reducing size; truncate names with an ellipsis before wrapping a
    numeral; never drop below the token size.
18. **Scrolling.** Whether the command bar and footer stay fixed while content scrolls.
    Principle: the next action is always on screen, so the command bar is fixed.
19. **Small viewports, landscape, OS text scaling.** Principle: portrait-first; content
    scrolls; nothing overlaps; the 12px floor and 44px targets hold.
20. **Number formatting.** Grouping separators, decimal mark by locale, currencies with
    no minor unit, where the currency glyph sits and how large it is beside `hero`.
    Principle: follow the screenshots' form (`€ 128.40`, glyph smaller and quieter);
    assertion 08 already forbids signs.

### System

21. **Token gaps.** Listed so they are closed on purpose (when the theme is built):
    - `--on-action`, `--on-ink`, `--focus-on-action` exist in `:root` but not in `@theme`.
    - `--line` and `--field-raised` are the same value, so a hairline on a raised surface
      is invisible. Appears intentional (nothing is ruled inside the hero band). Confirm.
    - Row padding of 14px is named but is not on the spacing scale.
    - `row` is 20px in caps; there is no token for the caps variant.
    - `--duration-*` is not a Tailwind theme namespace (ADR-0012).
    - Chip dimensions, bar height in the audit view, and the 8px status square are
      visible in screenshots but have no tokens.

    **Decided 2026-11-21.** These items are closed:
    - `--on-action`, `--on-ink` are exposed as `text-on-action`, `text-on-ink` only;
      `--focus-on-action` is used by the focus utilities (ADR-0012 amendment).
    - `--line` equal to `--field-raised` is intended. A line on `--field-raised` uses
      `--line-strong` (§3 SURFACE).
    - Row padding: `--spacing-row: 14px` (§1, §3). `--spacing-0: 0px` is added too,
      since emptying the spacing namespace removes zero (ADR-0012 amendment).
    - `row` in caps is `type-row-caps`, 20px (ADR-0012).
    - Durations are plain custom properties, used as `duration-(--duration-*)`.
    - Chip: min height `--spacing-tap`, horizontal padding `--spacing-4`. Status square:
      `--spacing-status-square`, 8px. Audit bar: `--spacing-audit-bar`, 4px high,
      `--nontext` fill (§1, §3 SIZES).

    **Decided 2026-11-21.** Header chips (the initials beside a group title) are status,
    not tap targets, so assertion 20's 44px minimum does not apply to them: 26px tall
    (`--spacing-header-chip`), horizontal padding `--spacing-2`, `type-status`. Chips a
    person taps, such as the split picker on 01, keep the 44px minimum. Overflow: every
    other member if there are three or fewer; otherwise the first three in member order
    and `+N`; `YO` always last.
22. **Text-field focus.** Browsers show focus rings on text inputs for pointer users too.
    Whether the first-run name field shows the ring on tap is not stated. Principle:
    assertion 12 says never removed; leave browser behaviour alone.
    **Superseded 2026-11-21** by §3 FOCUS, text fields: the hairline turns 2px `--focus`.
23. **Marks.** The design uses exactly five marks: arrow (`→ ←`), caret (`▾`), plus
    (`+`), status square (`■`) and the interpunct (`·`). **Decided 2026-11-16:** the
    arrow, caret, plus and square are drawn as inline SVG, not typed as characters.
    Reason: `▾` and `■` are not reliably present in Archivo or Spline Sans Mono, so a
    typed character falls back to whatever the device has and changes shape between
    phones. Drawn marks are square-ended, 0 radius, stroke matched to the text weight
    beside them, sized in `em`, coloured by `currentColor`. The interpunct stays a
    character. This changes how the marks are made, not how they look. **No icon library
    and no new icons**: nothing for navigation, settings, people or money. If a new mark
    seems necessary, a word is probably better.
24. **App icon, splash screen, manifest colours.** Principle: `--field` background,
    wordmark in Archivo 700 caps as on 22. No illustration.
25. **Relative time in the footer.** State 04 reads `2 MIN AGO` while assertion 15 bans
    wall-clock sync language. Treat this as the one sanctioned exception: an age, never a
    clock time, only in state 04. Do not extend it.
26. **Forced colours, high contrast, light OS theme.** Dark-only is decided. Principle:
    `color-scheme: dark`; do not respond to `prefers-color-scheme`; do not fight
    `forced-colors`.
27. **Screen transitions.** Only sheets and the keypad are listed as animating.
    Principle: everything else cuts.
28. **Haptics and sound.** None.
29. **An expense that counts for nothing.** The core marks a live expense it shows but
    does not count in any balance, with a reason: `foreign-currency` (until currencies are
    built, or when written by a newer device) or `unknown-member` (it names someone whose
    `member.add` has not arrived; it starts counting when it does). How such an expense
    looks in lists and on 05 is not drawn. Not decided. Principle, until ruled: §10.10,
    one mono sentence where its effect on the balance would have appeared, saying it is
    not counted and why; no signal colour unless someone can act on it.

### Shell, group list, create group, first run

**Decided 2026-11-21.** Screens 04, 19, 21 and 22 needed these. Later screens copy them.

30. **Text field.** A field where a person types a name or a title is Archivo `field`
    (§2; `entry` stays for amounts), in `--ink`, on `--field`, with a 1px `--line`
    hairline beneath. Text narrows on the width axis only when it would overflow, down to
    wdth 85, then scrolls. Focus is the hairline at 2px `--focus` (§3); caret `--ink`. An
    empty field shows a placeholder in `--ink-disabled` at the field's size (`Your name`,
    `Name the group`). A field is focused when its screen opens. A field inside a row
    (Add someone, an added name on 19) is that row's own type, with the same focus line
    and placeholder colour.

    **Decided 2026-11-22.** An expense description (`What was it for?` on 01) shares its
    row with WHEN, so it is a field inside a row: Archivo `body`, with the same focus line
    and placeholder colour. It is not the field size, and it is not focused on open,
    because the amount is.
31. **Header.**
    - The wordmark (04, 21, 22) is the header title `TALLY` with no label.
    - A person's own name on the right of a header, and on the right of the You row on 19,
      is Archivo `list` in `--ink-quiet`. It is a name (§6), so not mono, and
      `--ink-meta` is for mono metadata only.
    - A header action such as `CLOSE` (19) is mono `meta` on the right, at least 44px tall.
    - A group header always carries the chips (§10.21), including on screen 21, which draws
      `9 PEOPLE` instead.
32. **Which groups need me (04).** Yellow at group level answers "does this group need me":
    - I owe someone in the group: the row is yellow. Meta `YOU OWE NKEM · 9 PEOPLE`, or
      `YOU OWE 2 PEOPLE · 9 PEOPLE` when I owe more than one person. The figure is what I
      owe in total there.
    - The group holds a contested expense: the clay rail, name and meta in
      `--attend-text`, the figure in `--ink`. Meta `ONE EXPENSE NEEDS A DECISION`, or
      `N EXPENSES NEED A DECISION`.
    - Both at once: clay only. One signal per row.
    - A group with nothing added yet is not yellow on the list (it is on its own screen,
      21). It sits under `TICKING ALONG`.
33. **The `NEEDS YOU · N` label** counts every row under it, yellow and clay. It is
    `--action` only while a yellow row or the summary row sits under it; otherwise
    `--ink-meta`. It does not count toward the three-row cap.
34. **The cap at group level.** At four or more groups where I owe, those rows revert to
    `--ink` and one summary row above them carries the signal: `4 GROUPS NEED YOU`, no
    figure, not tappable. The rows below it stay tappable.
35. **Settled groups** drop to one line: the group name in Archivo `list`, `--ink-quiet`,
    and `SETTLED` in mono `meta` on the right, as on screens 08 and 09. Never `CLOSED`.
36. **A command that needs input first** is inactive (§10.9) and says what is missing:
    `TYPE A NAME` on 22, `NAME THE GROUP` on 19. On the first character it becomes the
    command (`START`, `CREATE SKI HOUSE, JAN`) in `--action`, instantly.
37. **Tappable rows.** A group row is one link covering the whole row, with the row focus
    ring (§3, offset -2px). No pressed state beyond §10.9.
38. **Prose on a screen** is mono `sentence` in `--ink`. A closing note above the command
    bar (22) is `sentence-sm` in `--ink-meta`.
39. **Footer outside a group.** On the group list the footer speaks for every group:
    anything held anywhere is state 02, up to date only when every group is live, and the
    age is that of the group that moved most recently. Create group always shows state 01:
    the group does not exist until it is created, so nothing can be waiting.
40. **Settled group screen (21, right).** When nobody in the group owes anybody, the hero
    stays at 0.00, the sentence "Everyone's square" replaces the person rows, and the
    command is `ADD AN EXPENSE`, outlined.
41. **Adding people on 19.** `Add someone` is a field in place with the plus mark beside
    it. Every added name stays editable in place until the group is created; a name
    cleared and left empty removes its row. A name typed but not added is included on
    CREATE.
42. **Currency on 19**, until the sheet pattern exists: `EVERYTHING IN` and a fixed
    `€ EUR` with no caret. The picker comes with the sheet (§10.6).

    **Decided 2026-11-22.** Create group picks its currency on the §10.6 sheet; the row
    under `EVERYTHING IN` carries the caret. Add expense shows the group's currency glyph
    beside the amount with no caret, because an expense cannot have its own currency until
    currencies are built.
43. **Back from a group.** The label above the group title is `← ALL GROUPS`: mono `label`,
    `--ink-meta`, the arrow drawn as the §10.23 mark, a link to the group list with a 44px
    hit area. It replaces `GROUP` on the group screen.
