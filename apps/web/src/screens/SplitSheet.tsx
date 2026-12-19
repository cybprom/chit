// 06-add-expense-split-equally, -exact-left-to-assign, -percentage: one sheet, three modes.
// Equally: tap to leave someone out; every share is the core's, so the extra cents land where
// the save will put them. By amount: the button holds what is unassigned until the sum is
// right, and the blanks can take the rest. By percentage: the same sheet in percent.
import type { MemberId, Share, SplitInput } from 'chit-ledger'
import { type RefObject, useId, useRef, useState } from 'react'
import { assignCommand, type FormCommand } from '../commands.ts'
import { amount } from '../format.ts'
import { Command } from '../ui/Command.tsx'
import { Initials } from '../ui/Initials.tsx'
import { useFresh, useShift } from '../ui/in-place.ts'
import { pop } from '../ui/motion.ts'
import { RollingAmount } from '../ui/RollingAmount.tsx'
import { listItem } from '../ui/ListSection.tsx'
import { SheetFrame, useSheetChange, useSheetClose } from '../ui/Sheet.tsx'
import { PersonCell, Progress, Segments, SmallInput, RunningTotal } from '../ui/SheetParts.tsx'
import { Tick } from '../ui/Toggle.tsx'
import { Sentence, textOf, Words } from '../ui/Words.tsx'
import {
  blanksOf,
  count,
  eachLine,
  fillBlanks,
  type Person,
  percentOf,
  percentText,
  type SplitDraft,
  type SplitMode,
  sharingOf,
  splitGap,
  splitInput,
  suggestedOf,
  typed,
  typedPercent,
  WHOLE,
} from './add-expense-model.ts'
import type { SheetPerson } from './PaidBySheet.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const MODES = [
  { value: 'equal', label: 'Equally' },
  { value: 'exact', label: 'By amount' },
  { value: 'percent', label: 'By percentage' },
] as const

type Props = {
  people: readonly SheetPerson[]
  me: MemberId
  draft: SplitDraft
  amountMinor: number
  digits: number
  // The shares the save would write now, from the core; null while there is nothing to split.
  preview: (split: SplitInput) => readonly Share[] | null
  onDone: (draft: SplitDraft) => void
  onClose: () => void
  returnTo: RefObject<HTMLElement | null>
}

const shareOf = (shares: readonly Share[] | null, id: MemberId): number | undefined => shares?.find((s) => s.member === id)?.amountMinor

function Equally({ people, me, draft, shares, digits, onChange }: { people: readonly SheetPerson[]; me: MemberId; draft: SplitDraft; shares: readonly Share[] | null; digits: number; onChange: (draft: SplitDraft) => void }) {
  // A line that wraps differently changes the sheet's height, which moves (DESIGN §3 Motion 14).
  const change = useSheetChange()
  const toggle = (id: MemberId) => change(() => onChange({ ...draft, left: draft.left.includes(id) ? draft.left.filter((x) => x !== id) : [...draft.left, id] }))
  const sharing = people.length - draft.left.length
  const named: readonly Person[] = people
  const each = shares === null ? null : eachLine(shares, named, me, digits)
  // Only the count and the line change; the rest of the words slide if the count's width moves
  // them (DESIGN §3 Motion 16).
  const counted = useFresh<HTMLSpanElement>(sharing)
  const line = useFresh<HTMLSpanElement>(each === null ? null : textOf(each))
  const under = useRef<HTMLDivElement>(null)
  useShift(under, sharing)
  return (
    <>
      <div className="flex items-center justify-between gap-12">
        <h3 className="type-section-label text-ink-secondary">Who’s sharing it?</h3>
        <button type="button" onClick={() => change(() => onChange({ ...draft, left: [] }))} className="focus-ring min-h-tap min-w-tap text-right type-section-label text-ink">
          Everyone
        </button>
      </div>
      <ul>
        {people.map((p, i) => {
          const on = !draft.left.includes(p.id)
          const share = amount(shareOf(shares, p.id) ?? 0, digits)
          return (
            <li key={p.id} className={listItem(i === people.length - 1)}>
              {/* Named as its words read at rest: a rolling share is columns, which a name from content would spell out. */}
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${p.name} ${on ? share : 'Left out'}`}
                onClick={(event) => {
                  pop(event.currentTarget.querySelector('[data-initials]'))
                  toggle(p.id)
                }}
                className={`focus-ring flex min-h-tap w-full items-center gap-10 rounded-tile px-4 py-6 text-left ${RELEASE} hover:bg-field active:bg-selected`}
              >
                <Tick on={on} shape="circle" />
                <PersonCell lead={<Initials face={p.face} size="dense" empty={!on} />} name={p.name} quiet={!on} />
                {/* The others' shares roll to their new figures; this one's comes and goes whole (DESIGN §3 Motion 12). */}
                {on ? (
                  <span className="shrink-0 type-secondary text-ink">
                    <RollingAmount amount={share} from={share} className="block type-figure-plain" />
                  </span>
                ) : (
                  <span className="shrink-0 type-secondary text-ink-secondary">Left out</span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <div ref={under} className="flex items-baseline justify-between gap-12 type-secondary text-ink-secondary">
        <span className="shrink-0">
          <span ref={counted} className="inline-block type-figure-plain">
            {sharing}
          </span>{' '}
          <span data-shift="rest" className="inline-block">
            <Words text={`of ${people.length} sharing`} />
          </span>
        </span>
        {each !== null && (
          <span ref={line} className="text-right">
            <Sentence parts={each} strong />
          </span>
        )}
      </div>
    </>
  )
}

function ByAmount({ people, draft, amountMinor, digits, onChange }: { people: readonly SheetPerson[]; draft: SplitDraft; amountMinor: number; digits: number; onChange: (draft: SplitDraft) => void }) {
  // An empty field suggests what the blanks would take (DESIGN §10.47).
  const hints = suggestedOf(draft, people.map((p) => p.id), amountMinor, digits)
  return (
    <ul>
      {people.map((p, i) => (
        <AmountRow key={p.id} person={p} last={i === people.length - 1} value={draft.amounts[p.id] ?? ''} placeholder={hints[p.id] ?? amount(0, digits)} decimal={digits > 0} onType={(text) => onChange({ ...draft, amounts: { ...draft.amounts, [p.id]: typed(text, digits) } })} />
      ))}
    </ul>
  )
}

// Under the list with Done, so both stay in view over the keypad (DESIGN §3, SHEET FIELD).
function AmountTotal({ people, me, draft, amountMinor, digits, onChange }: { people: readonly SheetPerson[]; me: MemberId; draft: SplitDraft; amountMinor: number; digits: number; onChange: (draft: SplitDraft) => void }) {
  const ids = people.map((p) => p.id)
  const gap = splitGap(splitInput(draft, ids, digits), amountMinor)
  const blanks = blanksOf(draft, ids, digits)
  const [only] = blanks
  const left = { figure: amount(Math.abs(gap), digits) }
  const fill =
    gap > 0 && only !== undefined
      ? blanks.length === 1
        ? ['Put the ', left, ` on ${only === me ? 'your' : `${people.find((p) => p.id === only)?.short ?? ''}’s`} share`]
        : ['Split the ', left, ` between the ${count(blanks.length)} left blank`]
      : null
  const shape = fill === null ? '' : fill.filter((part) => typeof part === 'string').join('')
  const offer = useFresh<HTMLButtonElement>(shape)
  return (
    <RunningTotal
      left={[{ figure: amount(amountMinor - gap, digits) }, ' of ', { figure: amount(amountMinor, digits) }, ' assigned']}
      gap={gap === 0 ? null : [left, gap > 0 ? ' to go' : ' over']}
      shape={shape}
    >
      <Progress done={amountMinor > 0 ? (amountMinor - gap) / amountMinor : 0} />
      {fill !== null && (
        <button ref={offer} type="button" onClick={() => onChange(fillBlanks(draft, ids, amountMinor, digits))} className="focus-ring min-h-tap self-start text-left type-section-label text-ink">
          <Sentence parts={fill} />
        </button>
      )}
    </RunningTotal>
  )
}

function AmountRow({ person, last, value, placeholder, onType, aside, suffix, decimal = true }: { person: SheetPerson; last: boolean; value: string; placeholder: string; onType: (text: string) => void; aside?: string | undefined; suffix?: string; decimal?: boolean }) {
  const nameId = useId()
  return (
    <li className={`flex min-h-tap items-center gap-10 px-4 ${listItem(last)}`}>
      <PersonCell id={nameId} lead={<Initials face={person.face} size="dense" />} name={person.name} />
      {aside !== undefined && (
        <span className="shrink-0 type-secondary text-ink-secondary">
          <span className="type-figure-plain">{aside}</span>
        </span>
      )}
      <SmallInput value={value} onChange={onType} labelledBy={nameId} placeholder={placeholder} suffix={suffix} decimal={decimal} />
    </li>
  )
}

function ByPercent({ people, draft, amountMinor, digits, shares, onChange }: { people: readonly SheetPerson[]; draft: SplitDraft; amountMinor: number; digits: number; shares: readonly Share[] | null; onChange: (draft: SplitDraft) => void }) {
  // Until it comes to 100% the core has no split to give; each row then shows its share
  // rounded down, worked in integers.
  const rough = (bp: number): number => Math.floor((amountMinor * bp) / WHOLE)
  const hints = suggestedOf(draft, people.map((p) => p.id), amountMinor, digits)
  return (
    <ul>
      {people.map((p, i) => {
        const bp = percentOf(draft.percents[p.id] ?? '')
        return (
          <AmountRow
            key={p.id}
            person={p}
            last={i === people.length - 1}
            value={draft.percents[p.id] ?? ''}
            placeholder={hints[p.id] ?? '0'}
            suffix="%"
            aside={bp > 0 ? amount(shareOf(shares, p.id) ?? rough(bp), digits) : undefined}
            onType={(text) => onChange({ ...draft, percents: { ...draft.percents, [p.id]: typedPercent(text) } })}
          />
        )
      })}
    </ul>
  )
}

function PercentTotal({ people, draft, amountMinor, digits }: { people: readonly SheetPerson[]; draft: SplitDraft; amountMinor: number; digits: number }) {
  const gap = splitGap(splitInput(draft, people.map((p) => p.id), digits), amountMinor)
  return (
    <RunningTotal
      left={[{ figure: `${percentText(WHOLE - gap)}%` }, ' of ', { figure: amount(amountMinor, digits) }]}
      gap={gap === 0 ? null : [{ figure: `${percentText(Math.abs(gap))}%` }, gap > 0 ? ' to go' : ' over']}
    />
  )
}

function DoneButton({ command, onDone }: { command: FormCommand; onDone: () => void }) {
  const close = useSheetClose()
  return <Command command={command} onClick={() => command.ready && close(onDone)} />
}

// A mode changes the sheet's height, which moves (DESIGN §3 Motion 14).
function Modes({ value, onChange }: { value: SplitMode; onChange: (mode: SplitMode) => void }) {
  const change = useSheetChange()
  return <Segments<SplitMode> options={MODES} value={value} onChange={(mode) => change(() => onChange(mode))} />
}

export function SplitSheet({ people, me, draft: initial, amountMinor, digits, preview, onDone, onClose, returnTo }: Props) {
  const [draft, setDraft] = useState(initial)
  const ids = people.map((p) => p.id)
  const split = splitInput(draft, ids, digits)
  const gap = splitGap(split, amountMinor)
  const valid = gap === 0 && sharingOf(split) > 0
  const shares = (draft.mode === 'equal' && sharingOf(split) > 0) || (draft.mode === 'percent' && valid) ? preview(split) : null
  const done: FormCommand = { words: 'Done', ready: true }
  const command: FormCommand =
    draft.mode === 'equal'
      ? sharingOf(split) === 0
        ? { words: 'Pick who shared', ready: false }
        : done
      : amountMinor < 1
        ? { words: 'Type an amount', ready: false }
        : assignCommand(gap, (n) => (draft.mode === 'percent' ? `${percentText(n)}%` : amount(n, digits)), done)
  const title = amountMinor > 0 ? <Sentence parts={['Split ', { figure: amount(amountMinor, digits) }]} /> : 'Split'
  return (
    <SheetFrame title={title} onClose={onClose} returnTo={returnTo} tall footer={
        <>
          {draft.mode === 'exact' && <AmountTotal people={people} me={me} draft={draft} amountMinor={amountMinor} digits={digits} onChange={setDraft} />}
          {draft.mode === 'percent' && <PercentTotal people={people} draft={draft} amountMinor={amountMinor} digits={digits} />}
          <DoneButton command={command} onDone={() => onDone(draft)} />
        </>
      }
    >
      <Modes value={draft.mode} onChange={(mode) => setDraft({ ...draft, mode })} />
      {draft.mode === 'equal' && <Equally people={people} me={me} draft={draft} shares={shares} digits={digits} onChange={setDraft} />}
      {draft.mode === 'exact' && <ByAmount people={people} draft={draft} amountMinor={amountMinor} digits={digits} onChange={setDraft} />}
      {draft.mode === 'percent' && <ByPercent people={people} draft={draft} amountMinor={amountMinor} digits={digits} shares={shares} onChange={setDraft} />}
    </SheetFrame>
  )
}
