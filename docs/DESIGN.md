# DESIGN.md

The single authority for what Chit looks like. If the question is "what does this look
like", the answer is here. If it is "how is this built", it is in ARCHITECTURE.md.

This is the Kitchen Table design (ADR-0020). It replaces the earlier dark design in
full. The rules in §4 are carried over from that design; the look is new.

**Precedence, highest first:** tokens (§1–3) → rules and assertions (§4–5) → this file's
other sections → `design-reference/chit-flows.md` → the `.pen` file → frame PNGs.
Where a frame disagrees with a token or a rule, the frame is wrong.

**Source of the tokens.** Every value in §1–§3 is copied from frame `13-tokens` in
`design-reference/chit-design.pen`. Where this file and that frame disagree, this file
has a copying error: fix the copy, do not change the value.

## Find it fast

| I need to know... | Go to |
|---|---|
| A colour value, or what a colour is for | §1 Colour |
| Whether a text colour is readable on a surface | §1 Contrast |
| A person's initials colour | §1 Person colours |
| A font size, weight or tracking | §2 Type |
| Padding, gaps, radii | §3 Spacing · Radius |
| What changes on a wide window | §3 Width |
| How a list row highlights, and where its hairline goes | §3 Lists |
| What happens to a long name or a large total | §3 Long content |
| What a pressed, hovered or inactive control looks like | §3 States |
| Whether something may animate | §3 Motion |
| What a focus ring looks like | §3 Focus |
| What the sync footer says | §3 Sync footer |
| Whether terracotta is allowed here | §4 The action rule, assertions 01–06 |
| Whether the dark card is allowed here | §4 The attend rule, assertion 07 |
| Bricolage or Roboto Flex for this text | §6 Register boundary |
| Whether an action needs the other person | §4 The reversal rule, assertions 17, 18, 21 |
| Which fallback font and why | §8 Fonts |
| What a given frame is meant to show | §9 Screen index |
| Something this file does not answer | §10 What is not specified |

---

## 1. Colour

Verbatim from `13-tokens`, except `--ink-secondary`, darkened by the owner on 2026-11-23 to
clear the contrast floor, and `--placeholder`, moved to the closest value that clears 3:1
(see Contrast). Each colour has one
job. Do not edit values here without an ADR.

```css
:root {
  /* ground and surfaces */
  --page:                 #E8ECE3;  /* background of every screen */
  --surface:              #FFFFFF;  /* lists, cards, sheets, keypad tray, secondary buttons */
  --field:                #F2F4EF;  /* inputs inside sheets, segmented track, quiet tiles; hover on white */
  --selected:             #DFE6D9;  /* selected row, segment, toggle; pressed on white */
  --inactive:             #D9DFD3;  /* fill of an inactive button */
  --field-inactive:       #EEF1EA;  /* fill of an inactive field */
  --key-pressed:          #D6DDD1;  /* pressed keypad key; hovered field outline */
  --chip-hover:           #E9EDE5;  /* chip under a pointer */
  --line:                 #E3E7DF;  /* row dividers and hairlines */
  --progress-track:       #CBD3C6;  /* track of the catching-up bar */
  --scrim:                #B6BDAF;  /* behind an open sheet; the screen behind drops to 45% opacity */

  /* text */
  --ink:                  #1D2920;  /* primary text and icons; fill of the dark card;
                                       confirm-button outline; focus ring */
  --ink-secondary:        #4F5C54;  /* secondary text, section labels, sync footer,
                                       quiet icons, progress fill. Darkened from
                                       #526057 (2026-11-23) to clear 5.5 on --selected */
  --placeholder:          #738177;  /* placeholder text, inactive labels, calendar future
                                       days, empty amounts. Faint on purpose: exempt from
                                       the text floor, 3:1 instead (assertions 11, 24).
                                       The closest value to #8A968D that clears 3:1 on
                                       every surface it is used on; the .pen variable
                                       $placeholder holds the same value */

  /* the money signal: your next money move, nothing else */
  --terracotta:           #A94B25;  /* Pay, Settle up, I've sent, Yes it arrived */
  --terracotta-pressed:   #8E3D1D;  /* terracotta on touch-down */
  --terracotta-hover:     #B65A33;  /* terracotta under a pointer */
  --terracotta-wash:      #F7E7DD;  /* rows that are your money move: what you owe,
                                       Settle N balances, the payee's confirm card */
  --terracotta-wash-line: #EBCFC0;  /* dividers inside the wash */

  /* the dark card: contested, or could be lost */
  --cream:                #F4F1E8;  /* text and button fill on the dark card */
  --cream-dim:            #C3CDC4;  /* secondary text on the dark card */
}
```

### Colour by job

| Job | Token |
|---|---|
| Every screen background | `--page` |
| Lists, cards, sheets, keypad tray, secondary buttons | `--surface` |
| Inputs inside sheets, segmented track, quiet tiles; hover on `--surface` | `--field` |
| Selected row, segment, toggle; pressed on `--surface` | `--selected` |
| Fill of an inactive button | `--inactive` |
| Fill of an inactive field | `--field-inactive` |
| Pressed keypad key; hovered field outline | `--key-pressed` |
| Chip under a pointer | `--chip-hover` |
| Row dividers and hairlines | `--line` |
| Track of the catching-up bar | `--progress-track` |
| Behind an open sheet | `--scrim` |
| Primary text and icons; confirm-button outline; focus ring | `--ink` |
| Fill of the dark card | `--ink` (only there: §4 attend rule) |
| Secondary text, section labels, sync footer, quiet icons, progress fill | `--ink-secondary` |
| Placeholder text, inactive labels, calendar future days, empty amounts | `--placeholder` |
| Fill of the control that performs your next money move | `--terracotta` (and `-pressed`, `-hover`) |
| Rows that are your money move | `--terracotta-wash` |
| Dividers inside the wash | `--terracotta-wash-line` |
| Text and button fill on the dark card | `--cream` |
| Secondary text on the dark card | `--cream-dim` |

There is no red, no green, and no error, success or warning colour (assertion 14).

**Text on terracotta** is `#FFFFFF` in every frame. The token board names no token for
it. It is exposed as `--on-terracotta`, defined as `var(--surface)`, so no new value
enters the system (§10.28).

### Person colours

Verbatim from `13-tokens`. **Used only as the fill of a person's initials circle**, the
same on every screen and every phone. Initials text is `#1F1D1A`, 40% of the circle size,
weight 600.

```css
:root {
  --person-1: #E4E0D8;  /* Ade (you) in the frames */
  --person-2: #F3DE9A;  /* Theo  */
  --person-3: #F6C3A6;  /* Priya */
  --person-4: #F1C6CF;  /* Inés  */
  --person-5: #CFE0BE;  /* Maya  */
  --person-6: #C7DCEB;  /* Jonas */
  --person-7: #D9E6A6;  /* Sam   */
  --person-8: #BFE3D6;  /* Nkem  */
  --person-9: #E6D7C3;  /* Hanna */
  --initials-ink: #1F1D1A;
}
```

A person colour never says anything about money, direction or status (assertion 23). How
a member gets a colour, and what happens past nine members, is not specified (§10.28).

### Contrast

House floor, unchanged: text at **16px and above clears 4.5:1** against the surface it
sits on; text **below 16px clears 5.5:1**.

**One exemption (owner, 2026-11-23): placeholders and the labels of inactive controls**
(placeholder text, inactive button, row, chip and key labels, calendar days after today,
empty amount fields) clear **3:1** instead, at any size. They are faint on purpose, so
that an empty or unavailable thing looks empty. The exemption holds only while
assertion 24 does: a placeholder is never the only label, and inactive wording is never
the only place its information appears. (WCAG AA asks 4.5:1 below 24px, or below
18.66px at 700; the house floor is stricter on purpose. The app is read in sunlight at
low brightness.)

Ratios by WCAG 2 relative luminance, every text token on every surface the frames put
it on, including the pressed and hover surfaces of frame `11-interaction-states`. Sizes
are the ones the frames use.

| Text | Surface | Ratio | Sizes used | Floor | Result |
|---|---|---|---|---|---|
| `--ink` | `--page` | 12.62 | 13–68 | 5.5 | pass |
| `--ink` | `--surface` | 15.10 | 13–48 | 5.5 | pass |
| `--ink` | `--field` | 13.64 | 13–16 | 5.5 | pass |
| `--ink` | `--selected` | 11.84 | 13–24 | 5.5 | pass |
| `--ink` | `--terracotta-wash` | 12.54 | 12–24 | 5.5 | pass |
| `--ink` | `--chip-hover` | 12.74 | 13 | 5.5 | pass |
| `--ink` | `--key-pressed` | 10.88 | 24 | 4.5 | pass |
| `--ink` | `--cream` (button on dark card) | 13.37 | 14 | 5.5 | pass |
| `--ink-secondary` | `--page` | 5.86 | 12–48 | 5.5 | pass |
| `--ink-secondary` | `--surface` | 7.02 | 12–22 | 5.5 | pass |
| `--ink-secondary` | `--field` | 6.34 | 12–16 | 5.5 | pass |
| `--ink-secondary` | `--selected` | 5.50 | 12, 13 | 5.5 | pass (the value was set by this pair) |
| `--placeholder` | `--page` | 3.42 | 15, 24, 68 | 3 (exempt) | pass |
| `--placeholder` | `--surface` | 4.09 | 15, 16, 18 | 3 (exempt) | pass |
| `--placeholder` | `--field` | 3.69 | 13, 15 | 3 (exempt) | pass |
| `--placeholder` | `--field-inactive` | 3.58 | 15 | 3 (exempt) | pass |
| `--placeholder` | `--inactive` (inactive button labels) | 3.01 | 16 | 3 (exempt) | pass, by 0.01 |
| `--cream` | `--ink` (dark card) | 13.37 | 13–18 | 5.5 | pass |
| `--cream-dim` | `--ink` (dark card) | 9.24 | 13, 14 | 5.5 | pass |
| `--on-terracotta` | `--terracotta` | 5.64 | 16 | 4.5 | pass |
| `--on-terracotta` | `--terracotta-hover` | 4.67 | 16 | 4.5 | pass |
| `--on-terracotta` | `--terracotta-pressed` | 7.41 | 16 | 4.5 | pass |
| `--initials-ink` | each person colour | 10.63 (Priya) to 12.77 (Ade) | 12–19 | 5.5 | pass |

**How the values were chosen (owner, 2026-11-23).** `--ink-secondary` is the lightest
value of its hue (HSL 143°) that clears 5.5 on `--selected`. `--placeholder` keeps the hue
and saturation of the board's `#8A968D`, which fails 3:1 on every surface but `--surface`
(2.26–2.78); `#738177` is the lightest value that clears 3:1 on all of them, set by the
inactive button label on `--inactive` (3.01). Every text on terracotta is 16px, so
`--terracotta-hover` (4.67 against a 4.5 floor) is unchanged. The off-token `#A9B2A5`
(future calendar days) and `#9AA59C` (empty amount fields, unticked toggle borders) are
now `--placeholder`. `--placeholder` and `--ink-secondary` are 1.72:1 apart, so a
placeholder reads as a placeholder.

The token board and the frames still draw `--ink-secondary` as `#526057`; it is not a
variable in the `.pen` file. The token here wins.

`--terracotta` itself is never text, so it has no text ratio.

### Tailwind v4

How the tokens are exposed, following ADR-0012: emptied namespaces, one bound utility
per type role, and signal colours defined outside `--color-*` so that no utility can turn
them into text or into a fill where the rules ban one. Values never change here; only
exposure does. Hex literals appear in this one file (`apps/web/src/styles/theme.css`).

```css
@import "tailwindcss";

@theme {
  --color-*: initial;
  --radius-*: initial;
  --shadow-*: initial;
  --inset-shadow-*: initial;
  --drop-shadow-*: initial;
  --text-shadow-*: initial;
  --font-*: initial;
  --text-*: initial;
  --spacing-*: initial;
  --breakpoint-*: initial;
  --ease-*: initial;
  --animate-*: initial;

  /* The one breakpoint (§3 Width) */
  --breakpoint-wide: 768px;

  /* Neutral surfaces and lines. They generate bg-, border- and text- utilities;
     text-{surface} is banned by scripts/check-design.ts. */
  --color-page:           #E8ECE3;
  --color-surface:        #FFFFFF;
  --color-field:          #F2F4EF;
  --color-selected:       #DFE6D9;
  --color-inactive:       #D9DFD3;
  --color-field-inactive: #EEF1EA;
  --color-key-pressed:    #D6DDD1;
  --color-chip-hover:     #E9EDE5;
  --color-line:           #E3E7DF;
  --color-progress-track: #CBD3C6;
  --color-scrim:          #B6BDAF;

  /* Person colours: a custom namespace, so they generate nothing on their own.
     Reached only through initials-* below. */
  --person-1: #E4E0D8;
  --person-2: #F3DE9A;
  --person-3: #F6C3A6;
  --person-4: #F1C6CF;
  --person-5: #CFE0BE;
  --person-6: #C7DCEB;
  --person-7: #D9E6A6;
  --person-8: #BFE3D6;
  --person-9: #E6D7C3;

  --font-words:   "Bricolage Grotesque", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --font-figures: "Roboto Flex", "Helvetica Neue", Helvetica, Arial, sans-serif;

  /* Figures, Roboto Flex. "font" line height on the board is `normal`. */
  --text-entry: 68px;          --text-entry--line-height: normal;
  --text-entry--letter-spacing: -2.04px;  --text-entry--font-weight: 500;
  --text-display: 60px;        --text-display--line-height: normal;
  --text-display--letter-spacing: -1.8px; --text-display--font-weight: 500;
  --text-move: 48px;           --text-move--line-height: normal;
  --text-move--letter-spacing: -1.44px;   --text-move--font-weight: 500;
  --text-share: 32px;          --text-share--line-height: normal;
  --text-share--letter-spacing: -1px;     --text-share--font-weight: 500;
  --text-keypad: 24px;         --text-keypad--line-height: normal;
  --text-keypad--font-weight: 400;
  --text-row-figure-move: 22px; --text-row-figure-move--line-height: normal;
  --text-row-figure-move--font-weight: 600;
  --text-row-figure: 17px;     --text-row-figure--line-height: normal;
  --text-row-figure--font-weight: 400;
  --text-figure-button: 16px;  --text-figure-button--line-height: normal;
  --text-figure-button--font-weight: 500;
  /* currency symbols beside a figure, in --ink-secondary */
  --text-symbol-entry: 31px;   --text-symbol-entry--font-weight: 500;
  --text-symbol-display: 27px; --text-symbol-display--font-weight: 500;
  --text-symbol-move: 22px;    --text-symbol-move--font-weight: 500;

  /* Words, Bricolage Grotesque */
  --text-title: 28px;          --text-title--line-height: 1.1;
  --text-title--letter-spacing: -0.5px;   --text-title--font-weight: 600;
  --text-group-name: 24px;     --text-group-name--line-height: normal;
  --text-group-name--letter-spacing: -0.3px; --text-group-name--font-weight: 600;
  --text-sheet-title: 20px;    --text-sheet-title--line-height: normal;
  --text-sheet-title--font-weight: 600;
  --text-card-title-lg: 18px;  --text-card-title-lg--line-height: 1.25;
  --text-card-title-lg--font-weight: 600;
  --text-card-title: 16px;     --text-card-title--line-height: 1.25;
  --text-card-title--font-weight: 600;
  --text-row-name: 16px;       --text-row-name--line-height: normal;
  --text-row-name--font-weight: 500;
  --text-row-name-move: 16px;  --text-row-name-move--line-height: normal;
  --text-row-name-move--font-weight: 600;
  --text-button: 16px;         --text-button--line-height: normal;
  --text-button--font-weight: 600;
  --text-body: 15px;           --text-body--line-height: 1.45;
  --text-body--font-weight: 400;
  --text-section-label: 14px;  --text-section-label--line-height: normal;
  --text-section-label--font-weight: 600;
  --text-secondary: 13px;      --text-secondary--line-height: 1.45;
  --text-secondary--font-weight: 400;
  --text-caption: 12px;        --text-caption--line-height: normal;
  --text-caption--font-weight: 400;

  /* Spacing, named by value in px, only the values on the board (§3) */
  --spacing-0: 0px;
  --spacing-4: 4px;
  --spacing-6: 6px;
  --spacing-8: 8px;
  --spacing-10: 10px;
  --spacing-12: 12px;
  --spacing-14: 14px;
  --spacing-15: 15px;
  --spacing-16: 16px;
  --spacing-18: 18px;
  --spacing-20: 20px;
  --spacing-24: 24px;
  --spacing-28: 28px;
  --spacing-tap: 44px;
  --spacing-key: 50px;
  --spacing-button: 56px;
  --spacing-initials-row: 32px;
  --spacing-initials-dense: 28px;
  --spacing-initials-header: 30px;  /* header circles, 12px initials */
  --spacing-initials-inline: 24px;
  --spacing-initials-value: 22px;
  --spacing-initials-footer: 18px; /* state 05's face (owner, 2026-12-12) */
  --spacing-sync-dot: 7px;         /* the sync footer's dot (owner, 2026-11-25) */
  --spacing-sync-bar: 48px;        /* the catching-up bar's width */
  --spacing-sync-bar-height: 4px;  /* and its height */

  /* Radii (§3) */
  --radius-pill: 999px;
  --radius-sheet: 28px;      /* top corners only */
  --radius-move-card: 26px;
  --radius-list: 24px;
  --radius-card: 22px;
  --radius-row: 20px;
  --radius-field: 18px;
  --radius-tile: 16px;
  --radius-key: 14px;
  --radius-input-sm: 10px;
  --radius-toggle: 11px;
  --radius-check: 6px;
  --radius-grabber: 3px;
  --radius-caret: 2px;

  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  --ease-release: ease-out;
  --ease-close: ease-in;
}

:root {
  color-scheme: light;
  font-variant-numeric: tabular-nums;

  /* Restricted colours: not in --color-*, so no text-, bg- or border- utility exists
     for them. Reached only through the purpose-named utilities below. */
  --ink: #1D2920;
  --ink-secondary: #4F5C54;
  --placeholder: #738177;
  --terracotta: #A94B25;
  --terracotta-pressed: #8E3D1D;
  --terracotta-hover: #B65A33;
  --terracotta-wash: #F7E7DD;
  --terracotta-wash-line: #EBCFC0;
  --cream: #F4F1E8;
  --cream-dim: #C3CDC4;
  --initials-ink: #1F1D1A;
  --on-terracotta: var(--color-surface);

  /* Durations are not a Tailwind namespace (ADR-0012); use duration-(--duration-*). */
  --duration-release: 120ms;
  --duration-sheet-open: 260ms;
  --duration-sheet-close: 200ms;
  --duration-scrim: 200ms;
  --duration-expand: 220ms;
  --duration-expand-rows: 150ms;
  --duration-arrive: 180ms;
  --duration-reduced: 120ms;
}

/* Text */
@utility text-ink { color: var(--ink); }
@utility text-ink-secondary { color: var(--ink-secondary); }
@utility placeholder-quiet { &::placeholder { color: var(--placeholder); } }
@utility text-placeholder { color: var(--placeholder); }   /* inactive labels, future days, empty amounts; 3:1, assertion 24.
   Not text-inactive: --color-inactive generates that, and Tailwind merges the two with the fill winning. */

/* Lines */
/* Confirm outline and typing field, both 1.5px (§3 States). It carries its width because
   Tailwind v4 has no fractional border-* width. */
@utility border-ink { border: 1.5px solid var(--ink); }
@utility fill-progress { background-color: var(--ink-secondary); }

/* The money signal. One utility per job; there is no text-terracotta. */
@utility move {
  background-color: var(--terracotta);
  color: var(--on-terracotta);
  @media (hover: hover) { &:hover { background-color: var(--terracotta-hover); } }
  &:active { background-color: var(--terracotta-pressed); }
}
@utility move-wash { background-color: var(--terracotta-wash); }
@utility rule-move-wash { border-color: var(--terracotta-wash-line); }

/* The dark card. There is no bg-ink. */
@utility card-attend { background-color: var(--ink); color: var(--cream); --focus-color: var(--color-page); }
@utility text-attend-quiet { color: var(--cream-dim); }  /* inside card-attend only */
@utility attend-button { background-color: var(--cream); color: var(--ink); }

/* Initials circle: fill from the person namespace, text fixed. */
@utility initials-* {
  background-color: --value(--person-*);
  color: var(--initials-ink);
}

/* Behind an open sheet. The one opacity allowed at rest (§3 Surface). */
@utility behind-sheet { opacity: 0.45; }

/* Focus (§3 Focus) */
@utility focus-ring {
  &:focus-visible { outline: 2px solid var(--focus-color, var(--ink)); outline-offset: 2px; }
}

/* Type: one utility per role, binding face, size, weight, line height, tracking.
   Example; the rest follow the same shape. */
@utility type-display {
  font-family: var(--font-figures);
  font-size: var(--text-display);
  line-height: var(--text-display--line-height);
  letter-spacing: var(--text-display--letter-spacing);
  font-weight: var(--text-display--font-weight);
}
/* type-entry, type-move, type-share, type-keypad, type-row-figure-move,
   type-row-figure, type-figure-button, type-symbol-*: --font-figures.
   type-title, type-group-name, type-sheet-title, type-card-title, type-card-title-lg,
   type-row-name, type-row-name-move, type-button, type-body, type-section-label,
   type-secondary, type-caption: --font-words.
   type-figure-inline: --font-figures, font-weight 600, size and line height inherited
   from the line it sits in (§2).
   type-figure-plain: --font-figures only; size, weight and line height inherited
   (assertion 25). */
```

What changes in `scripts/check-design.ts` from ADR-0012's list, recorded in ADR-0020:
`rounded-` is allowed only with a radius token (`rounded-pill`, `rounded-t-sheet` …);
`rounded-full` and `rounded-none` stay banned; `opacity-*` stays banned and
`behind-sheet` is the one resting exception (opacity animated in `theme.css` or `ui/motion.ts` for content
entering or leaving is allowed, §3 Motion); `text-page`, `text-surface` and every other
`text-{surface}` (including `text-inactive`) are banned; `dark:` stays banned. `shadow-`, `ring-`, arbitrary values,
hex literals outside `theme.css`, raw size and family utilities, and the words `primary`,
`muted`, `error`, `success`, `warning` as class or variant names stay banned. The
`initials-*` utility and the `behind-sheet` opacity must be verified against Tailwind
when the theme is built, as ADR-0012's amendment did for the first theme.

---

## 2. Type

Words: **Bricolage Grotesque**. Figures: **Roboto Flex**, whose digits are uniform width
by default; do not switch on proportional figures. Where line height says "font", use the
font's built-in value (`normal`).

**Optical size (owner, 2026-11-25).** Every Roboto Flex role sets `font-optical-sizing:
none`, so the font draws at its default optical size (14) at every size, as the frames do.
Left automatic, browsers set the `opsz` axis to the font size and pick the condensed
display cut at 48–68px, which with the tracking below set the hero's digits visibly too
close. The tracking values are the frames' own and are unchanged.

```
ROLE                 FACE   SIZE   WGT      LH     TRACK    UTILITY               USE
Entry figure         RF     68     500      font   -2.04px  type-entry            amount being typed; symbol 31/500 ink-secondary
Display figure       RF     60     500      font   -1.8px   type-display          balance total; symbol 27/500 ink-secondary
Move figure          RF     48     500      font   -1.44px  type-move             plan move, expense detail; symbol 22/500
Share figure         RF     32     500      font   -1px     type-share            your share on conflict cards
Row figure, move     RF     22     600      font    0       type-row-figure-move  amount on a terracotta-wash row
Row figure           RF     17     400      font    0       type-row-figure       amounts in lists
Keypad               RF     24     400      font    0       type-keypad           keypad digits
Inline figure        RF     14–16  500–600  font    0       type-figure-inline    figures inside sentences
                                                            type-figure-button    figures inside buttons (16/500)
Plain figure         RF     line   line     line    0       type-figure-plain     digits in a label, row line or date (assertion 25)
Title                BG     28     600      1.1    -0.5px   type-title            screen titles
Group name           BG     24     600      font   -0.3px   type-group-name       group header
Sheet title          BG     20     600      font    0       type-sheet-title      top of a sheet
Card title           BG     16–18  600      1.25    0       type-card-title(-lg)  dark card, quiet card heads
Row name             BG     16     500      font    0       type-row-name         first line of a row
                                   600 on your move         type-row-name-move
Button               BG     16     600      font    0       type-button           all buttons
Body                 BG     15     400      1.45    0       type-body             explanations
Section label        BG     14     600      font    0       type-section-label    above lists, ink-secondary
Secondary            BG     13     400      1.45    0       type-secondary        second line of rows, footer, notes
Caption              BG     12     400      font    0       type-caption          small print under fields

FLOOR       12px. Nothing smaller ships (assertion 20), with one
            exemption: initials beside the person's full name are
            decorative (aria-hidden) and may follow the 40% rule
            below 12px. Standalone initials (header circles,
            stacks with no name beside them) and "+N" are not
            exempt. The frames draw every initial at 12px or more.
NUMERALS    font-variant-numeric: tabular-nums on :root, inherited
            everywhere, in both faces, including buttons.
CASE        Sentence case everywhere. No all-caps labels, so no
            caps tracking rule.
```

**Ranges on the board, made concrete.** The board gives two roles as ranges. The frames
settle them; the split is this file's, not the board's:

- *Inline figure, 14–16 / 500–600.* Inside a sentence the figure takes the sentence's
  size at weight 600 (`4.72` at 14/600 in "4.72 each. The extra…"). Inside a button it is
  16/500 beside the 16/600 label (`Pay Theo 18.00`). `type-figure-inline` therefore sets
  face and weight and inherits size; `type-figure-button` is fixed.
- *Card title, 16–18.* 16 on cards inside a list screen (the contested card on a
  balance); 18 on a card that heads its own screen (`08-conflict-2-decision`,
  `08-merged-no-clash`).

**Sizes in the frames that are not on the board** are not tokens and are not to be built
as drawn: 26/600 (empty-state titles), 17/600 (the "4 groups need you" summary), 18
(first-run name field), 20/600 and 24/600 Roboto Flex (group-list figures), 14/500 and
15 (the compact owed-to-you list). Each maps to the nearest role or is listed in §10.28.

---

## 3. Spacing · Radius · Surface · States · Motion · Focus

### Spacing (px)

```
WHERE                                        VALUE
Screen edge, left and right                  20
Content top / bottom                         8 / 28
Between sections on a balance                24
Between sections on detail, history          20
Between fields on a form                     16
Section label to its list                    10
List inset (white sheet padding)             4
Row padding (your-move row)                  12 × 12  (14 × 12)
Gap between rows of your move                6
Gap inside a row                             12
Field padding                                15 × 18
Card padding: quiet / dark / move            16 / 18 / 20
Sheet padding                                10 top, 20 sides, 28 bottom; gap 14
Keypad                                       tray 14, 14, 28; gap 8; key height 50
Button height                                56
Status bar                                   54  (the OS draws it; the app does not)
Initials: row / dense / inline / value       32 / 28 / 24 / 22
Header circles                               30 with 12px initials, overlapping 8, max
                                             four then +N at 12px
Minimum tap target                           44  (carried rule, assertion 20)
Sync footer: dot / catching-up bar           7 / 48 × 4  (owner, 2026-11-25)
Sync footer: 05's initials                   18 with 12px initials (owner, 2026-12-12)
```

### Radius (px)

```
ELEMENT                         RADIUS   TOKEN
Buttons, pills, chips           999      --radius-pill  (initials circles too)
Phone frame                     40       device only; never built
Sheet, top corners              28       --radius-sheet
Your-move card                  26       --radius-move-card
White list sheet                24       --radius-list
Dark card, details list         22       --radius-card
Your-move row, quiet card       20       --radius-row
Field, before card              18       --radius-field
Selected row, tiles             16       --radius-tile
Keypad key, search field        14       --radius-key
Percent and amount fields       10       --radius-input-sm
Checkbox / toggle circle        6 / 11   --radius-check / --radius-toggle
Grabber / caret                 3 / 2    --radius-grabber / --radius-caret
```

### Width

Owner, 2026-11-25. One breakpoint, `--breakpoint-wide`.

```
BELOW 768    the phone layout
FROM 768     the same centred column, with the breadcrumb top bar
             (12-wide-balance-laptop) across the window above it. The
             in-column back link is hidden; the breadcrumb is the way
             back. Forms keep Cancel. First run has no bar at any
             width: its trail would be one crumb that leads nowhere.
             Never a second pane (§10.22)
TRAILS       a screen inside a group: Chit / Groups / {group} / {screen},
             deeper screens adding their parent ({expense}, Settle up);
             joining through a link: Chit / Join; "Chit is open
             somewhere else" has no bar, as first run; a sheet has no
             trail of its own (owner, 2026-12-16)
```

### Lists

Owner, 2026-11-25. Applies to every list and every sheet's rows.

```
ROW          sits 4 clear above and below; the 1px --line hairline is in the gap
             between rows, so rows are 8 apart with the line centred between them.
             The last row has no hairline
HIGHLIGHT    hover, pressed and selected show a rounded fill (--radius-tile) inside
             the row: it never touches a hairline (4 clear above and below) and is
             inset from the list's edges by the list's own inset
HAIRLINES    never hidden: not under, over or beside a highlighted or selected row
LONG LISTS   the owed-to-you list shows its five largest, then an "N more" row that
             expands the rest in place, as create group folds its people; the fifth
             row keeps its hairline across the join (owner, 2026-11-26)
```

### Surface and elevation

No shadows anywhere. Depth comes only from fill contrast: `--page`, then `--surface`
sheets and lists on it, and the `--scrim` behind sheets with the screen at 45% opacity.

```
LIST          a --surface sheet, radius 24, inset 4; rows inside divided
              by 1px --line; the last row has no divider
YOUR-MOVE ROW --terracotta-wash, radius 20, padding 14 × 12, rows 6 apart;
              dividers inside a wash are --terracotta-wash-line
DARK CARD     --ink fill, radius 22, padding 18 (16 in the frames);
              cream title, cream-dim body, a cream pill button
QUIET CARD    --surface, radius 20, optional 1px --line border
SHEET         --surface, top radius 28, grabber 36 × 5 --line radius 3,
              title row with Cancel or Done on the right
SHEET SEARCH  a search field stays at the top of its sheet while the list scrolls
              under it; the current choice is listed first, directly under the
              search, then the rest; the sheet opens scrolled to the top
              (owner, 2026-11-25; 03-create-group-currency)
SHEET FIELD   a sheet with a search or text field opens at a fixed 11/12 of the
              area above the keyboard and keeps that height while a search
              filters; its rows scroll inside, the search pinned at the top. No
              sheet sits under the keyboard: Android Chrome resizes the page
              (viewport interactive-widget=resizes-content); elsewhere, as iOS
              Safari, the VisualViewport API sets --visible-height and
              --keyboard-inset while a sheet is open. Tested at phone size with
              the visible area reduced by 336, as a keyboard would: the search
              and the first result row stay in view (owner, 2026-12-11;
              e2e/sheet-keyboard.spec.ts). The split sheet's amounts and
              percentages, and the several-payers amounts, type on the app's
              keypad, not the phone's: while one of those fields takes input,
              the keypad is pinned at the foot of the sheet under the running
              total and Done, which stay in view; the list scrolls above it,
              the focused row kept in sight. The fields stay text fields, so a
              hardware keyboard and a screen reader work as before; the phone's
              keyboard never opens. The keypad goes when no field takes input.
              The form's 12 keys; percentages type two decimals (owner,
              2026-12-18)
CALENDAR      today's date is ringed with the 1.5px --ink border; the picked
              date is also filled --selected (owner, 2026-11-25)
SCRIM         --scrim fills the screen; the screen behind sits at 45%
              opacity (behind-sheet). This is the only opacity at rest in the app
KEYPAD        --surface tray, top radius 28; keys --page, radius 14, 50 high
BARRIER       1px --ink-secondary rules either side of a pill that names
              the settlement ("You and Nkem settled"); entries before it
              drop to --ink-secondary
```

### Long content

From `11-long-text`. Amounts are never cut and never wrap. Names give way first, with an
ellipsis. Sentences wrap.

```
GROUP NAME     up to two lines, then an ellipsis
ROW            the name truncates on one line; the direction line
               and the amount stay whole
MAIN BUTTON    when the words and amount do not fit beside Add,
               Add becomes a plus: a 56px --surface circle with
               the plus icon
BUTTON NAME    a long name truncates; the verb and the amount stay
               ("I've sent Anna-Katharina O… 1,284.50")
LEFTOVER CENTS the sentence wraps and names everyone who gets a cent
HERO TOTAL     steps down from Display (60) to Move (48) above
               99,999.99, symbol from 27 to 22
GROUPING       amounts over 999.99 group thousands with a comma
               (1,284.50; 124,880.50); the decimal mark by locale
               is still open (§10.27)
```

Width-axis narrowing is not used: names shorten by ellipsis, totals by stepping down a
role.

### States

From `11-interaction-states`. A change of state is a fill or border swap between tokens.
No ripple, no new colours, no opacity, and no scale but a keypad key's dip and an
initials circle's pop (§3 Motion 7; owner, 2026-12-17).

```
CONTROL        DEFAULT                PRESSED             HOVER               INACTIVE
Money move     --terracotta, white    --terracotta-       --terracotta-       --inactive fill,
               text                   pressed             hover               --placeholder text
Confirm        --surface, 1.5px       --selected          --field             --inactive fill,
               --ink outline                                                  --placeholder text, no outline
Secondary      --surface              --selected          --field             --inactive fill,
                                                                              --placeholder text
Row            --surface              --selected          --field             text in --placeholder
Chip           --field                --selected          --chip-hover        text in --placeholder
Keypad key     --page on the tray     --key-pressed       --selected          digit in --placeholder
Field          --surface              typing: 1.5px       border              --field-inactive fill
                                      --ink border        --key-pressed
```

- **Money move**: Pay, Settle up, I've sent, Yes it arrived. **Confirm**: Add, Done, Save,
  Join. **Secondary**: Add (beside a money move), Not yet, Keep waiting. **Chip**:
  segments, Invite, Copy, Resend.
- **A command that needs input first is inactive and says what is missing**: "Type a
  name to continue", "Name the group and add someone", "Add at least one person", "Type
  an amount", "Pick who shared", "Assign 4.50 more to finish". On the input that completes
  it, it becomes the command ("Continue as Ade", "Add 42.50"), instantly. It is
  `aria-disabled`, never `disabled`, so it can still be focused and read.
- Hover applies only where the device can hover.

### Motion

Rewritten 2026-12-17 (owner; ADR-0025). **Playful in how it responds, calm about the
money.**

```
IT SHOWS A CAUSE       motion runs from what was to what is, because something
                       changed. Opening a screen, reloading and a cold start
                       play nothing
ONCE, WHERE FIRST      your own change plays on the screen it happens on, or the
SEEN                   first screen that shows it in this visit. Somebody else's
                       plays only on a screen already showing
IT NEVER DELAYS        the record is written and every control works before the
                       motion starts. A tap during a motion does what it would
                       do after it. Nothing moves a row from under a finger
NO UNTRUE AMOUNT       a digit goes from the old value to the new one, never
                       through those between. Screen readers get the final value
                       once, at the start
NEVER ON OFFLINE,      the footer's states, "Waiting for signal", the storage and
SYNC OR RISK           refused cards: at once. Changing a balance while offline
                       still rolls it: that is your change, not the network's
IT SETTLES             no overshoot, confetti, bouncing, shaking or looping,
                       except the presence dots
A REDUCED VERSION      every line below has one: instant, or a fade of at most
                       120ms
```

**The motions** (11–13 approved by the owner, 2026-12-17; 14 and 15, 2026-12-18; 16, 2026-12-19)

```
MOMENT                 SPEC                                       REDUCED MOTION
1  Balance changes     hero total: only the digits that changed   the new total, at
                       roll, old out at the top, new in from      once
                       below, 250ms, 30ms later per column from
                       the right. Columns match by place value.
                       The symbol and size change at once. When
                       the label's words change, the old go at    the new words, at
                       once and the new fade in out of a 4px      once
                       blur, 400ms ease-out
2  Plan simplifying    on tapping Settle up: a line draws         the struck 11, the 4
                       through "11", 300ms ease-out; "4" drops into its    and every row, at
                       place, 180ms; then the other payments,     once
                       one every 60ms. Your move and its button
                       are there from the first frame. Not when
                       the plan saves nothing
3  Choosing a version  the chosen card grows into the expense's   the expense's screen
                       screen, the other slides out to its own    fades in, 120ms
                       side, Before folds shut, 280ms together.
                       The dark card goes at once
4  Settling            the settlement line draws left to right    the line, at once
                       through its pill, 320ms, in its place in
                       History. On the balance the total rolls,
                       to 0.00 if the group is square
5  Opening a row       a group's name grows into the balance      cuts
                       title; an expense's name and amount into
                       its detail, 280ms; back reverses it.
                       Everything else cuts
6  Arrivals            a row synced from another phone opens its  the row fades in,
                       height, 220ms, and slides in, at its own   120ms
                       place in Recent. What arrives together
                       moves together. Your own new row fades in,
                       180ms, as before
7  Controls            a key dips to 96% on touch-down, at 0ms,   no dip, no pop; the
                       and springs back in 180ms. A typed digit   digit and the colour,
                       enters from below, 120ms; a deleted one    at once
                       goes at once. Toggling a person in a
                       split pops their circle, to 108% and back
                       once, 200ms, as their colour fills it
                       from below or drains out
8  Sheets              dragged, the sheet is exactly under the    opens in the 120ms
                       finger, and the scrim follows it. Above    crossfade, closes at
                       its top it gives a third of the finger's   once; still follows a
                       distance, 24 at most. Let go, it springs   finger
                       to open or closed at the finger's speed,
                       and can be caught again on the way.
                       Opened or closed by a tap: 260ms up on
                       --ease-sheet, 200ms ease-in down, as before
9  Presence            the three dots rise 2px and fall in a      three still dots
                       slow wave, 2.4s a round, while someone is
                       adding. The only loop in the app
10 Moving phones       on the list after "Join all", the joined   every group, at once
                       groups appear one after another, at least
                       60ms apart
11 What you sent       on "I've sent", the plan's Your move card  the balance fades in,
   travels             becomes the waiting card on the balance,   120ms
                       280ms. The terracotta button goes at once
12 Shares re-deal      toggling a person in an equal split: the   the new shares, at
                       others' shares roll to their new figures,  once
                       changed digits only, as 1. The count and
                       the line under the list change as 16
13 Remove, put back    on Remove, a line draws through the        the line, there or
                       amount, left to right, 300ms; on Put it    gone, at once
                       back, it is drawn back out the way it
                       came, 300ms. The colour changes at once
14 A sheet changes     when its content changes height (a mode,   the new height and
                       a step), the sheet moves to the new        content at once; a
                       height on --ease-sheet, 260ms. A step      step crossfades,
                       forward ("Several people paid") slides in  120ms
                       from the right as the old leaves to the
                       left, with the height and on the same
                       curve; back ("<") reverses it
15 Copied              "Copied" takes the place of "Copy": the    the word, at once
                       old word goes at once, the new fades in
                       out of a 4px blur, 400ms ease-out, as the
                       words over the total (1). "Copy" comes
                       back the same way after 2s, or at once
                       when the link changes. The chip keeps the
                       width of the longer word
16 Words change in     the old words go at once, the new fade in  the new words, and
   place               out of a 4px blur, 400ms ease-out, as 1.   everything where it
                       Whatever they move slides to its new       goes, at once
                       place, and a card they change moves to its
                       height, on --ease-sheet, 260ms. Only here:
                       the count and the line under an equal
                       split; the When, Paid by and Split rows
                       when their sheet sets a new choice; the
                       running total's "to go", "over" or "Adds
                       up", and its offer to fill the blanks; on
                       Remove, the quiet card and the buttons
                       that replace Remove, with what is under
                       the card sliding to make room, and back;
                       on the balance, a card that comes, goes
                       or changes, by your tap or from another
                       phone while it shows, the section under
                       the total, and the buttons under it; an
                       action and the undo that takes its place,
                       wherever it is (a person's sheet then
                       moves to its new height, as 14)
```

- **1, 2, 4:** the struck "11" keeps its line: 1px `--ink-secondary`, as the settlement line.
- **2:** the struck count is `--ink-secondary` itself, not `--ink` like the count that replaces it,
  with 4 either side for the line to cross: over a bold `--ink` digit the line cannot be seen
  (owner, 2026-12-17).
- **1:** a change during a roll starts from what is showing and ends at the latest total.
- **13:** a removed amount rests struck through: 1px `--ink-secondary`, on the expense's own
  screen and in History alike (owner, 2026-12-17). Only the amount; the name is not struck. A row
  from before a settlement shares the colour in History and has no line.
- **12:** the share of the person toggled does not roll: it gives way to "Left out", or comes back.
- **16:** a figure that changes alone stays at once: words change when what they say does, not
  when a typed amount changes a number in them. Of "3 of 4 sharing" only the count fades; the
  rest slides only if the count's width moves it. Never on sync, offline or risk messages, never
  on the dark card, never on opening a screen. Words that change on every key are not on the list
  (owner, 2026-12-19).
- **16, balance:** the dark card never moves; what is around it does. A new amount on the money
  move changes at once; its words fading is the move coming, going or changing (owner, 2026-12-19).
- **2, 10:** the first six rows are staggered; the rest come in with the sixth.
- **3:** with three or more versions every other card slides out. If someone else decides
  while you are looking, it plays the same way.
- **4:** if a payment is confirmed on the balance and History is opened later in the visit, the
  line is drawn then, once. The line never moves from its place (assertion 18).
- **5:** nothing runs when the phone has drawn its own back-swipe.
- **6:** Recent is ordered by when each was added, so one added offline may open in the
  middle, or not be in Recent at all. While a finger is down on the list, an arrival waits for
  it to lift.
- **15:** the 2s is a starting point, to settle on a phone. Nothing beside the chip moves.
- **7:** only the key's face dips; what takes the tap stays 50 high and full width. A person
  left out of a split rests with an empty circle, `--field`, initials in `--initials-ink`, on that
  sheet only. "Left out" still says it in words (assertion 08).

**Kept from before**

```
Press                  pressed fill on touch-down, 0ms in; back to default
                       120ms ease-out on release
Scrim                  fades 200ms when a sheet opens or closes by a tap.
                       Reduced motion: 120ms
Summary row expand     height 220ms ease-out; group rows fade in 150ms after.
                       Reduced motion: a 120ms crossfade
Keypad                 slides up 260ms cubic-bezier(0.32, 0.72, 0, 1) when it
                       appears, down 200ms ease-in when it goes (the description
                       takes focus, then leaves it); never moves when a sheet
                       opens or closes over it. By keyboard, leaving the
                       description brings it back, so Tab reaches every key;
                       by touch, the amount does (owner, 2026-12-16). In a
                       sheet, the running total and Done ride down with it as
                       it goes, on its curve, and the list has its new height at
                       once: rows on screen never move, and a row the footer
                       uncovers takes no tap until the footer has stopped and
                       100ms more. A press on the footer holds the keypad, as a
                       key's does, until its tap is done (owner, 2026-12-25).
                       Reduced motion: shown and hidden at once (owner,
                       2026-11-25); in a sheet the footer is at the foot at
                       once, with the same 100ms
Amount caret           blinks, 1s, on and off with no fade (visibility, never
                       opacity), while the keypad types into the amount; before
                       the placeholder when nothing is typed, after the digits
                       once typing; restarts on each key so it shows while
                       typing. A text cursor, not a motion. Reduced motion:
                       steady (owner, 2026-11-25)
Short undo             the chip's fill drains, linear, 8s (§10.36). Reduced
                       motion: not drawn
```

**Tokens.** The durations already in §1's theme block stay. These join them in `theme.css`
with the first motion that uses each. The owner gave the 250, 60 and 96%, and settled the 30
and 320 on a real phone (2026-12-17); the other values are starting points, to be settled the
same way as each motion is built.

```css
--duration-roll: 250ms;      /* 1, 4, 12 */
--duration-label: 400ms;     /* 1, the words over the total */
--duration-strike: 300ms;    /* 2, 13 */
--duration-draw: 320ms;      /* 4 */
--duration-screen: 280ms;    /* 3, 5, 11 */
--duration-key: 180ms;       /* 7, a key's release */
--duration-digit: 120ms;     /* 7, a typed digit */
--duration-pop: 200ms;       /* 7, an initials circle */
--duration-wave: 2400ms;     /* 9 */
--stagger-column: 30ms;      /* 1, 12 */
--stagger-item: 60ms;        /* 2, 10 */

/* A critically damped spring: quick to leave, no overshoot. 1–7, 10–13. */
--ease-spring: linear(0, 0.079 5%, 0.236 10%, 0.403 15%, 0.551 20%, 0.672 25%,
                      0.765 30%, 0.884 40%, 0.945 50%, 0.975 60%, 0.993 75%, 1);
```

A released sheet (8) uses the same spring started at the finger's speed, computed when it is
let go. The speed is capped so that it cannot overshoot.

**Opacity (owner, 2026-11-23).** Opacity may animate content entering or leaving: the
summary row's fade, a new Recent row, a digit or row above on its way in, the
reduced-motion crossfade, the scrim. Opacity as a resting state, dimming something to mean
"less", stays banned. Once motion ends every element is at opacity 1, except the screen
behind an open sheet (`behind-sheet`, 45%). Content collapsed out of view (height 0 and
`inert`) is not at rest on screen. Checked in Playwright: no visible element rests below
opacity 1 outside `behind-sheet`.

```
MUST NOT ANIMATE
  terracotta or the dark card appearing: instant, always
  an amount counting up or down through other values
  the settlement line moving: it is drawn in place and stays there
  skeletons, shimmer, spinners
  anything in the sync footer but the catching-up bar and the presence dots
  a screen because it was opened
```

### Focus

```
RING        2px solid --ink, set 2px outside the element, following its
            radius (outline, never box-shadow or ring). Inside the dark
            card the ring is --page (owner, 2026-11-23): --ink would sit
            on --ink and vanish
APPEARS     only for keyboard-driven focus: on :focus-visible, and not
            on focus the app moves after a touch or click (a sheet's
            first control, its opener on close, Put it back) until a
            key is pressed (owner, 2026-12-13)
EVERYWHERE  buttons (all three kinds), rows, chips, keypad keys
FIELDS      a focused text field shows one indicator: its border turns
            1.5px --ink. No ring on a field (owner, 2026-11-23; frame 11
            drew both)
NEVER       --terracotta, dashed, removed
```

Browsers disagree on script focus after a tap: Chrome draws no ring, Safari does. So the app
marks focus that arrives while the last input was a touch or click, and the ring rules skip it
until a key is pressed or focus leaves (`ui/modality.ts`). Focus itself still moves, for screen
readers and the next Tab; a phone starts as touch.

Frame 11 draws the ring 3px out (padding 3 inside a 2px stroke). The token board says
2px; the token wins. On the dark card the ring is `--page`: `card-attend` sets
`--focus-color`, which `focus-ring` reads (12.6:1 on `--ink`).

### Sync footer

One line, centred, at the bottom of a screen: a 7px dot (`--spacing-sync-dot`) and
`type-secondary` text in `--ink-secondary`. State numbers are kept from the previous design
so older references still resolve.

```
STATE  DOT              WORDS                                    FRAME
01     hollow           Saved on this phone                      10-sync-1-saved-on-this-phone
02     hollow           3 held offline                           10-sync-2-held-offline
03     bar              Catching up, 3 of 7                      10-sync-3-catching-up
                        (--progress-track with --ink-secondary
                        fill, radius 2; 48 × 4,
                        --spacing-sync-bar and
                        --spacing-sync-bar-height)
04     filled           Up to date                               10-sync-4-up-to-date
05     three dots       Inés is adding something                 10-sync-7-ines-adding
06     replaces the     a dark card: "These three exist only     10-sync-5-storage-risk,
       footer           on this phone", Save a copy / Not now;   10-sync-6-storage-risk-folded
                        folded, a dark pill "3 exist only on
                        this phone"
07     replaces the     a dark card: "3 can’t reach the others", not drawn; owner,
       footer           the body by reason, the fix, Save a      2026-11-26
                        copy / Not now; folded, a dark pill
                        "3 can’t reach the others". With
                        nothing held: a hollow line, "This
                        phone can’t sync with the group"
--     hollow           No signal · it saves on this phone       06-add-expense-saved-1-tap-add
                        (the moment of saving with no signal)
--     hollow           Waiting for signal to join               04-join-5-waiting-for-signal
```

**Where the state comes from (owner, 2026-12-13).** Every state above comes from the socket
and the session, never from the browser's guess about the network (`navigator.onLine`, the
`online` and `offline` events; ARCHITECTURE §9). The browser's guess is allowed one other
use: as a hint to **retry now**. On `online`, on the page becoming visible and on
`pageshow`, the app asks every sync driver to try again within the first backoff window
instead of waiting out one grown during the outage (ADR-0013). The hint changes nothing on
screen. If the browser is wrong, the footer stays at "Saved on this phone" until a socket
opens. `scripts/check-design.ts` allows the `online` listener in `ledger/reconnect.ts` only,
which reaches the drivers and nothing that renders.

**State 07, refused for good (owner, 2026-11-26).** The server has closed this phone's
connection with a final reason (`unauthorized`, `protocol`, `mismatch`, `revoked`); nothing will retry.
"Held offline" would promise that what is held will go, so it is never said. With records
held it is the storage-risk shape, a dark card (§4 attend rule: they can be lost), never red:

```
REASON        BODY                                                         FIX
unauthorized  The server doesn’t know this phone in Ski house, Jan any     Ask for a new link
              more. What you added is safe on this phone. Ask someone      (OS share sheet)
              for a new invite link: once you join again, it sends.
protocol      This version of Chit is too old for the group’s server.      Update Chit (the
              Update Chit and what you added will send.                    waiting worker, reload)
mismatch      This phone and the server disagree about what was saved.     none
              What you added stays on this phone.
revoked       This phone was removed from Ski house, Jan. What you added    none
              after that stays on this phone and won’t reach the group.
```

`revoked` (owner, 2026-12-04; ADR-0022): another phone of the same member removed this one.
A removed key never syncs again, so it offers no fix. With nothing held the footer line reads
"This phone was removed from the group".

Every reason also offers Save a copy (ADR-0014) and Not now, which folds the card to the
pill for the visit. Joining again through a new invite for the same member sends what the
phone held. On the group list a refused group's count wins the footer.

A hollow dot means something on this phone has not reached the others yet, or nothing
has been tried; filled means up to date. This reading is inferred from the frames, not
stated on the board.

---

## 4. The rules

```
THE ACTION RULE
  A screen has one next money move. Terracotta may mark it
  twice and only twice: once in content, as one contiguous
  region of at most three rows on --terracotta-wash, and once
  as the fill of the control that performs that same move.
  The pair only holds if the button names the same action,
  person and amount as its row: "Pay Theo 18.00" under "You
  owe Theo 18.00"; "I've sent Nkem 22.20" under "Pay Nkem A.
  22.20"; never "Continue". At four rows or more,
  the rows go neutral and one summary row carries the wash
  ("Settle 5 balances", "4 groups need you"). Two regions means
  two next moves, which means two screens.

  The button's amount is the figure on the row it repeats,
  or the sum of the rows when it names several. And that
  figure is what the tap leads you to pay: a row whose tap
  opens the settlement plan shows your payment in the plan
  ("Settle 5 balances 22.20": one payment of 22.20 to Nkem), not
  a sum of balances. A count in the button counts what the
  tap settles, in the row's own words.

  The payee's answer is a money move too: "Yes, it arrived"
  on the payee's confirm card is terracotta (owner,
  2026-11-23). It marks the payee's move, not the money.

  A money move is paying, settling up, saying you've sent,
  and saying it arrived. Adding, saving, joining, choosing a
  version and confirming a form are not money moves; their
  control is the ink-outlined confirm button.

  Terracotta never marks money owed to me. Owed-to-me rows
  are a quiet list: they need the other person, not me.

  Terracotta is a fill and nothing else: never text, never a
  border, never an icon, never a focus ring, never a cursor.

THE ATTEND RULE
  The dark card (--ink fill, cream text) appears where
  something is contested, or where something can be lost.
  Nowhere else. Not for errors, not for warnings, not for
  information, not for anything the app can fix by itself:
  both halves are cases only a person can resolve. Never in
  history: a resolved conflict is not contested, and an app
  that keeps flagging it is holding a grudge on your behalf.

THE REVERSAL RULE
  A person may move a balance against themselves instantly
  and alone. A person may never move one in their own favour,
  or undo something two people agreed, without the other side
  answering. The direction of the change is the permission.
  So there are no confirmation dialogs and nothing asks "are
  you sure": an action happens at once and is undone the same
  way ("Remove", then "Put it back"). A sheet that collects
  input before acting (the reopen request with its optional
  note) is a form, not a confirmation. A request to the other
  side leaves the settlement barrier standing until it is
  answered.

THE REGISTER BOUNDARY
  Bricolage Grotesque for words. Roboto Flex for figures.
  The test: is it an amount of money, a percentage, a digit
  being typed, or a count shown as the value being read? It is
  a figure. Everything else is words, including a number that
  is part of a phrase ("5 people", "Thu 12 Mar", "3 of 7").
  A figure inside a sentence is set as a figure: the face
  changes mid-line (§6).

DATE VS ORDER
  The expense DATE is a human assertion: the user says when
  it happened, it is editable, it is wall-clock, and it is
  written as words ("Today", "Last night", "Thu 12 Mar"). Sync
  ORDER is computed causality: never editable, never shown as
  a clock time, always phrased causally ("while you were
  offline"). No clock time appears anywhere in the app.
  Coarse relative ages ("just now", "invited today", "offline
  for 6 days") are allowed for human facts and in the footer,
  and are never used to order anything. They are different concepts and never share a
  line. A date never resolves a conflict: two people's clocks
  disagree, and the later date is not the truer edit.

CAUSAL SYNC LANGUAGE, AND OFFLINE IS NOT AN ERROR
  Copy about sync says what happened in relation to other
  events ("It reached everyone when your phone found signal",
  "Theo removed it while offline, without seeing Maya's
  change"), never when by a clock. Being offline is a normal
  state: it changes the footer's words and nothing else. No
  network message appears outside the sync footer, the storage
  state and joining.

TABULAR FIGURES EVERYWHERE
  Every digit, in either face, in every component, is tabular.
  Columns of money never shift as values change.

PERSON COLOUR
  A person's colour fills their initials circle and nothing
  else. Colour says who; words say which way the money goes.
```

---

## 5. Assertions

Each is checkable. Cite the number in code review and in commit messages.

```
01  A screen has at most one next money move.
02  Terracotta appears in at most one contiguous content
    region (--terracotta-wash) and on the one control that
    performs the same move (--terracotta fill).
03  That region is at most three rows. At four or more, the
    rows go neutral and one summary row carries the wash.
04  A terracotta control names the same action, person and
    amount as its region ("I've sent Nkem 22.20" for "Pay
    Nkem A. 22.20" qualifies). Its amount is the region's
    figure, or the sum of its rows, and is what the tap leads
    you to pay. Never OK, Continue, Done.
05  Terracotta never marks money owed to me.
06  Terracotta is only a fill: the money-move button (with
    its pressed and hover fills) and the wash. Never text, a
    border, an icon, a focus ring or a cursor.
07  The dark card appears only where something is contested
    or can be lost. Never in history. Never for an error.
08  Direction of money is carried by a word (pay, owe, owes
    you, owed, sent, arrived) or an arrow. Colour may
    reinforce it and is never the only carrier. Figures never
    print + or -.
09  Every numeral is tabular-nums, in both faces, including
    inside buttons and sentences.
10  Register boundary as stated: figures in Roboto Flex,
    words in Bricolage Grotesque.
11  Text floor: >=16px clears 4.5:1 on its surface, <16px
    clears 5.5:1. Placeholders and inactive-control labels
    clear 3:1 instead, under assertion 24.
12  Keyboard focus is a 2px --ink outline (--page inside the
    dark card) 2px outside the control, following its radius. Never terracotta, never
    removed, visible on buttons, rows, chips and keys. A focused text field shows its
    1.5px --ink border instead, and no outline.
13  No box-shadow anywhere. Every radius is a radius token.
14  No red, no green, no error, success or warning colour.
    Offline is not an error state.
15  No clock time anywhere. Sync language is causal. Coarse
    relative ages are allowed for human facts and the footer,
    never to order anything.
16  Expense date and sync order never share a line. A date
    never resolves a conflict.
17  A balance may be moved against oneself alone; in one's
    own favour, or undoing a two-party agreement, only by a
    request the other side answers.
18  The settlement barrier never moves without both parties.
    Late arrivals land after it.
19  Joining a group needs signal exactly once. Nothing else
    requires it, and no network message appears outside the
    sync footer, the storage state and the join screens.
20  Type floor 12px, except initials beside a full name,
    which are aria-hidden. Tap targets at least 44px.
21  No confirmation dialog and no "are you sure". An action
    happens at once; undoing it is another action. A sheet
    that collects input first is a form and is allowed.
22  Leftover cents go one per person, rotating between
    expenses, and the copy names everyone who gets one.
23  A person colour appears only as an initials fill.
24  A placeholder is never the only label: every field has a
    visible label, or its purpose is unmistakable (the amount
    field under its currency). Inactive-control wording is
    never the only place its information appears: what an
    inactive command says is missing is visible on the screen
    itself (an empty field, an unpicked row, an amount still
    to assign).
25  A digit that sits in a column, aligns with another row,
    or changes in place (amounts, counts, dates in lists,
    keys, the sync count) is set in Roboto Flex. Bricolage
    digits appear only in running text, where width does
    not matter (§6).
```

How each is checked:

| # | Check |
|---|---|
| 01–05 | Per-screen review against the action rule. Automated per screen: no move → zero wash and terracotta, by element and by pixel; a move → at most one washed region of at most three contiguous rows, never on money owed to me, and at most one terracotta button, never OK, Continue or Done, whose amount is a washed row's figure or their sum. |
| 06 | `text-terracotta`, `border-terracotta`, `bg-terracotta` do not exist (theme); `move`, `move-wash`, `rule-move-wash` are the only exposure. |
| 07 | Review. Automated per screen, history included: zero solid `--ink` outside the dark card, with text and icons blanked. |
| 08 | Review: greyscale screenshot, direction still reads. |
| 09 | Automated: computed `font-variant-numeric` on every element containing a digit; and every figure keeps its width set as all 1s and as all 8s, with the webfonts loaded and blocked. |
| 10 | `scripts/check-design` bans raw size and family utilities; type utilities bind the face. Review for amounts inside words-face strings. |
| 11 | This file's §1 table, recomputed when a token changes. Playwright samples computed colours against their background, at 3:1 for `--placeholder` text and 4.5 / 5.5 for the rest. |
| 12 | Playwright: Tab goes round every control on every screen and sheet; each stop shows the outline, 2px, `--ink` (`--page` inside the dark card), offset 2px, never the colour behind it. A focused text field: no outline, its box's border `--ink`. |
| 13 | `scripts/check-design` bans `shadow-*` and any `rounded-*` that is not a token. Playwright: no shadow, every radius a token, and no visible element rests below opacity 1 outside `behind-sheet` (§3 Motion, Opacity). |
| 14 | `scripts/check-design` bans hex literals and off-token colour names in app code. |
| 15–16 | Copy review; `scripts/check-design` flags time formatting (`toLocaleTimeString`, `HH:mm`) in app code. Core types make it hard: the fold never sees a wall clock (ARCHITECTURE §7). |
| 17–18 | Enforced in the core, not the UI (ADR-0004). Property-tested. |
| 19 | Playwright offline suite: every flow but join completes with the network off. |
| 20 | Automated: computed font-size ≥ 12px except inside `aria-hidden` initials next to a name; interactive bounding boxes ≥ 44px. |
| 21 | `scripts/check-design` bans `confirm(`, `window.confirm`, `<dialog` and "are you sure" in app code; review. |
| 22 | Unit test of the per-head copy against the core's split (ADR-0016 largest remainder). |
| 23 | `initials-*` is the only exposure of `--person-*`. |
| 25 | Playwright: every element whose own text is only digits, separators or a currency symbol computes to Roboto Flex, on the specimen and every built screen. Review for digits inside a label or date line (`type-figure-plain`). |
| 24 | Playwright: every `input` and `textarea` has an accessible name that is not its `placeholder` (a visible `<label>` or `aria-labelledby` to visible text; the amount field is named by its currency label); `placeholder-quiet` never appears without one. Review per screen: for each inactive command, the missing thing is visible elsewhere on the screen. |

---

## 6. The register boundary, with examples

The test, restated: **an amount of money, a percentage, a digit being typed, or a count
shown as the value being read is a figure, in Roboto Flex. Everything else is words, in
Bricolage Grotesque.**

**Where digits go (owner, 2026-11-23; assertion 25).** Any digit that sits in a column,
aligns with another row, or changes in place (amounts, counts, dates in lists, keys, the
sync count) is set in Roboto Flex. Bricolage digits appear only in running text, where
their width does not matter. Inside a words-face label, row line or date, the digits
alone take `type-figure-plain` (figures face, the line's own size and weight); money
inside a sentence keeps `type-figure-inline` (ruling 1). This replaced checking Bricolage's
own digit widths: in Linux Chromium its tabular digits set up to a pixel apart at
12–24px, though every tabular advance in the file is equal.

| Text | Face | Why |
|---|---|---|
| `Theo B.`, `Inés R.`, `You` | Bricolage | a name |
| `Ski house, Jan`, `Fondue night` | Bricolage | a title; an expense is named, like a person |
| `Settle up`, `Pay Theo`, `Add`, `Continue as Ade` | Bricolage | a button label |
| `18.00` inside `Pay Theo 18.00` | Roboto Flex `type-figure-button` | money inside a button |
| `128.40`, `22.20`, `0.00` as a hero or row value | Roboto Flex | money that is the value |
| `€`, `Fr` beside a figure | Roboto Flex symbol | part of the figure |
| `EUR`, `CHF` in the currency chip and rows | Roboto Flex | a currency code, as the frames set it |
| `1` `2` … `0` `.` on the keypad | Roboto Flex `type-keypad` | digits being typed |
| `20` `%` in a percentage field | Roboto Flex | a percentage |
| `4.72` and `0.02` in "4.72 each. The extra 0.02 will be added to…" | Roboto Flex inline | money inside a sentence |
| `4` and `11` in "4 payments settle the whole house, instead of 11" | Roboto Flex inline | counts that are the value being compared |
| `+5` on an overflow circle | Roboto Flex | a count shown as the value |
| `5` and `4` in `5 people`, `Settle 5 balances`, `4 groups need you` | Roboto Flex `type-figure-plain` | a count in a label or row changes in place (assertion 25); the words stay Bricolage |
| `23` in `Sat 23 Jan` on a row, in Recent or history | Roboto Flex `type-figure-plain` | a date in a list aligns with the rows around it (assertion 25) |
| `3`, `7` in `3 held offline`, `Catching up, 3 of 7` | Roboto Flex `type-figure-plain` | the sync count changes in place (assertion 25) |
| `chit.ilerioluwa.com/j#…`, an invite link | Bricolage `type-body`, zero tracking, breaking anywhere | a machine string, never cut; the frames' Roboto Flex set it too tight (owner, 2026-11-26) |
| `chit.ilerioluwa.com/m#…`, a move link | Bricolage `type-body`, zero tracking, one line cut in the middle: start…end | the exception for links (owner, 2026-12-12): a move link holds one invite per group, about 550 characters at nine groups, and shown whole it would run to a dozen lines. Its ends tell two links apart; Copy and Share always send it whole |
| `1` … `31` in the WHEN calendar, `2026` under a month | Roboto Flex | a grid of digits to pick from |
| `You owe`, `Recent`, `Your move`, `Needs you` | Bricolage `type-section-label` | section label |
| `people`, `so far`, `Settle … balances`, `groups need you` | Bricolage | the words of a phrase; its digits are above |
| `Thu`, `Mar`, `Today`, `Yesterday`, `Feb` | Bricolage | a date's words; in a list its digits are figures |
| `held offline`, `Catching up, … of …`, `Up to date` | Bricolage `type-secondary` | sync line; its digits are figures |
| `Owes you`, `Inés paid`, `No phone yet` | Bricolage `type-secondary` | second line of a row |
| `T`, `P`, `Y` in an initials circle | Bricolage 600 | a name, abbreviated |
| "Maya and Theo both changed it while offline…" | Bricolage `type-body` or `type-secondary` | prose |

Rulings for the arguments that will come up:

1. **Money inside a sentence is a figure.** The face changes mid-line, as in the per-head
   line on `06-add-expense-typing`. This reverses the previous design's ruling (a number
   inside a sentence stayed in the sentence's face), because the frames do it and the
   board's "Inline figure" role exists for it.
2. **Money that is the value of a row is a figure,** even in a dense list.
3. **A count's digits are figures; its words are words** (assertion 25, replacing "a count
   is words unless it is the value being read"). In "Settle 5 balances" the `5` is
   `type-figure-plain`. A count inside a prose sentence stays Bricolage.
4. **Dates are words, their digits in a list are figures** (assertion 25). Calendar digits
   are figures because they are picked, like keys. A date inside prose stays Bricolage.
5. **Initials are words**; the `+N` beside them is a figure.
6. **If it is not in this table and the test does not settle it, stop and ask.**

**Known frames that break ruling 1 or 2**, where money is baked into a words-face string.
The rule wins; build the amount as a figure:

- "You owe 22.20 · one payment settles it" (`02-groups-list-default`)
- "One payment of 22.20 to Nkem clears all five" (every frame with `Settle 5 debts`)
- "These six owe you 88.34 in total. Overall you're owed 15.58." (`06-add-expense-saved-2-back-on-balance`, `07-expense-1-balance-tap-expense`)
- "Split 42.50", "Who paid 42.50?" (sheet titles in `06`)
- "You changed the amount from 42.50 to 46.00…" (`07-expense-4`, `-5`, `-6`)
- "Maya changed it to 150.00 … count it as 120.00…" (contested cards in `05`, `08`)
- "Boat · 120.00", "Your share is 50.00" (`08-merged-no-clash`)
- "152.20" totals and "Owed and owing both come to 152.20" (`09-settle-audit-2-every-position`)
- Every claim, settle and reopen sentence with an amount in `09` ("Ade says they sent you 22.20", "22.20 on its way to Nkem" …)

---

## 7. The five failure modes

What each looks like when it happens.

```
1  TERRACOTTA BECOMES "PRIMARY BUTTON".
   The moment a Button component takes variant="primary"
   and paints it terracotta, Add, Save and Join turn
   terracotta and the money signal is dead. Terracotta is
   a state of the screen, not a style of the button.
   Testable: a screen with no money move renders zero
   terracotta pixels.

2  THE DARK CARD BECOMES THE ALERT CARD.
   It is the only loud surface, so it will be reached for
   whenever something feels important: an error, a tip,
   "you're offline", a new feature. Each use teaches people
   that the dark card means "notice this" instead of "this
   is contested or could be lost". After three, a real
   conflict reads as noise.

3  A TOAST FOR NETWORK FAILURE.
   Some HTTP layer ships its own error UI, or a sentence
   about signal appears in content, and offline becomes an
   error again: the one thing this design exists to
   prevent. Sync failures change the footer's words and
   nothing else.

4  FIGURES DRIFT.
   An amount set in the words face, a fallback without
   uniform digits, or proportional figures switched on, and
   every column jitters as balances update. Roboto Flex's
   uniform digits are the reason it was chosen; one
   component outside the type utilities undoes it. Test with
   the webfont blocked.

5  A UI KIT'S DEFAULTS.
   A soft shadow under the cards, a blue focus ring, a
   rounded-lg that is not on the radius scale, an iOS switch
   in an accent colour, an icon on every row, person colours
   leaking onto rows and buttons. Any one turns the kitchen
   table back into generic software. No shadow, an ink ring,
   the radius scale and colour only on initials are
   load-bearing, not taste.
```

What you will actually see in a diff or on a screen:

| # | In a diff | On screen |
|---|---|---|
| 1 | `variant="primary"`, `<Button primary>`, `move` inside a shared button component | "Add the first expense" or "Save" in terracotta; terracotta on a screen where you owe nothing |
| 2 | `card-attend` in an error boundary, an empty state, an info note | A dark card that is neither a conflict nor the storage warning |
| 3 | `toast(`, `onError: show…`, an error boundary with a colour, "signal" in screen copy | A banner or sentence mentioning network, failed, retry, error, signal |
| 4 | `font-family` set locally; `system-ui` in a stack; `font-variant-numeric: proportional-nums`; an amount inside a `type-body` string | Decimal points move sideways when a balance changes |
| 5 | `shadow-*`, `ring-*`, `rounded-[…]`, `rounded-full`, an icon import on every row, `initials-*` on something that is not a circle | A glow, a blue ring, odd corners, colourful rows |

---

## 8. Fonts

```
BRICOLAGE GROTESQUE   Mathieu Triay (Atelier Triay)
  Licence             SIL Open Font License 1.1
                      (google/fonts ofl/bricolagegrotesque: METADATA
                      license "OFL"; OFL.txt "Copyright 2022 The
                      Bricolage Grotesque Project Authors")
  Variable            opsz 12–96, wdth 75–100, wght 200–800
  Used for            every word

ROBOTO FLEX           Font Bureau: David Berlow, Santiago Orozco,
                      Irene Vlachou, Ilya Ruderman, Yury
                      Ostromentsky, Mikhail Strukov
  Licence             SIL Open Font License 1.1
                      (google/fonts ofl/robotoflex: METADATA
                      license "OFL"; OFL.txt "Copyright 2017 The
                      Roboto Flex Project Authors")
  Variable            opsz 8–144, wdth 25–151, wght 100–1000,
                      slnt −10–0, GRAD −200–150, and the
                      parametric axes XOPQ, XTRA, YOPQ, YTAS,
                      YTDE, YTFI, YTLC, YTUC
  Used for            every figure
```

Both licences verified 2026-11-23 against the `google/fonts` repository.

**Self-host both.** A font CDN in an offline-first PWA is a contradiction. Ship woff2 with
the app shell, in the service worker precache, so a cold offline start renders in the
real faces. OFL 1.1 requires the licence to travel with the fonts: keep each `OFL.txt`
beside its woff2.

**Subset before shipping, and report the size.** Roboto Flex with all thirteen axes is
large. Instance it to the axes used (`wght`, `opsz`) and subset to the characters used, then state the woff2 sizes in the commit, as
for any dependency. Bricolage likewise (`wght`, `opsz`).

**Fallback stacks, chosen for uniform digits:**

```
font-family: "Bricolage Grotesque", "Helvetica Neue", Helvetica, Arial, sans-serif;
font-family: "Roboto Flex", "Helvetica Neue", Helvetica, Arial, sans-serif;
```

Helvetica Neue, Helvetica and Arial set lining figures of uniform width by default, and
`tabular-nums` on `:root` asks for them where a face makes it optional. Both stacks use
the same fallbacks, so a page with both webfonts blocked still has one consistent digit
width. The figures stack is no longer monospace: the move from Spline Sans Mono to a
proportional face with uniform digits is deliberate (ADR-0020).

Consequences a developer must honour:

- Never append `system-ui`, `-apple-system` or `BlinkMacSystemFont` to either stack.
  San Francisco's default figures are proportional; that is how you get jitter on the one
  device you did not test.
- **Kerning off in fallback** (carried, decided 2026-11-21). Arial and Liberation Sans kern
  `1` against `1`, so `11.00` sets narrower than `18.00` even with `tabular-nums`. When
  either woff2 fails to load, the app sets `font-kerning: none` on the root.
- Do not set `font-variant-numeric: proportional-nums` anywhere.

**Roboto Flex figures must be checked in a browser before anything is built on them.**
The token board says its digits are uniform width by default. The font's published
metadata says nothing about figure widths or a `tnum` feature, so that claim is
unverified here. In Chromium and WebKit, at every figure role (17, 22, 24, 32, 48, 60, 68)
and at both weights used (400–600), check that `1111.11` and `8888.88` measure the same
width with `tabular-nums` on and off; that automatic optical sizing (`opsz` follows size)
does not change digit widths within one size; and that the result holds in the subset
woff2, not only the full font. Bricolage digits are not checked: under assertion 25 they
appear only in running text, where width does not matter.
Record the result in the commit that adds the fonts.

---

## 9. Screen index

The frames live in `design-reference/chit-design.pen` on two boards, "Chit — Kitchen
Table, final · part 1" and "… part 2", and export as `design-reference/<frame>.png`.
`design-reference/chit-flows.md` lists every frame in flow order and the rules they
follow. The other boards in the `.pen` (Directions 1–8, 02+, 03+, 03++) are the
exploration that led here (ADR-0020); nothing is built from them.

**How to read a design question:** `chit-flows.md` first, for the flow and what is
tapped; then the `.pen` file as text (it is JSON) for exact labels and structure; then the
PNG for how it looks. Never pixel-match, never sample a colour from a PNG. Every
PNG was exported again on 2026-12-17, after the app was renamed. The app icon drawn in
`14-install-*` still shows the old initial, in the `.pen` file too; the built icon is right (§10.30).

A hollow ring on a frame (a node named "Tap") marks what is tapped to reach the next frame.
It is an annotation, not UI.

| Flow | Frames | What it is for | Known wrong or invented |
|---|---|---|---|
| 01 First run | `01-first-run-name-empty`, `-filled` | One question: what people call you. Inactive command names what is missing | Field text 18px (not a token); "Chit" wordmark at 15/600 `--ink-secondary` has no role; the keyboard is the OS |
| 02 Groups | `02-groups-list-default`, `-empty`, `-four-need-you-1-collapsed`, `-2-expanded`, `-3-opens-ski-house` | Which groups need me (wash rows), what is contested (dark card), what ticks along, what is settled (one folded row). The four-group cap: expanded, only the summary row keeps the wash | Figures at 20 and 24 (not tokens); Lisbon is contested and I owe Theo there, yet it shows only as the dark card (§10.19); "I have an invite link" leads nowhere drawn (§10.3) |
| 03 Create group | `03-create-group-empty` → `-missing-people` → `-adding-people` → `-editing-name` → `-ready`; `-currency` | Offline creation, names before phones, names editable in place, currency on a sheet. A group needs at least one person besides you | The second "Cancel" in the top bar is an invisible spacer: do not build it; currency suggestion reasons ("Common for ski trips you've logged") are invented copy that need history the app does not keep |
| 04 Invite, edit name, join | `04-invite-1` … `-6`; `04-edit-name-1` … `-3`; `04-join-1` … `-7` | Where an invite is issued (People, person sheet, share), renaming someone before they join, joining under a chosen name, waiting with no signal, an expired link, the line others see when a phone joins ("…joined from Priya's invite while you were away") | `04-invite-4-share-link` draws its own app grid; build the OS share sheet with a copy-link fallback instead (§10.5); its note "stops working once Theo has joined" is false (a link works until it expires and a second phone may join through it, ADR-0019); `04-invite-5-message-compose` is the OS messaging app; "Theo's phone" pills are annotations; `04-join-1` presents the expense count as current (§10.15); "Not Theo?" and "Ask Priya for a new link" lead nowhere drawn (§10.3); who may rename another member (§10.6) |
| 05 Balance | `05-balance-four-people`, `-four-people-conflict`, `-nine-people-settle-5-debts`, `-nine-people-expanded`, `-no-expenses`; `05-history-1`, `-2`; `05-settle-1`, `-2` | **The balance screen.** Hero total, your move as wash rows, owed-to-you as a quiet list, Recent, actions, footer. Nine people: the summary row and its expansion. Group history by expense date. Entry to the plan | Button amounts in `-expanded` (see "Settle N debts" below); money inside words-face strings (§6); `05-settle-2-plan` has no footer (§10.12); empty-state title 26px (not a token) |
| 06 Add expense | form states `06-add-expense-empty`, `-typing`, `-pick-who-shared`, `-ready`, `-extra-cents-several`, `-several-payers`, `-other-currency`; sheets `-split-equally`, `-exact-left-to-assign`, `-percentage`, `-sheet-currency`, `-sheet-when`, `-sheet-paid-by`, `-sheet-several-payers`; `-saved-1`, `-saved-2` | Keypad up, amount first, defaults pre-answered, the per-head line naming everyone who gets a cent, every sheet the form opens, several payers, saving offline and landing on the balance | "Split 42.50", "Who paid 42.50?" set money in the words face (§6). "Assign 4.50 more to finish" is drawn on `--field`, not `--inactive`; its bar uses `--key-pressed`, not `--progress-track`. Button amount in `-saved-2` (see below). The currency chip and rate line belong to multi-currency work, not equal split |
| 07 Expense detail | `07-expense-1` … `-6` | Detail with causal "What happened"; edit with "Was 42.50"; **remove is immediate and "Put it back" undoes it**: no confirmation | Amounts inside history sentences (§6); button amount in `-1` (same screen as `06-…-saved-2`) |
| 08 Conflict | `08-conflict-1`, `-2`, `-3`; `08-merged-no-clash`, `08-not-counted-unknown-person` | Two versions at equal weight, buttons that name their outcome, the resolution with no dark card after; the merge receipt; an expense that counts for nothing and why. There is no foreign-currency case: an expense is never saved without a rate | "Pick who Rui is" is not in v1: build only "Add Rui to the group" (§10.7) |
| 09 Settle | `09-settle-1-action-view`, `09-settle-audit-1`, `-2`, `09-settle-nothing-to-simplify`; `09-settle-2`, `-3`, `-4`; `09-never-arrived-1` … `-4`; `09-reopen-1` … `-6b` | The plan (your move, the others, the count), every position, a claim on both phones (the payee's "Yes, it arrived" is terracotta, confirmed), the barrier in history, money that never arrived and putting it back, asking to reopen (a form with an optional note, not a confirmation) and both answers | Money inside words-face strings (§6); "You can take the request back" leads nowhere drawn (§10.3); the late arrival is drawn only on the v3 board (§10.18) |
| 10 Sync footer | `10-sync-1` … `-7` | The footer states in context (§3 Sync footer), the storage warning and its folded form | The three graded dots for presence (§10.21) |
| 11 Interaction states | `11-interaction-states` | Default, pressed, hover, focus, inactive for every control type (§3 States) | Ring drawn 3px out (§3 Focus) |
| 11 Long text | `11-long-text` | How long names, group names, button labels, cent sentences and totals behave (§3 Long content) | — |
| 12 Wide | `12-wide-balance-laptop` | Above phone width: one centred 480px column on `--page`, a top bar with a breadcrumb | — |
| 13 Tokens | `13-tokens` | **The specification** for §1–§3 | Still shows `--ink-secondary` as `#526057` (§1); labels `$placeholder` `#8A968D`, though the variable and the swatch are `#738177` |

**Placeholder colour in the exports.** `$placeholder` in the `.pen` file is `#738177`, the
same as `--placeholder`, and the exported PNGs show it (re-exported 2026-11-23).
`--ink-secondary` is not a variable in the file, so the PNGs still show `#526057` for it.

**"Settle N debts" buttons.** Every terracotta button's amount was checked against the row
or rows it repeats and against the payment its tap leads to. The frames' "Settle N debts" is
built as "Settle N balances" (owner, 2026-12-07): the count includes people who owe you
(§10.34).

| Frame | Row(s) | Button | Payment the tap leads to | Verdict |
|---|---|---|---|---|
| `05-balance-nine-people-settle-5-debts` and every frame with the same row (`02-…-3-opens-ski-house`, `04-invite-1`, `05-settle-1`, `09-never-arrived-4`, `09-reopen-6a`, `10-sync-1` … `-7`, `12-wide`) | "Settle 5 debts", 22.20 | Settle 5 debts 22.20 | Pay Nkem 22.20 | Amount matches the row and the payment. The 22.20 is your net position, which here is the plan payment. "5 debts" counts five balances, three of which (Inés, Maya, Jonas) are people who owe you (see `-expanded`); the plan's own copy calls them "your five balances" |
| `05-balance-nine-people-expanded` | You owe Theo 18.00, Priya 64.20 | Settle 2 debts 82.20 | Pay Nkem 22.20 | **Mismatch.** The sum of the rows is not what you will pay. The same group shows "Settle 5 debts 22.20" when collapsed |
| `06-add-expense-saved-2-back-on-balance`, `07-expense-1-balance-tap-expense` | You owe Priya 59.48, Theo 13.28 | Settle 2 debts 72.76 | Not drawn; you are owed 15.58 overall, so the plan would not have you pay 72.76 | **Mismatch** |
| `05-balance-four-people` (and `-conflict`, `05-history-1`, `08-conflict-1`) | You owe Theo 18.00 | Pay Theo 18.00 | Pay Theo 18.00 | Matches |
| `09-settle-1-action-view`, `-audit-1`, `05-settle-2-plan` | Pay Nkem A. 22.20 | I've sent Nkem 22.20 | — | Matches (assertion 04) |
| `09-settle-nothing-to-simplify` | Pay Maya O. 12.40 | I've sent Maya 12.40 | — | Matches |
| `11-long-text` | You owe Anna-Katharina 1,284.50 | Settle 12 debts 1,284.50 | — | Illustrates layout only; one row against "12 debts" |

The rule is in §4 and assertion 04: the amount is the row's figure, and that is what the
tap leads you to pay. When a group has pairwise rows *and* a plan that pays someone else,
what the rows and the button should say is open (§10.34).

### Old screen numbers

The previous design numbered its screens. ADRs, which are never rewritten, still cite
them. Where each now lives:

| Old | Was | Now |
|---|---|---|
| 01 | Add expense, equal split | `06-add-expense-*` form states |
| 02 | Add expense, exact amounts | `06-add-expense-exact-left-to-assign`, `-percentage` |
| 03 | Balance | `05-balance-four-people` |
| 04 | Group list | `02-groups-*` |
| 05 | Expense detail | `07-expense-2-detail` … `-6` |
| 06 | Two versions of one expense | `08-conflict-2-decision` |
| 07 | Caught up, nothing to resolve | `08-merged-no-clash` |
| 08 | Settlement plan, action view | `09-settle-1-action-view` |
| 09 | Settlement plan, nothing simplifies | `09-settle-nothing-to-simplify` |
| 10 | Audit view | `09-settle-audit-2-every-position` |
| 11 | A claim, both sides | `09-settle-2-claim-payer`, `09-settle-3-claim-payee` |
| 12 | Confirmed, and a late arrival | `09-settle-4-confirmed-history`; late arrival not drawn (§10.18) |
| 13 | The money isn't there | `09-never-arrived-*` |
| 14 | The reversal rule | `09-reopen-*` |
| 15 | The sync sheet | `10-sync-1` … `-4`, `-7` (footer only; the sheet is gone) |
| 16 | Storage under pressure | `10-sync-5`, `-6` |
| 17 | Nine people | `05-balance-nine-people-*` |
| 18 | The action threshold | `05-balance-nine-people-settle-5-debts`, `02-groups-four-need-you-*` |
| 19 | Create a group | `03-create-group-*` |
| 20 | Join a group | `04-join-*` |
| 21 | Empty states | `02-groups-empty`, `05-balance-no-expenses`; all-square not drawn (§10.17) |
| 22 | First run | `01-first-run-*` |
| — | Focus specimen | `11-interaction-states` |

Frame-wide disagreements, in every case the system wins:

- Every phone frame draws an OS status bar ("9:41"), and some draw the OS keyboard or
  messaging app. The app draws none of them.
- Frames named `Phone note` ("Theo's phone", "Nkem's phone") label whose phone it is.
- Some frames are hug-height and run longer than a phone; where the actions sit on a real
  screen is §10.25.
- Rendered PNG colours are not the tokens. Use the tokens.

---

## 10. What is not specified

The design does not answer these. Each needs a decision during the build. **A decision
made here is a local choice, not a rule.** Record it in the task's commit and, if it will
recur, raise it with the owner so it can be added to this file deliberately. Do not
promote a pattern to a rule by repeating it.

For each: what is missing, and the principle that should guide the choice.

### Structure

1. **Signal colour belongs to the screen.** No component may own terracotta or the dark
   card. The one place per screen that knows the obligation passes it down. Principle:
   failure modes 1 and 2.
2. **Renaming a group.** Not drawn. (Who is in it is now `04-invite-2-people-list`;
   leaving or removing a member is not in v1.) Principle: edit in place on the group
   header, as names are edited in place on `03`.
3. **Destinations of drawn links.** Not drawn: "I have an invite link" (`02-groups-empty`),
   "Not Theo?" (`04-join-7`), "Ask Priya for a new link" and "Start my own group instead"
   (`04-join-6`), "You can take the request back" (`09-reopen-4-pending`), "Save a copy"
   (`10-sync-5`, ADR-0014 export). Principle: if the target is out of v1 scope, omit the
   link rather than stub it; ask before omitting any of these, since each frame implies it
   works. **Decided (owner, 2026-11-26):** "I have an invite link" opens a screen with one
   field to paste the link into (an app on the home screen does not receive links; they
   open in the browser). "Not Theo?" opens a sheet that says plainly the phone stays in
   the group as Theo, since a phone cannot be removed yet, and offers "Invite Theo again".
   **Amended (owner, 2026-12-04; ADR-0022):** on Theo's own phone, "Not you?" offers
   "Remove that phone", with the short undo (§10.36). Anyone else's sheet says only Theo can
   remove it and keeps "Invite Theo again". Theo's own person sheet lists his phones, and
   "Remove" stands beside each one except this phone. A person sheet with a link nobody has
   used offers "Cancel this link", also with the short undo, and someone who has joined
   gets "Invite another phone". Opening a cancelled link says so (owner, 2026-12-05):
   `04-join-6`'s layout without the calendar icon, "This invite was cancelled", "This link
   was cancelled. Ask Priya for a new one; …" and "Ask Priya for a new link".
   "Ask Priya for a new link" opens the OS share sheet with a message to Priya, as invites
   do (§10.5); "Start my own group instead" opens a new group.
4. **Icons. Decided 2026-11-23 (owner).** Allowed: exactly the icons the frames use, copied
   into the repo as inline SVG components (from Lucide, ISC licence). No icon package as a
   dependency. A new icon needs the owner's approval. The set: chevron-left, chevron-right,
   chevron-down, chevron-up, check, plus, pencil, arrow-right, arrow-right-left, arrow-up,
   split, users, user-plus, search, delete (the keypad key), link, message-circle, send,
   mail, share, receipt, archive, git-merge, undo-2, rotate-ccw, hourglass, calendar-x,
   circle-slash, smartphone, wifi-off. (signal, wifi and battery-full belong to the OS
   status bar and are not built.) Each is `currentColor`, sized to the text beside it.

5. **Invite share. Decided 2026-11-23 (owner).** The OS share sheet (Web Share API) with a
   "Copy link" fallback where it is unavailable. Not the app-target grid drawn on
   `04-invite-4-share-link`.

6. **Renaming another member.** `04-edit-name` lets Ade rename Theo before Theo joins, and
   Theo can rename themself on joining (`04-join-2`). Who may rename whom, and after
   joining, is not stated. Principle: ADR-0007; anyone may name a member with no phone
   yet; once a member has a phone, only that member.
7. **An unknown name on an expense. Decided 2026-11-23 (owner).** "Pick who Rui is" (mapping
   a typed name to an existing member) is not in v1. `08-not-counted-unknown-person` offers
   only "Add Rui to the group". **Amended (owner, 2026-12-07):** not that either. The record
   names the person by id alone, with no name to add them under, and only another client can
   write one (the app refuses it, and causal closure, invariant I17, rules out the frame's
   "reached the group before Rui was added"). The detail explains, in a quiet card, that it
   counts for nothing because it is split with, or paid by, someone who isn't in this group,
   and Edit stays, so they can be taken out.

8. **WHEN's value. Answered by the frames (2026-11-23).** The row always shows what the date
   sheet offers: Today, Yesterday, or a date. "Last night" is gone.

9. **Circle toggle or checkbox.** Who shared uses a circle (`--radius-toggle`), who paid uses
   a checkbox (`--radius-check`). The board lists both without saying when. Principle,
   inferred: circle where everyone starts included, checkbox where people opt in.

### States

10. **Loading.** Skeletons, shimmer and spinners are banned. The data is local. Principle:
    before storage opens, render `--page` and nothing else.
11. **Real failures.** Drawn: an expired invite (`04-join-6`), an expense that counts for
    nothing (`08-not-counted-*`). Not drawn: a full disk, a malformed link. Principle: one
    `type-body` sentence where the result would have appeared; the dark card only if
    something can be lost.
12. **Footer precedence, and where the footer shows.** Several states can be true at once.
    **Decided (owner, 2026-12-12):** 07 above all, then 06, 03, 02, 05, 04, 01. 05 shows on
    a group's screens only, not on the group list. The frames show the footer on groups,
    balance, add expense, detail and history, and not on the plan, People, sheets or join
    after the first screen. Principle: the footer shows on every screen that shows group
    money.
13. **Conflicts beyond the drawn case.** `08-conflict-2` shows change-versus-remove on an
    amount. Three versions, split against split, or a clash on the description are not
    drawn. Principle: same geometry, one card per version, equal size, equal wording,
    buttons that name their outcome.
14. **Foreign currency after it counts.** An expense is never saved without a rate, so there
    is no uncounted foreign-currency state (the frame was removed). Drawn: entering it
    (`06-add-expense-other-currency`, "About €47.95 at today's rate, fixed when you add
    it"). Not drawn: a foreign expense on detail and in lists; entering a rate by hand when
    none is cached. Principle: the group-currency figure is the value; the original amount
    and rate are a `type-secondary` line under it. **Decided (owner, 2026-12-11):** a
    fetched rate is a suggestion that fills a field the person can change, and the screen
    says how old it is ("at today's rate", "at the rate from 3 days ago"). The currency
    sheet suggests the group's currency and the currencies used in this group, with no home
    currency and no "last week".

15. **Join preview data.** `04-join-1` and the invite message say "4 expenses are already
    waiting" before the phone has reached the group. That can only come from the invite
    link (ADR-0007) and may be stale. Principle: say it as of the invite ("when Priya
    invited you"), or omit it; never as current.
16. **An uncounted expense in lists.** Its detail is drawn (`08-not-counted-*`). How it shows
    in Recent, history and the group list is not. Principle: a `type-secondary` second line
    saying it does not count yet; no signal colour unless someone can act on it.
17. **An all-square group.** Nobody owes anybody. Not on the final boards; drawn only on the
    v3 board ("Direction 03++ — Kitchen Table, v3", frame "All square", "Everyone is
    square"). Principle: follow that frame in the final tokens; hero at `0.00`, Add as the
    only action (confirm style), no terracotta.

18. **A late arrival after a settlement.** An expense written before a confirm and synced
    after it (ADR-0004). Not on the final boards; drawn only on the v3 board (frame "Late
    arrival": a "Next round" section above the settlement). History groups by expense date
    (`05-history-2`) while the barrier is causal (`09-settle-4`). Principle: assertion 18;
    it lands after the barrier, with a causal sentence, whatever its date; follow the v3
    frame in the final tokens.

19. **Contested and owing, on the group list.** In `02-groups-list-default` Lisbon is
    contested and appears only as the dark card, though I owe Theo there. Principle,
    carried: one signal per group; the dark card wins; the owed amount appears on the
    group's own screen. **Decided (owner, 2026-12-07):** the card's "Choose a version" opens
    that expense's decision screen when the group has one contested expense, and the group
    (one dark card per expense) when it has several.
20. **The expanded summary row. Answered by the frames (2026-11-23).** Only the summary row
    keeps the wash; the group rows beneath it are plain (`02-groups-four-need-you-2-expanded`).

21. **Presence.** "Inés is adding something" with three dots at full, 60% and 30%. Pulsing
    dots are banned (§3 Motion) and dimming at rest is banned (§3 Motion, Opacity). Principle: three
    static dots in `--ink-secondary`, or none.
    **Decided (owner, 2026-12-12):** three static dots; the first person's face at 18px
    (`--spacing-initials-footer`). Two people: "Inés and Theo are adding something"; more:
    "Inés and 2 others are adding something". Only the new-expense form counts as adding;
    editing does not. **Replaced in part (owner, 2026-12-17; ADR-0025):** the three dots move
    in a slow wave (§3 Motion 9), still at full strength; under reduced motion they are still.

### Layout

22. **Between phone and laptop.** `12-wide` shows 1440px: a 480px column and a breadcrumb top
    bar. Where the phone layout gives way to the top bar is not given. Principle: one
    centred column, never a second pane. **Decided (owner, 2026-11-25):** at 768px
    (§3 Width). Only the balance's trail is drawn; the others are the owner's.
23. **Copy that differs between frames.** Known: "Owes you" and "owes you" (`06-saved-2`).
    Principle: ask. Words are design here. **Decided (owner, 2026-11-23):** a count of
    people reads "N so far" in the create-group form, while the group is being made, and
    "N people" everywhere else.
24. **Long content. Answered by `11-long-text` (2026-11-23):** §3 Long content.

25. **Scrolling and where the actions sit.** Frames are drawn at full height with the actions
    at the end of the content. Principle: the next move is always on screen, so the
    actions row is fixed above the footer when the content scrolls.
26. **Small viewports, landscape, text scaling.** Principle: portrait-first; content scrolls;
    nothing overlaps; the 12px floor and 44px targets hold; with the keypad up, the
    per-head line stays above it.
27. **Number formatting.** Drawn: the symbol beside the figure, smaller and in
    `--ink-secondary` (`€ 128.40`, `Fr 45.02`); a foreign amount in a button by code
    ("Add CHF 45.02"); thousands grouped with a comma (`1,284.50`, `11-long-text`). Not
    drawn: the decimal mark and grouping by locale, currencies with no minor unit.
    Principle: follow the frames' form; assertion 08 forbids signs.

### System

28. **Token gaps.** Listed so they are closed on purpose:
    - No token for text on terracotta; `--on-terracotta` aliases `--surface` (§1).
    - Initials text `#1F1D1A` is defined in the person-colour note, not the colour table.
    - Initials at 40% of the circle fall below 12px under a 30px circle; the board now says
      "never under 12px" and the owner exempts initials beside a full name (assertion 20).
      Header circles are 30 (`--spacing-initials-header`).
    - How a member gets a person colour, and what happens past nine members.
    - Spacing used in frames but not on the board: 2 (between a row's two lines), 22
      (between sections on the group list), 5 and 7 (small gaps).
    - ~~The sync dot is 7px; no token.~~ Closed 2026-11-25 (owner): `--spacing-sync-dot`,
      and the catching-up bar's 48 × 4 as `--spacing-sync-bar`, `--spacing-sync-bar-height`.
    - ~~Focus inside the dark card.~~ Closed 2026-11-23 (owner): the ring is `--page` there (§3 Focus).
    - Off-scale type sizes in frames (§2).
29. **Ages and times in copy. Decided 2026-11-23 (owner).** No clock times anywhere. Coarse
    relative ages ("just now", "invited today", "offline for 6 days") are allowed for human
    facts and the footer, never used to order anything (§4, assertion 15). "Nothing new
    this week" on the group list is such an age.

30. **App icon, splash screen, manifest colours.** Principle: `--page` background, the word
    "Chit" in Bricolage 600 `--ink`. No illustration.
31. **Forced colours, dark OS theme, reduced transparency.** Light-only is decided
    (ADR-0020). Principle: `color-scheme: light`; do not respond to `prefers-color-scheme:
    dark`; do not fight `forced-colors`; under `prefers-reduced-transparency` the screen
    behind a sheet is hidden rather than dimmed.
32. **Screen transitions.** Only sheets, the summary row and a new Recent row animate.
    Principle: everything else cuts. **Replaced (owner, 2026-12-17; ADR-0025):** choosing a
    version, opening a group or an expense, and saying you've sent a payment carry one or two
    elements across (§3 Motion 3, 5, 11).
    Every other screen change still cuts.
33. **Haptics and sound.** None.
34. **Pairwise rows and a plan payment to someone else.** The rule (§4, assertion 04) says a
    button's amount is what its tap leads you to pay. In `05-balance-nine-people-expanded`
    the washed rows are what you owe Theo and Priya (82.20) while the plan has you pay
    Nkem 22.20; in `06-add-expense-saved-2` you owe Priya and Theo 72.76 but are owed 15.58
    overall. What the rows, the count and the button say in that case is not decided.
    Principle: the button names the payment you will make; the rows can stay pairwise
    (ADR-0005), with the button leading to the plan. **Decided (owner, 2026-12-07;
    ADR-0005 amendment):** "my move" is what the settlement plan asks of me. If the plan has
    me paying someone, that payment is the one terracotta region ("Pay Nkem A. 22.20") and
    the button repeats it. My direct debts ("You owe Theo") still show, as plain rows with
    no signal. If the plan asks nothing of me, nothing is terracotta. Rows always show
    direct balances; they no longer switch once a plan payment exists. **The count reads
    "Settle N balances" (owner, 2026-12-07)**, singular "Settle 1 balance", on the summary
    row and its button: N counts everyone I have a direct balance with, including people
    who owe me, so "debts" was wrong. **Replaced (owner, 2026-12-11; ADR-0005
    amendment):** the rows are the settlement plan's payments, not direct balances. Once
    everyone had paid as the plan said, direct rows still showed people owing each other.
    Now my rows read "You pay Nkem 22.20" (my moves, washed as before: up to three rows,
    then one summary row) or "Inés pays you 35.00" (under "Owe you", quiet). "Settle N
    balances" counts my payments in the plan. When every net is zero, no row shows a debt
    anywhere and the group reads as square, on the balance, the group list and the person
    sheet. Direct balances are on the every-position screen (`09-settle-audit-2`).
35. **A payment that may have been written twice. Not yet drawn (owner, 2026-11-25).**
    The payee can record money received, and a payer's claim of the same amount written
    without seeing it may be the same money (ADR-0004, second amendment). Two things are
    missing. The held claim on the payer's phone: it shows as waiting on that question,
    never plainly "on its way". The question itself: a screen asking "same payment" or
    "two payments". Principle: the conflict screen's geometry (`08-conflict-2-decision`):
    both payments at equal weight, buttons that name their outcome, no dark card once it
    is decided.
36. **A short undo, never a confirmation. Decided (owner, 2026-11-25); not yet drawn.**
    The pattern for any action the person cannot reverse alone (§4 reversal rule). After
    the tap, the control's place shows "Confirmed · Undo" (words naming the action) for
    8 seconds, and the record is written only when the window ends. Undo inside the
    window writes nothing. If the page is hidden or closed during the window
    (`visibilitychange` to hidden, `pagehide`), the record is written at once, so a real
    action is never lost. After the window, the action's own way back applies (the
    reopen request for a confirmed payment). It is a state of the control, in place,
    never a toast or banner. **The window shows (owner, 2026-12-04, replacing the
    2026-11-26 bar, which read as decoration):** Undo is a `--field` chip whose whole
    background carries a `--selected` fill that drains left to right, linearly, over the
    8 seconds (`--duration-undo`), and the label counts them: "Undo · 8s", "Undo · 7s".
    Under reduced motion the fill is not drawn and only the number changes. Applies to:
    - confirming a payment arrived ("Yes, it arrived");
    - the payee recording a payment received;
    - accepting a reopen request;
    - deciding a duplicate question (same payment or two);
    - adding a person to an existing group;
    - removing a phone, and cancelling an invite link (ADR-0022).
    Not to actions a person can reverse alone: the payer's retract, including "Put it
    back" on a payment that never arrived (an unconfirmed claim counts for nothing; owner,
    2026-12-08), Remove and Put it back on an expense, edits. Those happen at once, as
    built.
37. **Remind. Decided (owner, 2026-11-25); not yet drawn.** On a person who owes me
    (People, person sheet), a quiet "Remind Theo" opens the OS share sheet (Web Share API)
    with a message naming the amount and the group; "Copy" where sharing is unavailable,
    as invites do (§10.5). Never terracotta: money owed to me needs the other person
    (assertion 05). Chit sends no reminders itself.
38. **An invite link the server does not know yet. Decided (owner, 2026-11-26); not
    drawn.** The joining screen keeps waiting quietly and retries by itself, with no
    spinner and no retry button. Counted from when the invite was made (the date in the
    link): from 1 day it adds "This link starts working once Nkem's phone has had signal.
    Ask Nkem to open Chit."; from 7 days, "…, or ask Nkem for a new link." Nkem is the
    inviter's name from the link. Only an expired link stops the wait (ADR-0007 amendment).
39. **A join waiting for signal, on the group list. Decided (owner, 2026-11-26); not
    drawn.** A plain row: the group's name from the link, then "Waiting for signal to
    join". Tapping it reopens the waiting screen. No signal colour (assertion 19 allows the
    words on join screens, and this row is the way back to one).
40. **The leftover-cents line. Decided (owner, 2026-12-05); replaces the frames' "goes on".**
    "The extra 0.04 will be added to Tayo’s, Kunle’s, Ayomide’s and your shares, one cent
    each." Everyone who gets a cent is named (assertion 22): others in the people's order,
    and your share always last. With one cent there is one share and no "one cent each":
    "The extra 0.01 will be added to Tayo’s share." / "…to your share." With two: "Tayo’s
    and your shares". A currency with no minor unit drops "one cent each".
41. **Reaching History with no expenses. Decided (owner, 2026-12-07); not drawn.** History
    is otherwise reached only by "See all" on Recent, which an empty group does not have.
    There, below the empty state, a "History" section with "See all" shows the join lines
    themselves (`04-join-7`'s card, "Not Theo?" included), newest first. It is absent when
    there are none, and while the one-time "You joined as …" note shows. From the first
    expense, Recent takes its place and the join lines are in History only.
42. **Where the merge receipt shows. Decided (owner, 2026-12-07); not drawn.**
    `08-merged-no-clash` is standalone. It is told once, on the balance, after this phone
    receives a merge it had not seen: a quiet card with the receipt's head (the merge icon,
    "Two edits to …, both kept", why nothing needed choosing) that opens the receipt. Only a
    merge on an expense this phone already held is told, so joining a group tells nothing of
    its past. What has been told, like the joined note, is kept on the phone, so a reload
    neither loses nor repeats it (owner, 2026-12-07). The expense detail keeps its usual
    layout; its history already says each edit was made "without seeing" the other.
43. **A question waiting on me, on the group list. Decided (owner, 2026-12-10); not
    drawn.** A group with a question only I can answer is under "Needs you": a payment to
    confirm, a duplicate question, a request to reopen a settlement. A question with no
    rule of its own is a quiet row naming it ("Theo asks to reopen", 18.00), with no
    signal colour, after the rows that move money. Terracotta and the dark card keep their
    rules: a payment to confirm keeps its wash, a duplicate question is the dark card, and
    one signal per group still holds (§10.19), so a group where I owe shows its money row.
44. **The rate, on the add form. Decided (owner, 2026-12-11); not drawn.** In another
    currency the rate is a row like When, Paid by and Split, first in that list, with the
    same chevron: "Rate · About €47.95 at today's rate ›" (or "yesterday's rate", "the rate
    from 3 days ago", "your rate", "the rate it was added at"; with no amount typed yet,
    "1 CHF = 1.065 EUR"). It opens the Rate sheet. Its value wraps rather than being cut
    (§3 Long content). With no rate on the phone the row reads "Rate · Add one ›" in
    placeholder, and the button reads "Add a rate" (assertion 24). It replaces the frame's
    line under the amount, which did not look tappable.
45. **Adding Chit to the Home Screen. Decided (owner, 2026-12-11, -12); drawn as
    `14-install-*`.** After this phone saves its first expense, a quiet card on the balance,
    last above Add / Settle, offers adding Chit to the Home Screen. It is never terracotta
    and never the dark card. Dismissed or installed, it stays gone on this phone. Inside the
    installed app nothing about installing shows: no card, no row, no line on the
    storage-risk card. On both phones the card reads "Add Chit to your Home Screen", "So
    this phone keeps your entries safe. It opens like any other app." "Not now" is its only
    dismiss, with no ×. Your own person sheet keeps a quiet "Add to Home Screen" row ("So
    this phone keeps your entries safe") under "Edit your name" until Chit is installed;
    the rest of that sheet is as built, not as the frame copied it.
    - **Android:** shown only when the browser offers its install prompt
      (`beforeinstallprompt`); without one, neither card nor row shows. "Install Chit" and
      the row open that prompt.
    - **iPhone, in any browser:** the Home Screen app shares no storage with the browser
      (tested on iOS 18.4, Safari and Chrome): installed Chit starts empty, like a new
      phone. The guide says "your browser", never a browser's name; the browser screens in
      the frames are an example. With groups, it moves them with one move link ("Move to
      another phone", built first). With none, it says to install before adding anything.
    - **Desktop and other platforms:** not shown.
    - **The drawings in the steps:** words in Bricolage, never Inter; step 2's reads "Add to
      Home Screen" in full; `--radius-key`. Every control in the guide is at least 44px
      (assertion 20). The card's radius is `--radius-row`, as quiet cards are.
    - **Storage risk (`10-sync-5`):** when the storage-risk card shows, the install card
      does not. On Android, not installed, the dark card gains a line pointing to the guide
      ("Adding Chit to your Home Screen helps this phone keep them.", "Show me how"); on
      iPhone the line reads "Get signal to send them." No divider above the line: there is
      no hairline token on the dark card.

46. **Chit open in another tab. Decided (owner, 2026-12-16); not drawn.** Only one tab or
    window writes at a time (ADR-0023). Every other one, and the one that hands over, shows
    `04-join-6`'s quiet layout with no icon: "Chit is open somewhere else", then "Chit
    runs in one tab or window at a time on this phone, so nothing you add gets mixed up.",
    and one confirm-style button, ink outlined, "Use Chit here". No terracotta, no dark
    card, no footer (a sync state shown there would be stale), and never called an error.
    Before a tab knows which it is, it renders `--page` and nothing else (§10.10).
47. **What an empty split field suggests. Decided (owner, 2026-12-18); not drawn.** In By
    amount and By percentage, each empty field's placeholder shows what "Split the X
    between the N left blank" would put there: the core's split of what is still
    unassigned, leftover cents one per person (assertion 22). With nothing assigned yet it
    is the equal split; with no amount typed on the form it stays "0.00". It is a hint in
    `--placeholder`, never a value: typing replaces it, and Done stays inactive until the
    typed values add up. The button stays, to fill every blank in one tap. Replaces the
    earlier local choice that these fields start blank.

### Old item numbers

Code comments written for the previous design cite `DESIGN §10.N`. Where each item now is:

| Old | Subject | Now |
|---|---|---|
| 1 | Component boundaries | 10.1 |
| 2 | Full expense list | answered: `05-history-2-history` |
| 3 | Group settings | 10.2; membership answered by `04-invite-2-people-list` |
| 4 | Where an invite is issued | answered: `04-invite-*` |
| 5 | Destinations of drawn links | 10.3 (new list; the old omissions no longer appear) |
| 6 | Pickers; WHEN as a word list | answered by the `06` sheets; the word-list decision is superseded by `06-add-expense-sheet-when`; open part 10.8 |
| 7 | Percentage split | answered: `06-add-expense-percentage` |
| 8 | Loading | 10.10 |
| 9 | Pressed, hover, disabled | answered: §3 States |
| 10 | Real failures | 10.11 |
| 11 | Footer precedence | 10.12 |
| 12 | Conflicts beyond the drawn case | 10.13 |
| 13 | Foreign-currency expenses | 10.14 |
| 14 | Join preview data | 10.15 |
| 15 | Above phone width | answered: `12-wide`; open part 10.22 |
| 16 | Copy that differs | 10.23 |
| 17 | Long content | answered: §3 Long content (`11-long-text`) |
| 18 | Scrolling | 10.25 |
| 19 | Small viewports | 10.26 |
| 20 | Number formatting | 10.27 |
| 21 | Token gaps | 10.28 (the old list closed under the old tokens) |
| 22 | Text-field focus | superseded: §3 Focus |
| 23 | Marks | decided: 10.4 |
| 24 | App icon | 10.30 |
| 25 | Relative time in the footer | decided: 10.29 |
| 26 | Forced colours, light OS theme | 10.31 |
| 27 | Screen transitions | 10.32 |
| 28 | Haptics and sound | 10.33 |
| 29 | An expense that counts for nothing | detail answered by `08-not-counted-*`; lists 10.16 |
| 30 | Text field | answered: `01`, `03`, §3 States |
| 31 | Header | answered: top bar "‹ Groups" and the group header with circles (`05`) |
| 32 | Which groups need me | answered: `02`; open part 10.19 |
| 33 | The needs-you label | answered: "Needs you" with a count (`02`) |
| 34 | The cap at group level | answered: `02-groups-four-need-you-*`; open part 10.20 |
| 35 | Settled groups | answered: one folded "3 settled groups" row (`02`) |
| 36 | A command that needs input first | answered: §3 States |
| 37 | Tappable rows | answered: §3 States, Focus |
| 38 | Prose on a screen | answered: `type-body`, `type-secondary` |
| 39 | Footer outside a group | answered by `02` and `03` frames; 10.12 for the rest |
| 40 | Settled group screen | 10.17 |
| 41 | Adding people | answered: `03-create-group-adding-people`, `-editing-name` |
| 42 | Currency on create group | answered: `03-create-group-currency` |
| 43 | Back from a group | answered: top bar "‹ Groups" |
