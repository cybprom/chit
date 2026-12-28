// The one sheet (DESIGN §3 Surface): --surface, top radius 28, a grabber, the title with
// Cancel, then its content; the screen behind sits at behind-sheet on the scrim. A modal
// <dialog>, so focus stays inside, Escape closes it and focus returns to its opener.
import { createContext, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { Key } from '../screens/add-expense-model.ts'
import { Check, ChevronLeft, Search } from './icons.tsx'
import { Keypad } from './Keypad.tsx'
import { listItem } from './ListSection.tsx'
import { catchSheet, endStep, fadeScrim, holdSheet, letGo, reducedMotion, resizeSheet, restSheet, rideDown, sheetHeight, stepSheet } from './motion.ts'
import { give } from './spring.ts'
import { TEXT_FIELD, trackVisibleArea } from './visible-area.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export type SheetRow = { readonly key: string; readonly name: string; readonly aside?: string; readonly line?: string; readonly lead?: ReactNode }

// Slides the sheet away, then runs `then` (a pick, a commit), as every close does.
const Close = createContext<(then?: () => void) => void>(() => undefined)
export const useSheetClose = () => useContext(Close)

// Changes what the sheet shows, so that it moves to its new height (a mode) and, for a step,
// slides the new content in from `step`'s side (DESIGN §3 Motion 14). `apply` sets the state.
type Change = (apply: () => void, step?: 'forward' | 'back') => void
const SheetChange = createContext<Change>((apply) => apply())
const SheetBox = createContext<RefObject<HTMLDialogElement | null>>({ current: null })

// When `key` changes, not by a tap the sheet's change() wraps (an undo's window closing, a write
// arriving), the sheet moves from the height it had to its new one (DESIGN §3 Motion 14), unless
// it is still moving itself. The old height is read in the render that changes it.
export function useSheetHeight(key: unknown): void {
  const box = useContext(SheetBox)
  const shown = useRef(key)
  const from = useRef<number | null>(null)
  if (!Object.is(shown.current, key) && from.current === null && box.current !== null) from.current = box.current.getBoundingClientRect().height
  useLayoutEffect(() => {
    const was = from.current
    from.current = null
    if (Object.is(shown.current, key)) return
    shown.current = key
    const sheet = box.current
    if (sheet === null || was === null) return
    sheetHeight(sheet)
    // Still opening, closing or under a finger: what it loads as it opens is part of opening.
    if (sheet.getAnimations().length > 0 || sheet.dataset.dragging !== undefined) return
    resizeSheet(sheet, was, sheet.getBoundingClientRect().height)
  })
}
export const useSheetChange = () => useContext(SheetChange)

// A field that types on the sheet's keypad, not the phone's (DESIGN §3, SHEET FIELD): while it
// takes input the keypad is up; a key changes its text as typing would.
export type KeyField = { readonly input: HTMLInputElement; readonly onChange: (text: string) => void; readonly decimal: boolean }
type Keys = { readonly focus: (field: KeyField) => void; readonly blur: () => void }
const SheetKeys = createContext<Keys>({ focus: () => undefined, blur: () => undefined })
export const useSheetKeys = () => useContext(SheetKeys)

// The caller keeps the text to what the keypad could type, so a key only appends or deletes.
const keyed = (text: string, key: Key): string => (key === 'del' ? text.slice(0, -1) : text + key)

// A picture of the content that is leaving, where it is: inert, unnamed, its ids gone, scrolled
// as it was.
function pictureOf(content: HTMLElement, sheet: HTMLElement): HTMLElement {
  const box = content.getBoundingClientRect()
  const frame = sheet.getBoundingClientRect()
  const picture = content.cloneNode(true) as HTMLElement
  for (const named of picture.querySelectorAll('[id]')) named.removeAttribute('id')
  picture.removeAttribute('data-sheet-step')
  picture.setAttribute('aria-hidden', 'true')
  picture.inert = true
  Object.assign(picture.style, { position: 'absolute', left: `${box.left - frame.left}px`, top: `${box.top - frame.top}px`, width: `${box.width}px`, height: `${box.height}px`, pointerEvents: 'none' })
  const scrolled = content.querySelector('[data-sheet-body]')?.scrollTop ?? 0
  sheet.append(picture)
  const body = picture.querySelector('[data-sheet-body]')
  if (body !== null) body.scrollTop = scrolled
  return picture
}

// The page is dimmed, and the root painted with the scrim, while a sheet is open.
function useBehind() {
  useLayoutEffect(() => {
    const root = document.getElementById('root')
    root?.classList.add('behind-sheet')
    document.documentElement.dataset.sheet = ''
    return () =>
      restSheet(null, () => {
        root?.classList.remove('behind-sheet')
        delete document.documentElement.dataset.sheet
      })
  }, [])
}

// ms: at most this long after the lift for a press that never clicks (slid off the key) to hold
// the keypad up (local choice).
const PRESS = 1000

// ms after the footer has stopped moving that a row it uncovered still ignores taps (owner,
// 2026-12-25).
const UNCOVERED = 100

// Until `ms` from now, a tap below `line` in the list goes nowhere: it was aimed at the footer
// that was there. Rows above it never moved, and take taps as ever.
function guardUncovered(list: HTMLElement, line: number, ms: number): () => void {
  const until = performance.now() + ms
  const stop = new AbortController()
  const refuse = (event: Event) => {
    const point = event instanceof TouchEvent ? event.changedTouches[0] : (event as MouseEvent)
    if (point === undefined || point.clientY <= line || performance.now() > until) return
    event.preventDefault()
    event.stopPropagation()
  }
  for (const type of ['pointerdown', 'mousedown', 'touchend', 'click']) list.addEventListener(type, refuse, { capture: true, signal: stop.signal })
  const timer = setTimeout(() => stop.abort(), ms)
  return () => {
    clearTimeout(timer)
    stop.abort()
  }
}

const SLOP = 4 // px: less is a tap, so Cancel stays a button (local choice, DESIGN §10)

// Dragged, the sheet is under the finger; let go, it springs open or closed and can be caught on
// the way (DESIGN §3 Motion 8, ui/spring.ts). Closed by a tap it slides down at
// --duration-sheet-close as the scrim fades. Under reduced motion it still follows a finger, and
// arrives at once.
function useDismiss(dialog: RefObject<HTMLDialogElement | null>) {
  // Closing for good: by a tap, or let go towards closed. Only the second can be caught.
  const done = useRef(false)
  const springing = useRef(false)

  const dismiss = (then: () => void = () => dialog.current?.close()) => {
    const element = dialog.current
    if (element === null || (done.current && !springing.current)) return
    done.current = true
    springing.current = false
    if (reducedMotion()) return then()
    // Springing when tapped: the slide starts from where it is.
    if (catchSheet(element) !== null) {
      delete element.dataset.dragging
      void getComputedStyle(element).translate
      element.style.removeProperty('translate')
    }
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
    element.dataset.closing = ''
    fadeScrim()
  }

  const drag = (event: ReactPointerEvent) => {
    const element = dialog.current
    if (element === null || (done.current && !springing.current) || !event.isPrimary) return
    // Caught on the way: held where it is, with no slop to cross.
    const caught = catchSheet(element)
    if (caught !== null) {
      done.current = false
      springing.current = false
    }
    // The finger's distance for where the sheet is: above its top it gave only a third.
    const base = caught === null ? 0 : caught < 0 ? caught * 3 : caught
    const from = event.clientY
    let last = { y: from, t: event.timeStamp }
    let speed = 0
    let moved = caught !== null
    const move = (e: PointerEvent) => {
      const dy = e.clientY - from
      if (!moved && Math.abs(dy) < SLOP) return
      moved = true
      if (e.timeStamp > last.t) speed = (e.clientY - last.y) / (e.timeStamp - last.t)
      last = { y: e.clientY, t: e.timeStamp }
      holdSheet(element, give(base + dy))
    }
    const up = (e: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      if (!moved) return
      const { to, arrived } = letGo(element, { speed, since: e.timeStamp - last.t, cancelled: e.type === 'pointercancel' })
      if (to === 'closed') {
        done.current = true
        springing.current = arrived !== null
        if (arrived === null) element.close()
        else void arrived.then((there) => there && element.close())
      } else if (arrived === null) restSheet(element)
      else void arrived.then((there) => there && restSheet(element))
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
  }

  return { dismiss, drag }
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
  const { dismiss, drag } = useDismiss(dialog)
  const content = useRef<HTMLDivElement>(null)
  const outside = useRef(false)
  const change: Change = (apply, step) => {
    const sheet = dialog.current
    const shown = content.current
    if (sheet === null || shown === null) return apply()
    endStep()
    const from = sheetHeight(sheet)
    const leaving = step === undefined ? null : pictureOf(shown, sheet)
    flushSync(apply)
    resizeSheet(sheet, from, sheet.getBoundingClientRect().height)
    if (leaving !== null) stepSheet(sheet, shown, leaving, step === 'forward')
  }
  useLayoutEffect(() => endStep, [])
  const [typing, setTyping] = useState<KeyField | null>(null)
  // Touching a key can take focus from the field on a phone, whatever the key's pointerdown does:
  // that blur leaves the keypad up, and the key gives the field its focus back.
  // Held from the touch until the key's click, or PRESS after the finger lifts: the phone's blur
  // comes at the lift, however long the key was held.
  const pressing = useRef(false)
  // Undoes whatever ends the hold: the lift's listeners, then the timer after it.
  const unhold = useRef<() => void>(() => undefined)
  const press = (after: () => void = () => undefined) => {
    unhold.current()
    pressing.current = true
    const up = new AbortController()
    const lift = () => {
      up.abort()
      const timer = setTimeout(() => {
        pressing.current = false
        after()
      }, PRESS)
      unhold.current = () => clearTimeout(timer)
    }
    addEventListener('pointerup', lift, { capture: true, signal: up.signal })
    addEventListener('pointercancel', lift, { capture: true, signal: up.signal })
    unhold.current = () => up.abort()
  }
  const foot = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typingNow = useRef(typing)
  typingNow.current = typing
  // Where the footer and the list's foot were as typing ended, for the footer to ride from.
  const ended = useRef<{ readonly top: number; readonly bottom: number; readonly scroll: number } | null>(null)
  const stopTyping = () => {
    const [f, l] = [foot.current, list.current]
    ended.current = f !== null && l !== null ? { top: f.getBoundingClientRect().top, bottom: l.getBoundingClientRect().bottom, scroll: l.scrollTop } : null
    setTyping(null)
  }
  // A press in the footer holds the keypad as a key's does, so nothing moves under the finger;
  // once its click has done its work, typing ends unless a field took input.
  const settle = () => {
    unhold.current()
    pressing.current = false
    const now = typingNow.current
    if (now !== null && document.activeElement !== now.input) stopTyping()
  }
  const keys: Keys = { focus: setTyping, blur: () => pressing.current || stopTyping() }
  // The closing keypad leaves the layout at once, so the list has its new height; the footer
  // rides down from where it was (owner, 2026-12-25).
  useLayoutEffect(() => {
    const [f, l, was] = [foot.current, list.current, ended.current]
    ended.current = null
    if (typing !== null) {
      l?.style.removeProperty('padding-bottom')
      return
    }
    if (f === null || l === null || was === null) return
    // Rows on screen keep their place: a list now taller than its rows keeps its scroll, with room after them.
    // Room is counted from where the rows end, not from scrollHeight, which is never less than the list.
    if (l.scrollTop < was.scroll) {
      const rowsEnd = (l.lastElementChild?.getBoundingClientRect().bottom ?? l.getBoundingClientRect().top) - l.getBoundingClientRect().top - l.clientTop + l.scrollTop
      const room = Math.ceil(l.clientHeight + was.scroll - rowsEnd)
      l.style.paddingBottom = `${Math.max(Number.parseFloat(getComputedStyle(l).paddingBottom), room)}px`
      l.scrollTop = was.scroll
    }
    const ride = rideDown(f, f.getBoundingClientRect().top - was.top)
    const unguard = guardUncovered(l, was.bottom, ride.ms + UNCOVERED)
    return () => {
      ride.settle()
      unguard()
    }
  }, [typing])
  const onKey = (key: Key) => {
    // The click comes after the press's blur: from here a blur is the field's own again.
    unhold.current()
    pressing.current = false
    if (typing === null) return
    if (document.activeElement !== typing.input) typing.input.focus({ preventScroll: true })
    typing.onChange(keyed(typing.input.value, key))
  }
  // The keypad takes room from the list; the row being typed stays in sight.
  // Braced: Chromium's scrollIntoView now returns a promise, which React would take for a cleanup.
  useLayoutEffect(() => {
    typing?.input.closest('li')?.scrollIntoView({ block: 'nearest' })
  }, [typing])
  useBehind()
  useLayoutEffect(trackVisibleArea, [])
  // Any sheet a keyboard can open over takes the fixed height (DESIGN §3, SHEET FIELD).
  const [typed, setTyped] = useState(false)
  useLayoutEffect(() => {
    // Not in the picture of a step that is leaving.
    const has = [...(dialog.current?.querySelectorAll(TEXT_FIELD) ?? [])].some((field) => field.closest('[inert]') === null)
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
      // A tap outside the sheet lands on the dialog itself, behind the panel. Pressed there too:
      // a press whose content moved away under the finger (the keypad rising) clicks the dialog.
      onPointerDown={(event) => {
        outside.current = event.target === event.currentTarget
      }}
      onClick={(event) => event.target === event.currentTarget && outside.current && dismiss()}
      className={`sheet-motion sheet-above-keyboard inset-x-0 top-auto m-0 mx-auto ${typed ? 'sheet-typed' : tall ? 'max-h-11/12' : 'max-h-2/3'} w-full max-w-column open:flex flex-col overflow-hidden rounded-t-sheet bg-surface text-ink`}
    >
      <Close.Provider value={dismiss}>
        <SheetBox.Provider value={dialog}>
        <SheetChange.Provider value={change}>
        <SheetKeys.Provider value={keys}>
        {/* With the keypad up the actions end 20 above it, as on the form (06-add-expense-typing). */}
        <div className={`flex min-h-0 flex-1 flex-col gap-14 px-20 pt-10 ${typing === null ? 'pb-28' : 'pb-20'}`}>
          {/* The grabber and the title row are the handle: dragged down, the sheet follows. */}
          <div data-sheet-handle onPointerDown={drag} className="-mx-20 -mt-10 flex touch-none select-none flex-col gap-14 px-20 pt-10">
            {/* The grabber, 36 × 5 --line radius 3; no spacing token for either (DESIGN §10.28). */}
            <svg aria-hidden="true" viewBox="0 0 36 5" width="36" height="5" className="shrink-0 self-center fill-line">
              <rect width="36" height="5" rx="2.5" />
            </svg>
            <div className="flex items-center justify-between gap-12">
              <div className="flex min-w-0 items-center gap-4">
                {back !== undefined && (
                  <button type="button" aria-label="Back" onClick={() => change(back, 'back')} className="focus-ring -ml-12 flex size-tap shrink-0 items-center justify-center text-ink-secondary">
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
          {/* What a step slides; the handle and title stay. */}
          <div ref={content} data-sheet-step className="flex min-h-0 flex-1 flex-col gap-14">
            {head}
            {/* Inset 4, so a control's ring is not clipped by the scroll. What does not fit scrolls:
                nothing in it shrinks, or a button is squeezed under its 44 (assertion 20). */}
            <div ref={list} data-sheet-body className="-m-4 flex min-h-0 flex-1 flex-col gap-14 overflow-y-auto p-4 *:shrink-0">
              {children}
            </div>
            {/* --surface, so the rows it uncovers do not show through it while it rides. */}
            {footer !== undefined && (
              // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: ends a finger's hold; by keyboard the field's blur ends typing
              <div ref={foot} data-sheet-foot onPointerDownCapture={() => typing !== null && press(settle)} onClick={() => typing !== null && settle()} className="flex flex-col gap-14 bg-surface">
                {footer}
              </div>
            )}
          </div>
        </div>
        <div className="contents *:data-closing:absolute *:data-closing:inset-x-0 *:data-closing:bottom-0" onPointerDownCapture={() => press()}>
          <Keypad open={typing !== null} decimal={typing?.decimal ?? true} onKey={onKey} />
        </div>
        </SheetKeys.Provider>
        </SheetChange.Provider>
        </SheetBox.Provider>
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
