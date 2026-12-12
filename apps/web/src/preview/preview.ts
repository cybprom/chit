// Preview builds only (VITE_PREVIEW=1, `pnpm deploy:preview`), for testing storage risk on a
// real phone. Every use sits behind an inline VITE_PREVIEW test, so a production build drops
// this module; scripts/check-preview.ts fails if the marker below reaches one.
export const PREVIEW_MARKER = 'tally-preview-build'

const MINUTE = 60_000

// State 06's waits, shortened from a day and three days so a test takes minutes.
export function previewRisk(): { readonly tab: number; readonly installed: number } {
  if (typeof document !== 'undefined') document.documentElement.dataset.build = PREVIEW_MARKER
  return { tab: 2 * MINUTE, installed: 2 * MINUTE }
}
