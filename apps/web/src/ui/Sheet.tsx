// The one sheet (DESIGN §3 Surface): --surface, top radius 28, a grabber, the title with
// Cancel, then its rows; the screen behind sits at behind-sheet on the scrim. A modal
// <dialog>, so focus stays inside, Escape closes it and focus returns to its opener.
import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search } from './icons.tsx'
import { Caret } from './marks.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export type SheetRow = { readonly key: string; readonly name: string; readonly aside?: string }

type SheetProps = {
  label: string
  rows: readonly SheetRow[]
  current: string
  onPick: (key: string) => void
  onClose: () => void
  // Safari does not focus a tapped button, so the opener is named, not inferred.
  returnTo: RefObject<HTMLElement | null>
  // A search field over the rows, with this placeholder; named by the sheet's title (assertion 24).
  search?: string
}

const matches = (row: SheetRow, query: string): boolean => {
  const q = query.trim().toLowerCase()
  return q === '' || row.name.toLowerCase().includes(q) || (row.aside ?? '').toLowerCase().includes(q)
}

// The page is dimmed, and the root painted with the scrim, while a sheet is open.
function useBehind() {
  useLayoutEffect(() => {
    const root = document.getElementById('root')
    root?.classList.add('behind-sheet')
    document.documentElement.dataset.sheet = ''
    return () => {
      root?.classList.remove('behind-sheet')
      delete document.documentElement.dataset.sheet
    }
  }, [])
}

export function Sheet({ label, rows, current, onPick, onClose, returnTo, search }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [query, setQuery] = useState('')
  useBehind()
  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    element.showModal()
    // React keeps autoFocus to itself, so showModal would land on Cancel; open on the choice.
    element.querySelector<HTMLElement>('[aria-current]')?.focus()
    return () => {
      element.close()
      returnTo.current?.focus()
    }
  }, [returnTo])

  const shown = rows.filter((row) => matches(row, query))

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively
    <dialog
      ref={dialog}
      aria-labelledby={title}
      // A close event that arrives while the dialog is open again is stale: StrictMode's
      // second mount reopens it before the first unmount's close is dispatched.
      onClose={() => dialog.current?.open || onClose()}
      // A tap outside the sheet lands on the dialog itself, behind the panel.
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      className="inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-2/3 w-full max-w-md open:flex flex-col rounded-t-sheet bg-surface text-ink transition-transform duration-(--duration-sheet-open) ease-sheet starting:translate-y-full"
    >
      <div className="flex min-h-0 flex-col gap-14 px-20 pt-10 pb-28">
        {/* The grabber, 36 × 5 --line radius 3; no spacing token for either (DESIGN §10.28). */}
        <svg aria-hidden="true" viewBox="0 0 36 5" width="36" height="5" className="shrink-0 self-center fill-line">
          <rect width="36" height="5" rx="2.5" />
        </svg>
        <div className="flex items-center justify-between gap-12">
          <h2 id={title} className="type-sheet-title text-ink">
            {label}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} className="focus-ring min-h-tap type-body text-ink-secondary">
            Cancel
          </button>
        </div>
        {search !== undefined && (
          <div
            data-ring
            className="flex min-h-tap shrink-0 items-center gap-8 rounded-key bg-field px-14 text-ink-secondary field-ring"
          >
            <Search size={16} />
            <input
              type="search"
              aria-labelledby={title}
              placeholder={search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="min-h-tap w-full min-w-0 bg-field text-ink caret-ink outline-none focus-visible:outline-none type-body placeholder-quiet"
            />
          </div>
        )}
        {/* Inset 4, so a row's ring is not clipped by the scroll. */}
        <ul className="-mx-4 min-h-0 overflow-y-auto p-4">
          {shown.map((row, i) => {
            const picked = row.key === current
            // No line touches the selected fill: none under it, none over it (03-create-group-currency).
            const ruled = !picked && shown[i + 1]?.key !== current && i < shown.length - 1
            return (
              <li key={row.key} className={ruled ? 'border-b border-line' : ''}>
                <button
                  type="button"
                  aria-current={picked || undefined}
                  onClick={() => onPick(row.key)}
                  className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-12 py-10 text-left text-ink ${RELEASE} ${picked ? 'bg-selected' : 'hover:bg-field active:bg-selected'}`}
                >
                  <span className={`shrink-0 ${picked ? 'type-row-name-move' : 'type-row-name'}`}>{row.name}</span>
                  {row.aside !== undefined && <span className={`min-w-0 flex-1 truncate ${picked ? 'type-row-name-move' : 'type-row-name'}`}>{row.aside}</span>}
                  {picked && <Check size={18} />}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </dialog>,
    document.body,
  )
}

// What add expense's sheets open from, in the old design until that screen is rebuilt.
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
