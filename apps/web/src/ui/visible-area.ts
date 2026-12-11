// The area above the phone's keyboard, as CSS variables on the root, while a sheet is open
// (DESIGN §3 Surface, SHEET FIELD): --visible-height, and --keyboard-inset, how much of the
// page's bottom the keyboard covers. Where the page itself resizes for the keyboard (Android
// Chrome, interactive-widget=resizes-content) the inset stays 0. No VisualViewport: neither
// is set, and the CSS falls back to the whole page.
export function trackVisibleArea(): () => void {
  const viewport = window.visualViewport
  if (viewport === null || viewport === undefined) return () => undefined
  const root = document.documentElement.style
  const update = () => {
    root.setProperty('--visible-height', `${viewport.height}px`)
    root.setProperty('--keyboard-inset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
  }
  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
    root.removeProperty('--visible-height')
    root.removeProperty('--keyboard-inset')
  }
}

// A field a keyboard opens for.
export const TEXT_FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=button]), textarea'
