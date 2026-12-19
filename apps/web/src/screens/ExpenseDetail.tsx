// Expense detail (07-expense-2, -4, -5, -6): the expense, its details, and what happened in
// causal order with no clock (assertion 15). Remove happens at once and Put it back undoes
// it: no confirmation (assertion 21). Nothing here is a money move, so no terracotta.
import type { ExpenseId, GroupId } from 'chit-ledger'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { currencyOf } from '../format.ts'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useSync, useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { choosePath, editPath, groupPath, navigate } from '../route.ts'
import { shownValues } from '../expense.ts'
import { AttendCard } from '../ui/AttendCard.tsx'
import { Archive, CircleSlash } from '../ui/icons.tsx'
import { useFresh, useShift } from '../ui/in-place.ts'
import { Initials, InitialsStack } from '../ui/Initials.tsx'
import { strike } from '../ui/motion.ts'
import { ListSection, listItem } from '../ui/ListSection.tsx'
import { OneItem, rowLabel } from '../ui/OneItem.tsx'
import { Page } from '../ui/Page.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Sentence, StrikeLine, textOf, Words } from '../ui/Words.tsx'
import { isoDate } from '../when.ts'
import { inputOf } from './add-expense-model.ts'
import { type DetailActions, type ExpenseScreen, expenseScreen } from './expense-model.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const BUTTON = `focus-ring flex h-button items-center justify-center rounded-pill type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`

// A row of the details list: label left, value right, as the add form's rows without the
// chevron, since nothing here opens.
function Detail({ label, value, children, last = false }: { label: string; value: string; children: ReactNode; last?: boolean }) {
  return (
    <li className={listItem(last)}>
      <OneItem label={rowLabel(label, value, null)} className="flex min-h-tap items-center gap-10 px-12 py-6">
        <span className="shrink-0 type-body text-ink-secondary">{label}</span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-8 type-row-name-move text-ink">{children}</span>
      </OneItem>
    </li>
  )
}

// Edit (confirm) with Remove (secondary) beside it, as Add sits beside a move on the balance;
// removed, Put it back alone (DESIGN §3 States).
function Actions({ actions, onEdit, onRemove, onRestore }: { actions: DetailActions; onEdit: () => void; onRemove: () => void; onRestore: () => void }) {
  // The buttons that take the pressed one's place fade in (DESIGN §3 Motion 16).
  const row = useRef<HTMLDivElement>(null)
  useFresh(actions.kind, row)
  const first = useRef(actions.kind)
  // The button pressed goes away; focus moves to the one that undoes it.
  useEffect(() => {
    if (first.current === actions.kind) return
    first.current = actions.kind
    row.current?.querySelector('button')?.focus()
  }, [actions.kind])
  if (actions.kind === 'removed') {
    return <div ref={row}>{actions.restore && <button type="button" onClick={onRestore} className={`${BUTTON} w-full border-ink bg-surface px-24`}>Put it back</button>}</div>
  }
  return (
    <div ref={row} className="flex gap-10">
      {actions.edit && (
        <button type="button" onClick={onEdit} className={`${BUTTON} min-w-0 flex-1 border-ink bg-surface px-24`}>
          Edit
        </button>
      )}
      <button type="button" onClick={onRemove} className={`${BUTTON} bg-surface px-28 ${actions.edit ? 'shrink-0' : 'w-full'}`}>
        Remove
      </button>
    </div>
  )
}

function Head({ screen }: { screen: ExpenseScreen }) {
  // Removed, the head drops to --ink-secondary as 07-expense-5 draws it, a colour, not an
  // opacity; the amount alone is struck through (DESIGN §3 Motion 13).
  const ink = screen.removed ? 'text-ink-secondary' : 'text-ink'
  // Removed or put back while this shows, the line is drawn across or back out; it stays
  // until it has gone. The colour changes at once.
  const [was, setWas] = useState(screen.removed)
  const [leaving, setLeaving] = useState(false)
  if (was !== screen.removed) {
    setWas(screen.removed)
    setLeaving(!screen.removed)
  }
  const figure = useRef<HTMLSpanElement>(null)
  const drawn = useRef(was)
  useLayoutEffect(() => {
    if (drawn.current === was) return
    drawn.current = was
    const line = figure.current?.querySelector('[data-strike]')
    const motion = line ? strike(line, was) : null
    if (was) return
    if (motion === null) setLeaving(false)
    else motion.finished.then(() => setLeaving(false), () => undefined)
  }, [was])
  return (
    <section className="flex flex-col gap-6">
      <h1 data-title className={`type-title break-words ${ink}`}>{screen.title}</h1>
      <OneItem label={screen.spoken} className="flex items-center gap-4">
        <span className="type-symbol-move text-ink-secondary">{screen.glyph}</span>
        <span ref={figure} data-figure className={`relative type-move ${ink}`}>
          {screen.amount}
          {(screen.removed || leaving) && <StrikeLine />}
        </span>
      </OneItem>
      {screen.original !== null && (
        <p className="type-secondary text-ink-secondary">
          <Sentence parts={screen.original} />
        </p>
      )}
    </section>
  )
}

function DetailOf({ ledger, expense }: { ledger: Ledger; expense: ExpenseId }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const { replica } = ledger
  const me = replica.member
  const [today] = useState(() => isoDate(new Date()))
  const writing = useRef(false)
  const e = view.expenses.find((x) => x.id === expense)
  // Unsent lines speak only while this phone has no live sync (DESIGN §4 causal sync language).
  const unsent = (event: string) => sync.status.state !== 'live' && replica.held(event)
  const screen = e === undefined ? null : expenseScreen(view, me, e, today, unsent)
  // Removed, the quiet card fades in and what is under it slides down to make room; put back,
  // it goes at once and they slide back up (DESIGN §3 Motion 16).
  const removed = screen?.removed ?? false
  const note = useFresh<HTMLParagraphElement>(removed)
  const grows = useRef<HTMLDivElement>(null)
  useShift(grows, removed)
  if (e === undefined || screen === null) return null

  const write = (run: () => Promise<void>) => async () => {
    if (writing.current) return
    writing.current = true
    try {
      await run()
    } catch {
      // Refused writes write nothing; the screen already shows what is true.
    } finally {
      writing.current = false
    }
  }
  const remove = write(() => ownWrite(replica, () => replica.removeExpense(expense)))
  const restore = write(async () => {
    const values = shownValues(e)
    if (values === null) return
    const input = inputOf(values, view.members.map((m) => m.id), currencyOf(values.money.currency).digits, view.group?.currency ?? '')
    if (input !== undefined) await ownWrite(replica, () => replica.restoreExpense(expense, input))
  })

  return (
    <Page
      trail={trails.expense(replica.group, screen.group, screen.title)}
      detail
      bottom={
        <>
          {screen.actions !== null && (
            <Actions actions={screen.actions} onEdit={() => navigate(editPath(replica.group, expense))} onRemove={remove} onRestore={restore} />
          )}
          <GroupFooter ledger={ledger} />
        </>
      }
    >
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      {/* What a chosen version grows into (DESIGN §3 Motion 3). No control but the dark card's. */}
      <div ref={grows} data-grows className="flex flex-col gap-20">
        <Head screen={screen} />
        {/* A quiet card (DESIGN §3 Surface): removed is not contested, so never the dark card. */}
        {screen.removedNote !== null && (
          <p ref={note} className="flex items-center gap-10 rounded-row border border-line bg-surface p-16 type-body text-ink-secondary">
            <Archive size={16} />
            <span className="min-w-0">{screen.removedNote}</span>
          </p>
        )}
        {screen.contested !== null && (
          <AttendCard title={screen.contested.title} body={screen.contested.body} action={screen.contested.action} onAction={() => navigate(choosePath(replica.group, expense))} />
        )}
        {/* Counts for nothing, and only an edit can fix it: a quiet card, never the dark one (08-not-counted; DESIGN §10.11). */}
        {screen.uncounted !== null && (
          <p className="flex items-start gap-10 rounded-row border border-line bg-surface p-16 type-body text-ink">
            <span className="text-ink-secondary">
              <CircleSlash size={18} />
            </span>
            <span className="min-w-0">{screen.uncounted}</span>
          </p>
        )}
        <ul data-shift="details" className="rounded-card bg-surface px-4">
          <Detail label="When" value={screen.when}>
            <span className="truncate">
              <Words text={screen.when} />
            </span>
          </Detail>
          <Detail label="Paid by" value={textOf(screen.paidBy.words)}>
            {screen.paidBy.faces.length === 1 && screen.paidBy.faces[0] !== undefined ? (
              <Initials face={screen.paidBy.faces[0]} size="value" />
            ) : (
              <InitialsStack faces={screen.paidBy.faces} more={screen.paidBy.more} size="inline" on="surface" />
            )}
            <span className="truncate">
              <Sentence parts={screen.paidBy.words} />
            </span>
          </Detail>
          <Detail label="Split" value={screen.split}>
            <span className="truncate">
              <Words text={screen.split} />
            </span>
          </Detail>
          <Detail label="Your share" value={screen.share} last={screen.extra === null}>
            <span className="type-figure-plain">{screen.share}</span>
          </Detail>
          {screen.extra !== null && (
            <Detail label={screen.extra.label} value={screen.extra.value} last>
              <span className="truncate">{screen.extra.value}</span>
            </Detail>
          )}
        </ul>
        <div data-shift="history">
        <ListSection label="What happened">
          <ol data-history className="rounded-card bg-surface px-4">
            {screen.lines.map((line, i) => (
              <li key={line.key} className={listItem(i === screen.lines.length - 1)}>
                <div className="flex items-start gap-12 px-12 py-8">
                  <Initials face={line.face} size="inline" />
                  <p className="min-w-0 flex-1 type-body text-ink">
                    <Sentence parts={line.parts} />
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </ListSection>
        </div>
      </div>
    </Page>
  )
}

// Until storage is open, for a group this device is not in, or an expense it does not hold:
// --page only (DESIGN §10.10).
export default function ExpenseDetail({ group, expense }: { group: GroupId; expense: ExpenseId }) {
  const ledger = useLedger(group)
  return ledger ? <DetailOf ledger={ledger} expense={expense} /> : null
}
