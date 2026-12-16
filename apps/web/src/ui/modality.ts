// Keyboard focus shows the ring; focus the app moves after a touch does not (DESIGN §3 Focus:
// the ring is for keyboard focus). Chrome's :focus-visible already works this way, but Safari
// rings an element focused by script after a tap: a sheet's Cancel on open, its opener on
// close, Put it back after Remove. Focus still moves, for screen readers and the next Tab;
// it is only marked quiet until a key is pressed or it leaves.
const QUIET = 'quietFocus'
let pointer = false

// Whether the last input was a key rather than a touch or click.
export const byKeyboard = (): boolean => !pointer

export function watchModality(): void {
  // A phone opens with no input yet; its first focus follows a tap.
  pointer = matchMedia('(hover: none)').matches
  addEventListener('pointerdown', () => {
    pointer = true
  }, true)
  addEventListener('keydown', (event) => {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return
    pointer = false
    if (document.activeElement instanceof HTMLElement) delete document.activeElement.dataset[QUIET]
  }, true)
  addEventListener('focusin', (event) => {
    if (pointer && event.target instanceof HTMLElement) event.target.dataset[QUIET] = ''
  }, true)
  addEventListener('focusout', (event) => {
    if (event.target instanceof HTMLElement) delete event.target.dataset[QUIET]
  }, true)
}
