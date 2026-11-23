// The one picker pattern (DESIGN §10.6): a --field-raised sheet entering on the y-axis at
// --duration-sheet, rows in the expense-detail grammar. A modal <dialog>, so focus stays
// inside, Escape closes it and focus returns to the control that opened it.
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { HeaderAction } from './Header.tsx'
import { Caret } from './marks.tsx'

// On --field-raised the hover and press fill swaps back to --field (DESIGN §10.9).
const PRESS_RAISED = 'transition-colors duration-(--duration-release) ease-release hover:bg-field active:bg-field'

export type SheetRow = { readonly key: string; readonly name: string; readonly aside?: string }

type SheetProps = {
  label: string
  rows: readonly SheetRow[]
  current: string
  onPick: (key: string) => void
  onClose: () => void
  // Safari does not focus a tapped button, so the opener is named, not inferred.
  returnTo: RefObject<HTMLElement | null>
}

export function Sheet({ label, rows, current, onPick, onClose, returnTo }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    element.showModal()
    // React keeps autoFocus to itself, so showModal would land on CLOSE; open on the choice.
    element.querySelector<HTMLElement>('[aria-current]')?.focus()
    return () => {
      element.close()
      returnTo.current?.focus()
    }
  }, [returnTo])

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively
    <dialog
      ref={dialog}
      aria-label={label}
      // A close event that arrives while the dialog is open again is stale: StrictMode's
      // second mount reopens it before the first unmount's close is dispatched.
      onClose={() => dialog.current?.open || onClose()}
      // A tap outside the sheet lands on the dialog itself, behind the panel.
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      className="inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-2/3 open:flex w-full max-w-md flex-col bg-field-raised text-ink transition-transform duration-(--duration-sheet-open) ease-sheet starting:translate-y-full"
    >
      <div className="flex items-center justify-between gap-3 px-6 pt-3 pb-1">
        <h2 className="type-label text-ink-meta">{label}</h2>
        <HeaderAction onClick={() => dialog.current?.close()}>CLOSE</HeaderAction>
      </div>
      <ul className="min-h-0 overflow-y-auto pb-6">
        {rows.map((row) => {
          const picked = row.key === current
          return (
            <li key={row.key} className="border-t border-line-strong">
              <button
                type="button"
                aria-current={picked || undefined}
                onClick={() => onPick(row.key)}
                className={`flex min-h-tap w-full items-center justify-between gap-3 px-6 py-row text-left type-list focus-ring-in ${picked ? 'text-ink' : 'text-ink-quiet'} ${PRESS_RAISED}`}
              >
                <span className="min-w-0 truncate">{row.name}</span>
                {row.aside !== undefined && <span className="shrink-0 text-ink-quiet">{row.aside}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </dialog>
  )
}

// What a sheet opens from: a mono label over the current choice and its caret.
export function Picker({ label, value, onOpen, end = false }: { label: string; value: string; onOpen: (from: HTMLElement) => void; end?: boolean }) {
  return (
    <button
      type="button"
      onClick={(event) => onOpen(event.currentTarget)}
      className={`flex min-h-tap min-w-0 flex-col justify-center gap-1 focus-ring ${end ? 'items-end text-right' : 'items-start text-left'}`}
    >
      <span className="type-label text-ink-meta">{label}</span>
      <span className="flex max-w-full items-center gap-1 type-row text-ink">
        <span className="truncate">{value}</span>
        <Caret />
      </span>
    </button>
  )
}
