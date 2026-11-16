# 0012 — Tailwind v4 with emptied namespaces and bound type utilities

**Status:** Accepted
**Date:** 2026-11-14

## Context

DESIGN.md fixes a dark-only palette, zero radius, zero shadow, two type registers and a
short spacing scale. The question was whether Tailwind v4 can hold that without a fight,
and where it cannot be trusted to.

Tailwind v4 is configured in CSS. A theme namespace can be emptied with
`--color-*: initial`, after which only the variables you define generate utilities.

## What works without friction

- **Dark-only.** Never write a `dark:` variant. Set `color-scheme: dark` on `:root` and
  in a meta tag. Nothing to disable.
- **Zero radius.** Empty the radius namespace; no `rounded-md` exists to reach for.
- **Zero shadow.** Empty `--shadow-*`, `--inset-shadow-*`, `--drop-shadow-*`.
- **Palette.** Empty `--color-*`; only the thirteen tokens exist.
- **Type sizes.** `--text-hero` with `--text-hero--line-height`, `--letter-spacing` and
  `--font-weight` is supported as written.
- **Easing.** `--ease-*` is a real namespace.

## Where the framework needs help

1. **`rounded-full` and `rounded-none` are not theme-driven**, so they survive the reset.
   `shadow-none` likewise (harmless). Banned by script.
2. **`--duration-*` is not a theme namespace.** The tokens stay as plain custom
   properties and are used as `duration-(--duration-flip)`.
3. **A colour token generates every colour utility.** `--color-nontext` produces
   `text-nontext`, which DESIGN failure mode 4 says must not exist in code.
   `--color-attend` produces `text-attend` and `bg-attend`; clay is never text (that is
   `attend-text`) and never a fill.
4. **Size utilities do not bind a typeface.** `text-sentence` on an Archivo element is a
   silent register violation.
5. **Arbitrary values** (`p-[13px]`, `text-[#7C9089]`) bypass every token.
6. **`--spacing-N` overrides do not remove the rest of the numeric scale** unless the
   base `--spacing` multiplier is also removed. To verify when the theme is built.
7. **Native controls on iOS** round and shade inputs and buttons regardless.

## Options

**A. Convention and code review.** Free. Fails the first tired evening.

**B. Abandon Tailwind for hand-written CSS with custom properties.** Total control. Loses
the author's fluency and speed for a problem that is about a handful of escape hatches.

**C. Tailwind, with the escape hatches closed in code.**

## Decision

**C.** Token values stay exactly as DESIGN.md gives them. Only their exposure changes.

- Empty the colour, radius, shadow, font, text and breakpoint namespaces before defining
  tokens.
- `--nontext` and `--attend` are defined on `:root`, **not** under `--color-*`. They are
  exposed through purpose-named utilities only: rule, rail, dot and bar fills for
  `--nontext`; rule, rail and dot for `--attend`. No text utility can be generated.
- One composite utility per type token (`type-hero` … `type-status`), each setting face,
  size, weight, line height and tracking together. `type-row-caps` covers the 20px caps
  variant. App code uses these; raw `text-{size}` and `font-{family}` are banned.
- `font-variant-numeric: tabular-nums` on `:root`.
- Focus is a pair of utilities (`focus-ring`, `focus-ring-in`) implementing DESIGN §3,
  using `:focus-visible` and `outline`, never `ring`.
- A small base layer resets native controls: `appearance: none`, `border-radius: 0`.
- `scripts/check-design.ts` runs in CI and fails on: `rounded-`, `shadow-`, `ring-`,
  `dark:`, any arbitrary-value class, any hex literal in `apps/web/src`, raw size or
  family utilities, and the strings `primary`, `muted`, `error`, `success`, `warning`
  used as variants or class names.

A loses because the failure modes in DESIGN.md are all "someone will". B loses because
the amount of ejection needed is small and enumerable, which is what the check requested.

## Consequences

- The five failure modes are build failures instead of review comments.
- No component library with its own styles can be added without tripping the script.
  Headless primitives are fine.
- The `@theme` block in the app differs from the verbatim block in DESIGN.md by the two
  moved colours and the duration variables. DESIGN.md says so at the point of use.
- New tokens require editing DESIGN.md first, then the theme.

## Revisit if

- Tailwind adds a way to restrict which utilities a colour token generates. Then move
  the two colours back and delete the custom utilities.
- The check script produces false positives often enough that people start bypassing it.
