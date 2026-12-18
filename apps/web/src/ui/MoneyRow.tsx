// The rows of a balance (05-balance-*). A row is washed only when handed the screen's
// signal (DESIGN §10.1); the signal decides the look, never the row.
import type { ReactNode } from 'react'
import type { ActionSignal } from '../obligation.ts'
import type { Face } from '../people.ts'
import { ArrowRightLeft, ChevronDown, ChevronRight, ChevronUp } from './icons.tsx'
import { Initials, type InitialsSize, InitialsStack } from './Initials.tsx'
import { Link } from './Link.tsx'
import { LIST_ITEM, listItem } from './ListSection.tsx'
import { OneItem, rowLabel } from './OneItem.tsx'
import { signalWash } from './signal.ts'
import { type Segment, Sentence, StrikeLine, textOf, Words } from './Words.tsx'

// Neutral rows are divided by 1px --line in the gap between them, the last with none
// (DESIGN §3 Lists); washed rows are cards 6 apart (DESIGN §3 Surface).
const NEUTRAL = 'flex items-center gap-12 px-12 py-8'
const WASHED = 'flex items-center gap-12 rounded-row px-12 py-14'
const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// A row that opens something: the row states of DESIGN §3 States, the ring outside it.
// The radius is the selected row's, so the fill keeps inside the list's corners.
const NEUTRAL_LINK = `focus-ring flex items-center gap-12 rounded-tile px-12 py-8 ${RELEASE} hover:bg-field active:bg-selected`

// `last`, when given, places the hairline itself: rows folded behind "N more" are a second
// list, and the line runs across the join (DESIGN §3 Lists).
// `label`: the row said whole, when it opens nothing; a link already reads whole.
type RowProps = { label: string; lead: ReactNode; title: ReactNode; line: ReactNode; amount: string | null; signal: ActionSignal | undefined; href?: string | undefined; trail?: ReactNode; quiet?: boolean; struck?: boolean; last?: boolean | undefined; wrap?: boolean; note?: string | null | undefined }

// `wrap`: a line that is a sentence wraps rather than lose its end (DESIGN §3 Long content).
// `quiet`: its words and figure in --ink-secondary, as a row from before a settlement.
// `struck`: a removed expense, quiet with a line through its amount (07-expense-5, DESIGN §3 Motion 13).
function Row({ label, lead, title, line, amount, signal, href, trail, quiet = false, struck = false, last, wrap = false, note }: RowProps) {
  const item = last === undefined ? LIST_ITEM : listItem(last)
  const ink = quiet || struck ? 'text-ink-secondary' : 'text-ink'
  const content = (
    <>
      {lead}
      <div className="flex min-w-0 flex-1 flex-col">
        <span data-name className={`truncate ${signal ? 'type-row-name-move' : 'type-row-name'} ${ink}`}>{title}</span>
        {line !== null && <span className={`${wrap ? '' : 'truncate'} type-secondary ${signal ? 'text-ink' : 'text-ink-secondary'}`}>{line}</span>}
      </div>
      {amount !== null && (
        <span data-amount className={`shrink-0 ${signal ? 'type-row-figure-move' : 'type-row-figure'} ${ink} ${struck ? 'relative' : ''}`}>
          {amount}
          {struck && <StrikeLine />}
        </span>
      )}
      {trail}
    </>
  )
  if (href === undefined)
    return (
      <li className={signal ? '' : item}>
        <OneItem label={label} className={signal ? `${WASHED} ${signalWash(signal)}` : NEUTRAL}>
          {content}
        </OneItem>
      </li>
    )
  // A washed row keeps its wash under the pointer: the signal does not flicker (DESIGN §10, local).
  // A note is a sentence under the row, inside its hairlines (a late arrival, §10.18).
  return (
    <li className={signal ? '' : item}>
      <Link href={href} className={signal ? `focus-ring ${WASHED} ${signalWash(signal)}` : NEUTRAL_LINK}>
        {content}
      </Link>
      {note && <p className="px-12 pt-4 pb-8 type-secondary text-ink-secondary">{note}</p>}
    </li>
  )
}

// A group on the list (02-groups-*): who is in it, a line saying which way the money goes
// (assertion 08), the figure if one means anything, and a chevron: the row opens the group.
export function GroupRow({
  href,
  name,
  faces,
  more,
  line,
  amount,
  signal,
}: { href: string; name: string; faces: readonly Face[]; more: number; line: string; amount: string | null; signal?: ActionSignal | undefined }) {
  return (
    <Row
      href={href}
      label={rowLabel(name, line, amount)}
      lead={<InitialsStack faces={faces} more={more} size="inline" on={signal ? 'wash' : 'surface'} />}
      title={name}
      line={line}
      amount={amount}
      signal={signal}
      trail={
        <span className={signal ? 'text-ink' : 'text-ink-secondary'}>
          <ChevronRight size={16} />
        </span>
      }
    />
  )
}

// A person and what is between you: the name, a direction line (assertion 08), the amount.
// Also an expense in Recent and the history, which opens its detail.
export function PersonRow({
  face,
  name,
  line,
  amount,
  signal,
  size = 'row',
  href,
  quiet = false,
  struck = false,
  last,
  note,
}: {
  face: Face
  name: string
  line: string | null
  amount: string
  signal?: ActionSignal | undefined
  size?: InitialsSize
  href?: string | undefined
  quiet?: boolean
  struck?: boolean
  last?: boolean | undefined
  note?: string | null | undefined
}) {
  return <Row label={rowLabel(name, line, amount)} lead={<Initials face={face} size={size} />} title={name} line={line} amount={amount} signal={signal} href={href} quiet={quiet} struck={struck} last={last} note={note} />
}

// Four or more of your moves, or the plan's payment standing for every balance it replaces,
// as one washed row (assertion 03, DESIGN §10.34). Money in its line is a figure (§6 ruling 1).
export function SummaryRow({ title, line, amount, signal, href }: { title: string; line: readonly Segment[]; amount: string | null; signal: ActionSignal; href?: string | undefined }) {
  return (
    <Row
      label={rowLabel(title, textOf(line), amount)}
      lead={
        <span aria-hidden="true" className="flex size-initials-row shrink-0 items-center justify-center rounded-pill bg-field text-ink-secondary">
          <ArrowRightLeft size={16} />
        </span>
      }
      title={<Words text={title} />}
      line={<Sentence parts={line} />}
      amount={amount}
      signal={signal}
      href={href}
      wrap
    />
  )
}

// The quiet owed-to-you list when it is long: one line per person (06-add-expense-saved-2).
export function CompactRow({ face, name, line, amount, last }: { face: Face; name: string; line: string; amount: string; last?: boolean | undefined }) {
  return (
    <li className={last === undefined ? LIST_ITEM : listItem(last)}>
      <OneItem label={rowLabel(name, line, amount)} className="flex items-center gap-10 px-10 py-4">
        <Initials face={face} size="value" />
        <span className="min-w-0 flex-1 truncate type-row-name text-ink">{name}</span>
        <span className="shrink-0 type-secondary text-ink-secondary">{line}</span>
        <span className="shrink-0 type-row-figure text-ink">{amount}</span>
      </OneItem>
    </li>
  )
}

// Opens the rows behind a summary row, and folds them again. A row control (DESIGN §3 States).
export function Disclosure({ open, onToggle, closed, opened }: { open: boolean; onToggle: () => void; closed: string; opened: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="focus-ring flex min-h-tap w-full items-center gap-8 rounded-row px-14 py-12 text-left type-secondary text-ink-secondary transition-colors duration-(--duration-release) ease-release hover:bg-field active:bg-selected"
    >
      {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      <span className="min-w-0">
        <Words text={open ? opened : closed} />
      </span>
    </button>
  )
}

// The summary row's expansion: height, then the rows fade in (DESIGN §3 Motion).
export function Expand({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="expand" data-expand data-open={open || undefined}>
      <div className="min-h-0 overflow-hidden" inert={!open}>
        {children}
      </div>
    </div>
  )
}
