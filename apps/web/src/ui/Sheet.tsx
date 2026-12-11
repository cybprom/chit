// The one sheet (DESIGN §3 Surface): --surface, top radius 28, a grabber, the title with
// Cancel, then its content; the screen behind sits at behind-sheet on the scrim. A modal
// <dialog>, so focus stays inside, Escape closes it and focus returns to its opener.
import { createContext, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, Search } from './icons.tsx'
import { listItem } from './ListSection.tsx'
import { TEXT_FIELD, trackVisibleArea } from './visible-area.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export type SheetRow = { readonly key: string; readonly name: string; readonly aside?: string; readonly line?: string; readonly lead?: ReactNode }

// Slides the sheet away, then runs `then` (a pick, a commit), as every close does.
const Close = createContext<(then?: () => void) => void>(() => undefined)
export const useSheetClose = () => useContext(Close)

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

// Dragged down past a third of its height, or flicked down, the sheet closes; short of that
// it springs back. Values are local choices (DESIGN §10): no token covers a gesture.
const CLOSE_AT = 1 / 3
const FLICK = 0.5 // px per ms
const FLICK_WINDOW = 100 // ms: an older movement is not a flick
const SLOP = 4 // px: less is a tap, so Cancel stays a button

// Closing slides the sheet down at --duration-sheet-close, then closes the dialog; under
// reduced motion it closes at once (DESIGN §3 Motion).
function useDismiss(dialog: RefObject<HTMLDialogElement | null>) {
  const [offset, setOffset] = useState<number | null>(null)
  const [closing, setClosing] = useState(false)
  const done = useRef(false)

  const dismiss = (then: () => void = () => dialog.current?.close()) => {
    const element = dialog.current
    if (element === null || done.current) return
    done.current = true
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return then()
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      element.removeEventListener('transitionend', ended)
      then()
    }
    const ended = (event: TransitionEvent) => event.target === element && finish()
    element.addEventListener('transitionend', ended)
    // A transition that never runs (the sheet already off screen) still closes.
    setTimeout(finish, 400)
    setOffset(null)
    setClosing(true)
  }

  const drag = (event: ReactPointerEvent) => {
    const element = dialog.current
    if (element === null || done.current || !event.isPrimary) return
    const from = event.clientY
    let last = { y: from, t: event.timeStamp }
    let speed = 0
    let moved = false
    const move = (e: PointerEvent) => {
      const dy = Math.max(0, e.clientY - from)
      if (!moved && dy < SLOP) return
      moved = true
      if (e.timeStamp > last.t) speed = (e.clientY - last.y) / (e.timeStamp - last.t)
      last = { y: e.clientY, t: e.timeStamp }
      setOffset(dy)
    }
    const up = (e: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      if (!moved) return
      const dy = Math.max(0, e.clientY - from)
      const flick = speed > FLICK && e.timeStamp - last.t < FLICK_WINDOW
      if (e.type === 'pointerup' && (dy > element.offsetHeight * CLOSE_AT || flick)) dismiss()
      else setOffset(null)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
  }

  return { dismiss, drag, offset, closing }
}


type FrameProps = {
  title: ReactNode
  onClose: () => void
  // Safari does not focus a tapped button, so the opener is named, not inferred.
  returnTo: RefObject<HTMLElement | null>
  // A step back inside the same sheet (06-add-expense-sheet-several-payers).
  back?: (() => void) | undefined
  // Content sheets run near the full height; the body scrolls, the footer stays.
  tall?: boolean
  // Stays above the scrolling body: a search field (DESIGN §3 Surface, sheet).
  head?: ReactNode
  footer?: ReactNode
  // "Done" once the sheet has acted (04-invite-4): Cancel would say nothing happened.
  closeLabel?: string
  children: ReactNode
}

export function SheetFrame({ title, onClose, returnTo, back, tall = false, head, footer, closeLabel = 'Cancel', children }: FrameProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { dismiss, drag, offset, closing } = useDismiss(dialog)
  useBehind()
  useLayoutEffect(trackVisibleArea, [])
  // Any sheet a keyboard can open over takes the fixed height (DESIGN §3, SHEET FIELD).
  const [typed, setTyped] = useState(false)
  useLayoutEffect(() => {
    const has = dialog.current?.querySelector(TEXT_FIELD) != null
    if (has !== typed) setTyped(has)
  })
  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    element.showModal()
    // React keeps autoFocus to itself, so showModal would land on Cancel; open on the choice.
    element.querySelector<HTMLElement>('[aria-current="true"]')?.focus()
    return () => {
      element.close()
      returnTo.current?.focus()
    }
  }, [returnTo])

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // A close event that arrives while the dialog is open again is stale: StrictMode's
      // second mount reopens it before the first unmount's close is dispatched.
      onClose={() => dialog.current?.open || onClose()}
      // Escape slides it away like every other close.
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      // A tap outside the sheet lands on the dialog itself, behind the panel.
      onClick={(event) => event.target === event.currentTarget && dismiss()}
      data-dragging={offset !== null || undefined}
      data-closing={closing || undefined}
      style={offset === null ? undefined : { translate: `0 ${offset}px` }}
      className={`sheet-motion sheet-above-keyboard inset-x-0 top-auto m-0 mx-auto ${typed ? 'sheet-typed' : tall ? 'max-h-11/12' : 'max-h-2/3'} w-full max-w-column open:flex flex-col rounded-t-sheet bg-surface text-ink`}
    >
      <Close.Provider value={dismiss}>
        <div className="flex min-h-0 flex-1 flex-col gap-14 px-20 pt-10 pb-28">
          {/* The grabber and the title row are the handle: dragged down, the sheet follows. */}
          <div data-sheet-handle onPointerDown={drag} className="-mx-20 -mt-10 flex touch-none flex-col gap-14 px-20 pt-10">
            {/* The grabber, 36 × 5 --line radius 3; no spacing token for either (DESIGN §10.28). */}
            <svg aria-hidden="true" viewBox="0 0 36 5" width="36" height="5" className="shrink-0 self-center fill-line">
              <rect width="36" height="5" rx="2.5" />
            </svg>
            <div className="flex items-center justify-between gap-12">
              <div className="flex min-w-0 items-center gap-4">
                {back !== undefined && (
                  <button type="button" aria-label="Back" onClick={back} className="focus-ring -ml-12 flex size-tap shrink-0 items-center justify-center text-ink-secondary">
                    <ChevronLeft size={20} />
                  </button>
                )}
                <h2 id={titleId} className="min-w-0 type-sheet-title text-ink">
                  {title}
                </h2>
              </div>
              <button type="button" onClick={() => dismiss()} className="focus-ring min-h-tap min-w-tap shrink-0 text-right type-body text-ink-secondary">
                {closeLabel}
              </button>
            </div>
          </div>
          {head}
          {/* Inset 4, so a control's ring is not clipped by the scroll. */}
          <div className="-m-4 flex min-h-0 flex-1 flex-col gap-14 overflow-y-auto p-4">{children}</div>
          {footer}
        </div>
      </Close.Provider>
    </dialog>,
    document.body,
  )
}

// Rows to pick one from: the picked row --selected with a check (03-create-group-currency,
// 06-add-expense-sheet-paid-by). Picking slides the sheet away, then picks.
export function SheetList({ rows, current, onPick }: { rows: readonly SheetRow[]; current: string; onPick: (key: string) => void }) {
  const close = useSheetClose()
  return (
    <ul>
      {rows.map((row, i) => {
        const picked = row.key === current
        const name = picked ? 'type-row-name-move' : 'type-row-name'
        return (
          <li key={row.key} className={listItem(i === rows.length - 1)}>
            <button
              type="button"
              aria-current={picked || undefined}
              onClick={() => close(() => onPick(row.key))}
              className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-12 py-6 text-left text-ink ${RELEASE} ${picked ? 'bg-selected' : 'hover:bg-field active:bg-selected'}`}
            >
              {row.lead}
              {row.line === undefined ? (
                <span className={`min-w-0 truncate ${row.aside === undefined ? 'flex-1' : 'shrink-0'} ${name}`}>{row.name}</span>
              ) : (
                <span className={`shrink-0 ${name}`}>{row.name}</span>
              )}
              {row.aside !== undefined && row.line === undefined && <span className={`min-w-0 flex-1 truncate ${name}`}>{row.aside}</span>}
              {row.line !== undefined && (
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate ${name}`}>{row.aside}</span>
                  <span className="truncate type-caption text-ink-secondary">{row.line}</span>
                </span>
              )}
              {picked && <Check size={18} />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const matches = (row: SheetRow, query: string): boolean => {
  const q = query.trim().toLowerCase()
  return q === '' || row.name.toLowerCase().includes(q) || (row.aside ?? '').toLowerCase().includes(q)
}

type SheetProps = {
  label: string
  rows: readonly SheetRow[]
  current: string
  onPick: (key: string) => void
  onClose: () => void
  returnTo: RefObject<HTMLElement | null>
  // A search field over the rows, with this placeholder; named by the sheet's title (assertion 24).
  search?: string
  // The rows under section labels instead (06-add-expense-sheet-currency: Suggested, All
  // currencies), each a list; a search filters them all. `note`: a closing line under the lists.
  sections?: readonly { readonly label: string; readonly rows: readonly SheetRow[] }[]
  note?: string
}

// A sheet that is only a list to pick from. With a search, the field stays at the top and the
// current choice comes first, directly under it; the list opens scrolled to the top (DESIGN §3).
export function Sheet({ label, rows, current, onPick, onClose, returnTo, search, sections, note }: SheetProps) {
  const [query, setQuery] = useState('')
  const searchId = useId()
  const ordered = search === undefined ? rows : [...rows.filter((row) => row.key === current), ...rows.filter((row) => row.key !== current)]
  const field =
    search === undefined ? undefined : (
      <div data-field className="flex min-h-tap shrink-0 items-center gap-8 rounded-key border border-field bg-field px-14 text-ink-secondary field-typing">
        <Search size={16} />
        <input
          type="search"
          aria-labelledby={searchId}
          placeholder={search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="min-h-tap w-full min-w-0 bg-field text-ink caret-ink outline-none focus-visible:outline-none type-body placeholder-quiet"
        />
      </div>
    )
  return (
    <SheetFrame title={<span id={searchId}>{label}</span>} onClose={onClose} returnTo={returnTo} head={field}>
      {sections === undefined ? (
        <SheetList rows={ordered.filter((row) => matches(row, query))} current={current} onPick={onPick} />
      ) : (
        sections.map((section) => {
          const shown = section.rows.filter((row) => matches(row, query))
          return shown.length === 0 ? null : (
            // A section label over its list, 10 apart (DESIGN §3), as on every screen.
            <section key={section.label} aria-label={section.label} className="flex flex-col gap-10">
              <h3 className="type-section-label text-ink-secondary">{section.label}</h3>
              <SheetList rows={shown} current={current} onPick={onPick} />
            </section>
          )
        })
      )}
      {note !== undefined && <p className="type-secondary text-ink-secondary">{note}</p>}
    </SheetFrame>
  )
}
