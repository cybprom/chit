// 06-add-expense-sheet-paid-by and -sheet-several-payers: one sheet in two steps. Pick the one
// person who paid, or "Several people paid": tick everyone who paid and say what each put in.
// Checkboxes, as people opt in here (DESIGN §10.9).
import type { MemberId } from 'chit-ledger'
import { type RefObject, useId, useState } from 'react'
import { paidCommand } from '../commands.ts'
import { amount } from '../format.ts'
import type { Face } from '../people.ts'
import { Command } from '../ui/Command.tsx'
import { ChevronRight, Users } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { listItem } from '../ui/ListSection.tsx'
import { SheetFrame, SheetList, useSheetChange, useSheetClose } from '../ui/Sheet.tsx'
import { PersonCell, SmallInput, RunningTotal } from '../ui/SheetParts.tsx'
import { Tick } from '../ui/Toggle.tsx'
import { Sentence } from '../ui/Words.tsx'
import { count, type PayerDraft, payerGap, payersOf, typed } from './add-expense-model.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export type SheetPerson = { readonly id: MemberId; readonly name: string; readonly short: string; readonly face: Face }

type Props = {
  people: readonly SheetPerson[]
  payers: PayerDraft
  amountMinor: number
  digits: number
  onPick: (payers: PayerDraft) => void
  onClose: () => void
  returnTo: RefObject<HTMLElement | null>
}

function PayerRow({ person, ticked, value, onTick, onType, digits, last }: { person: SheetPerson; ticked: boolean; value: string; onTick: () => void; onType: (text: string) => void; digits: number; last: boolean }) {
  const nameId = useId()
  return (
    <li className={`flex items-center gap-10 ${listItem(last)}`}>
      <button
        type="button"
        aria-pressed={ticked}
        aria-labelledby={nameId}
        onClick={onTick}
        className={`focus-ring flex min-h-tap min-w-0 flex-1 items-center gap-10 rounded-tile px-4 py-6 text-left ${RELEASE} hover:bg-field active:bg-selected`}
      >
        <Tick on={ticked} shape="check" />
        <PersonCell id={nameId} lead={<Initials face={person.face} size="dense" />} name={person.name} />
      </button>
      {ticked && <SmallInput value={value} onChange={onType} labelledBy={nameId} placeholder={amount(0, digits)} decimal={digits > 0} />}
    </li>
  )
}

function Several({ people, draft, digits, onChange }: { people: readonly SheetPerson[]; draft: Readonly<Record<MemberId, string>>; digits: number; onChange: (draft: Readonly<Record<MemberId, string>>) => void }) {
  const tick = (id: MemberId) => {
    if (id in draft) onChange(Object.fromEntries(Object.entries(draft).filter(([key]) => key !== id)))
    else onChange({ ...draft, [id]: '' })
  }
  return (
    <>
      <p className="type-body text-ink-secondary">Tick everyone who paid, then say how much each put in.</p>
      <ul>
        {people.map((p, i) => (
          <PayerRow
            key={p.id}
            person={p}
            ticked={p.id in draft}
            value={draft[p.id] ?? ''}
            onTick={() => tick(p.id)}
            onType={(text) => onChange({ ...draft, [p.id]: typed(text, digits) })}
            digits={digits}
            last={i === people.length - 1}
          />
        ))}
      </ul>
    </>
  )
}

// Under the list with the button, so both stay in view over the keypad (DESIGN §3, SHEET FIELD).
function PaidTotal({ draft, amountMinor, digits, ids }: { draft: Readonly<Record<MemberId, string>>; amountMinor: number; digits: number; ids: readonly MemberId[] }) {
  const gap = payerGap(payersOf({ amounts: draft }, amountMinor, ids, digits), amountMinor)
  return (
    <RunningTotal
      left={[{ figure: amount(amountMinor - gap, digits) }, ' of ', { figure: amount(amountMinor, digits) }, ' paid']}
      gap={gap === 0 ? null : [{ figure: amount(Math.abs(gap), digits) }, gap > 0 ? ' to go' : ' over']}
    />
  )
}

function UsePayers({ draft, amountMinor, digits, ids, onPick }: { draft: Readonly<Record<MemberId, string>>; amountMinor: number; digits: number; ids: readonly MemberId[]; onPick: (payers: PayerDraft) => void }) {
  const close = useSheetClose()
  const payers = payersOf({ amounts: draft }, amountMinor, ids, digits)
  const ticked = payers.length
  const gap = payerGap(payers, amountMinor)
  const done = { words: ticked === 1 ? 'Done' : `Use these ${count(ticked)} payers`, ready: true }
  const command = ticked === 0 ? { words: 'Tick who paid', ready: false } : amountMinor < 1 ? { words: 'Type an amount', ready: false } : paidCommand(gap, digits, done)
  const use = () => {
    if (!command.ready) return
    const [only] = payers
    close(() => onPick(ticked === 1 && only !== undefined ? { member: only.member } : { amounts: draft }))
  }
  return <Command command={command} onClick={use} />
}

export function PaidBySheet({ people, payers, amountMinor, digits, onPick, onClose, returnTo }: Props) {
  const [several, setSeveral] = useState(!('member' in payers))
  const [draft, setDraft] = useState<Readonly<Record<MemberId, string>>>(() => ('member' in payers ? { [payers.member]: '' } : payers.amounts))
  const current = 'member' in payers ? payers.member : ''
  const title = several ? (amountMinor > 0 ? <Sentence parts={['Who paid ', { figure: amount(amountMinor, digits) }, '?']} /> : 'Who paid?') : 'Who paid?'
  return (
    <SheetFrame
      title={title}
      onClose={onClose}
      returnTo={returnTo}
      tall={several}
      back={several ? () => setSeveral(false) : undefined}
      footer={
        several ? (
          <>
            <PaidTotal draft={draft} amountMinor={amountMinor} digits={digits} ids={people.map((p) => p.id)} />
            <UsePayers draft={draft} amountMinor={amountMinor} digits={digits} ids={people.map((p) => p.id)} onPick={onPick} />
          </>
        ) : undefined
      }
    >
      {several ? (
        <Several people={people} draft={draft} digits={digits} onChange={setDraft} />
      ) : (
        <>
          <SheetList
            rows={people.map((p) => ({ key: p.id, name: p.name, lead: <Initials face={p.face} size="header" /> }))}
            current={current}
            onPick={(id) => onPick({ member: id })}
          />
          <SeveralButton onStep={() => setSeveral(true)} />
        </>
      )}
    </SheetFrame>
  )
}

// A step into the same sheet: the new content slides in from the right (DESIGN §3 Motion 14).
function SeveralButton({ onStep }: { onStep: () => void }) {
  const change = useSheetChange()
  return (
          <button
            type="button"
            onClick={() => change(onStep, 'forward')}
            className={`focus-ring flex min-h-tap shrink-0 items-center gap-12 rounded-tile bg-field px-14 py-12 text-left text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}
          >
            <Users size={18} />
            <span className="min-w-0 flex-1 truncate type-row-name-move">Several people paid</span>
            <span className="text-ink-secondary">
              <ChevronRight size={16} />
            </span>
          </button>
  )
}
