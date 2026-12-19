// 06-add-expense-*: opens with the keypad up and the amount taking input; everything below is
// pre-answered (today, paid by you, split equally among everyone), so type-and-save is two
// taps. The save is local either way: nothing here knows about the network (assertion 19).
// Edit is the same form opened on what is there (07-expense-3-edit): "Was 42.50", "Save 46.00".
import { CURRENCIES, type ExpenseId, ExpenseError, exponentOf, type GroupId, type Payer, rateText, ratioOf, sameContent, type SplitInput, type Values } from 'chit-ledger'
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { addCommand } from '../commands.ts'
import { amount, currencies, currencyOf, spokenAmount } from '../format.ts'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useRateTable, useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { faceOf, stack } from '../people.ts'
import { expensePath, groupPath, navigate } from '../route.ts'
import { Command } from '../ui/Command.tsx'
import { Field, FieldBox, Input, SheetFieldBox } from '../ui/Field.tsx'
import { ChevronDown, ChevronRight } from '../ui/icons.tsx'
import { byKeyboard } from '../ui/modality.ts'
import { typeIn } from '../ui/motion.ts'
import { useFresh } from '../ui/in-place.ts'
import { Initials, InitialsStack } from '../ui/Initials.tsx'
import { Caret } from '../ui/Caret.tsx'
import { Keypad } from '../ui/Keypad.tsx'
import { listItem } from '../ui/ListSection.tsx'
import { Page } from '../ui/Page.tsx'
import { Sheet, SheetFrame } from '../ui/Sheet.tsx'
import { ageWords, converted, daysOld, rateDate, suggestedRate } from '../rates.ts'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { CancelBar, trails } from '../ui/TopBar.tsx'
import { type Segment, Sentence, Words } from '../ui/Words.tsx'
import { dateWords, isoDate } from '../when.ts'
import {
  currencyChoices,
  currencyInput,
  draftsOf,
  EVERYONE,
  entryText,
  type Key,
  minorOf,
  type PayerDraft,
  payerGap,
  payersOf,
  perHead,
  press,
  reDigit,
  shortNames,
  type SplitDraft,
  sharingOf,
  splitGap,
  splitInput,
  splitWords,
} from './add-expense-model.ts'
import { PaidBySheet, type SheetPerson } from './PaidBySheet.tsx'
import { SplitSheet } from './SplitSheet.tsx'
import { WhenSheet } from './WhenSheet.tsx'
import { expenseSaved } from '../install.ts'

const KEYS = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.'])
const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// Above 99,999.99 the amount steps down a role, as the hero total does (DESIGN §3 Long content).
const STEP_DOWN_FROM_DIGITS = 8

// The keypad stays where it is under a sheet; only the description puts it away.
type Picking = 'currency' | 'rate' | 'when' | 'payer' | 'split' | null

// A row of the details list (06-add-expense-*): its label, the value, a chevron; it opens a sheet.
// `wrap`: a value that is a sentence wraps rather than being cut (DESIGN §3 Long content).
// `chosen`: what a sheet set it to; a new choice fades in (DESIGN §3 Motion 16), a typed amount
// changing a figure in it does not.
function DetailRow({ label, children, onOpen, chosen, last = false, wrap = false }: { label: string; children: ReactNode; onOpen: (from: HTMLElement) => void; chosen?: unknown; last?: boolean; wrap?: boolean }) {
  const value = useFresh<HTMLSpanElement>(chosen)
  return (
    <li className={listItem(last)}>
      <button
        type="button"
        onClick={(event) => onOpen(event.currentTarget)}
        className={`focus-ring flex min-h-tap w-full items-center gap-10 rounded-tile px-12 py-6 text-left ${RELEASE} hover:bg-field active:bg-selected`}
      >
        <span className="shrink-0 type-body text-ink-secondary">{label}</span>
        <span ref={value} className={`flex min-w-0 flex-1 items-center justify-end gap-8 ${wrap ? 'text-right' : ''}`}>{children}</span>
        <span className="text-ink-secondary">
          <ChevronRight size={16} />
        </span>
      </button>
    </li>
  )
}

type Editing = { readonly id: ExpenseId; readonly values: Values }

// Where the rate came from, for the line under the amount: the feed's table, typed here, or
// the expense's own when editing (ADR-0006).
type RateSource = 'feed' | 'typed' | 'saved'

// A typed rate kept to a decimal.
const rateTyped = (text: string): string => text.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/^([^.]*\.)(.*)$/, (_, head: string, tail: string) => head + tail.replace(/\./g, ''))

// 06-add-expense-other-currency leaves the rate itself undrawn (DESIGN §10.14): a sheet with
// one field, the suggestion in it, its age said (owner, 2026-12-11).
function RateSheet({ from, to, rate, note, onUse, onClose, returnTo }: { from: string; to: string; rate: string; note: string; onUse: (rate: string) => void; onClose: () => void; returnTo: { current: HTMLElement | null } }) {
  const [text, setText] = useState(rate)
  const id = useId()
  const ready = ratioOf(text) !== undefined
  return (
    <SheetFrame title="Rate" onClose={onClose} returnTo={returnTo}>
      <Field label={`1 ${from} in ${to}`} htmlFor={id}>
        <SheetFieldBox>
          <Input id={id} value={text} onChange={(t) => setText(rateTyped(t))} fill="field" figures autoFocus onEnter={() => ready && onUse(text)} />
        </SheetFieldBox>
      </Field>
      <p className="type-secondary text-ink-secondary">{note}</p>
      <Command command={ready ? { words: 'Use this rate', ready: true } : { words: 'Type a rate', ready: false }} onClick={() => onUse(text)} />
    </SheetFrame>
  )
}

const byMember = (payers: readonly Payer[]): Payer[] => [...payers].sort((a, b) => (a.member < b.member ? -1 : a.member > b.member ? 1 : 0))

function ExpenseForm({ ledger, editing }: { ledger: Ledger; editing?: Editing | undefined }) {
  const view = useView(ledger)
  const me = ledger.replica.member
  const { group } = ledger.replica
  const back = () => navigate(editing ? expensePath(group, editing.id) : groupPath(group), { replace: true })
  const descriptionId = useId()

  const groupCode = view.group?.currency ?? ''
  const digitsOf = (code: string) => (code === groupCode ? currencyOf(code).digits : (exponentOf(code) ?? currencyOf(code).digits))
  const [start] = useState(() => (editing ? draftsOf(editing.values.money, view.members.map((m) => m.id), digitsOf(editing.values.money.currency)) : null))
  // Editing another currency opens on its own rate, exactly as it reads back (ADR-0006).
  const [saved] = useState(() => {
    const m = editing?.values.money
    return m?.rate !== undefined && m.rate.to === groupCode ? rateText(m.rate, m.currency)?.value : undefined
  })
  const [today] = useState(() => isoDate(new Date()))
  const [entry, setEntry] = useState(start?.entry ?? '')
  const [description, setDescription] = useState(editing?.values.words.description ?? '')
  const [date, setDate] = useState(editing?.values.words.date ?? today)
  const [payers, setPayers] = useState<PayerDraft>(start?.payers ?? { member: me })
  const [split, setSplit] = useState<SplitDraft>(start?.split ?? EVERYONE)
  const [keypad, setKeypad] = useState(true)
  const [picking, setPicking] = useState<Picking>(null)
  const [code, setCode] = useState(editing?.values.money.currency ?? groupCode)
  // Null while the field follows the table's suggestion.
  const [typedRate, setTypedRate] = useState<{ readonly rate: string; readonly source: RateSource } | null>(saved === undefined ? null : { rate: saved, source: 'saved' })
  const table = useRateTable(groupCode)
  const amountButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const saving = useRef(false)

  const foreign = code !== groupCode
  const glyph = currencyOf(code).glyph
  const digits = digitsOf(code)
  const suggestion = foreign && table !== undefined ? suggestedRate(table, code) : undefined
  const rate = foreign ? (typedRate?.rate ?? suggestion) : undefined
  const ratio = rate === undefined ? undefined : ratioOf(rate)
  const source: RateSource = typedRate?.source ?? 'feed'
  const age = table === undefined ? undefined : daysOld(rateDate(table, code), today)
  const people = [...view.members.filter((m) => m.id === me), ...view.members.filter((m) => m.id !== me)]
  const ids = people.map((p) => p.id)
  const short = shortNames(people, me)
  const sheetPeople: readonly SheetPerson[] = people.map((p) => ({ id: p.id, name: p.id === me ? 'You' : p.name, short: short(p.id), face: faceOf(view, p.id, p.id === me ? 'You' : p.name) }))
  const amountMinor = minorOf(entry, digits)
  const splitting: SplitInput = splitInput(split, ids, digits)
  const paying = payersOf(payers, amountMinor, ids, digits)
  const gap = splitGap(splitting, amountMinor)
  const command = addCommand({
    amountMinor,
    sharing: sharingOf(splitting),
    payerGap: 'member' in payers ? 0 : payerGap(paying, amountMinor),
    splitGap: gap,
    percent: splitting.kind === 'percent',
    digits,
    verb: editing ? 'Save' : 'Add',
    ...(foreign ? { code, noRate: ratio === undefined } : {}),
  })

  // An edit that keeps the amount, payers and who shared keeps the shares, odd cent and all,
  // as the core does; anything else gets the next rotation.
  const was = editing?.values.money
  const keeps = (input: SplitInput): boolean =>
    was !== undefined &&
    input.kind === 'equal' &&
    was.split.kind === 'equal' &&
    was.amountMinor === amountMinor &&
    sameContent(byMember(was.payers), byMember(paying)) &&
    sameContent([...input.members].sort(), was.split.shares.map((s) => s.member).sort())

  // The shares the save would write now: the core's split with its next rotation (assertion 22).
  const preview = (input: SplitInput) => {
    try {
      if (was !== undefined && keeps(input)) return was.split.shares
      return amountMinor > 0 && sharingOf(input) > 0 ? ledger.replica.sharesOf(amountMinor, input) : null
    } catch {
      return null
    }
  }
  const shares = splitting.kind === 'equal' ? preview(splitting) : null
  const head: readonly Segment[] | null = shares === null ? null : perHead(shares, people, me, digits)

  // A key that added a digit: the new one enters from below (DESIGN §3 Motion 7).
  const typed = useRef(false)
  const lastDigit = useRef<HTMLSpanElement>(null)
  const key = (k: Key) =>
    setEntry((current) => {
      const next = press(current, k, digits)
      if (next.length > current.length) typed.current = true
      return next
    })
  useLayoutEffect(() => {
    if (typed.current && lastDigit.current !== null) typeIn(lastDigit.current)
    typed.current = false
  })
  const typeAmount = () => {
    setKeypad(true)
    amountButton.current?.focus()
  }
  const open = (sheet: Exclude<Picking, null>) => (from: HTMLElement) => {
    opener.current = from
    setPicking(sheet)
  }
  const close = () => setPicking(null)

  const save = async () => {
    if (!command.ready || saving.current) return
    saving.current = true
    try {
      // Never without a rate in another currency (ADR-0006): the command is not ready without one.
      const input = { amountMinor, payers: paying, split: splitting, description: description.trim(), date, ...(foreign && ratio !== undefined ? { currency: code, rate: ratio } : {}) }
      if (editing === undefined) {
        await ownWrite(ledger.replica, () => ledger.replica.addExpense(input))
        expenseSaved()
      }
      else await ownWrite(ledger.replica, () => ledger.replica.editExpense(editing.id, { ...input, ...(editing.values.words.note === undefined ? {} : { note: editing.values.words.note }) }))
      back()
    } catch (error) {
      // Saving an edit that changes nothing writes nothing (ADR-0016), and is done.
      if (error instanceof ExpenseError && error.reason === 'no-change') back()
      else saving.current = false
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save

  // A hardware keyboard types into the amount too, while the keypad is up.
  useEffect(() => {
    if (!keypad || picking !== null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return
      if (KEYS.has(event.key) || event.key === ',') key(event.key === ',' ? '.' : (event.key as Key))
      else if (event.key === 'Backspace') key('del')
      else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement && event.target !== amountButton.current)) saveRef.current()
      else return
      event.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const shown = entry === '' ? amount(0, digits) : entryText(entry)
  const long = shown.replace(/\D/g, '').length >= STEP_DOWN_FROM_DIGITS
  const payerFaces = paying.map((p) => sheetPeople.find((s) => s.id === p.member)?.face).filter((f) => f !== undefined)
  const splitValue = splitWords(splitting, people.length, gap, digits)
  const known = new Set(CURRENCIES)
  const choices = currencyChoices(
    groupCode,
    view.expenses.filter((e) => e.status === 'live').map((e) => ({ currency: e.money.currency, added: e.added })),
    currencies().filter((c) => known.has(c.code) || c.code === groupCode),
  )
  const groupMoney = currencyOf(groupCode)
  const inGroup = foreign && rate !== undefined && amountMinor > 0 ? converted(amountMinor, code, groupCode, rate) : undefined
  const at = source === 'typed' ? 'your rate' : source === 'saved' ? 'the rate it was added at' : ageWords(age ?? 0)
  // A row like When, Paid by and Split, with their chevron (owner, 2026-12-11; DESIGN §10.44).
  // Null: no rate yet, which the row says in placeholder, where the command points (assertion 24).
  const rateValue: readonly Segment[] | null = !foreign
    ? null
    : ratio === undefined
      ? null
      : inGroup === undefined
        ? [`1 ${code} = `, { figure: rate ?? '' }, ` ${groupCode}`]
        : ['About ', { figure: `${groupMoney.glyph}${amount(inGroup, groupMoney.digits)}` }, ` at ${at}`]
  const rateNote =
    source === 'saved'
      ? 'The rate it was added at. Change it if it was wrong.'
      : source === 'typed' || age === undefined
        ? 'No rate is saved on this phone yet. Type the one you paid at.'
        : `${age === 0 ? 'From today’s rates' : `The newest rates on this phone, from ${age === 1 ? 'yesterday' : `${age} days ago`}`}. Change it if you paid at another.`

  return (
    <Page
      trail={
        editing
          ? trails.editExpense(group, view.group?.name ?? '', editing.id, editing.values.words.description.trim() || 'Expense')
          : trails.addExpense(group, view.group?.name ?? '')
      }
      form
      keypadUp={keypad}
      keypad={<Keypad open={keypad} onKey={key} decimal={digits > 0} />}
      bottom={
        <div className="flex flex-col gap-12">
          {/* Above the command, so it stays on screen with the keypad up (DESIGN §10.26). */}
          {head !== null && (
            <p data-per-head className="pb-4 text-center type-secondary text-ink-secondary">
              <Sentence parts={head} strong />
            </p>
          )}
          <Command command={command} onClick={save} />
          <GroupFooter ledger={ledger} />
        </div>
      }
    >
      <CancelBar title={editing ? 'Edit expense' : 'New expense'} onCancel={back} />
      <section className="flex flex-col items-center gap-6">
        <button type="button" aria-label={`Currency, ${code}`} onClick={(event) => open('currency')(event.currentTarget)} className="focus-ring group flex min-h-tap items-center rounded-pill">
          <span className={`flex items-center gap-6 rounded-pill bg-surface py-6 pr-10 pl-12 ${RELEASE} group-hover:bg-field group-active:bg-selected`}>
            <span className="type-section-label type-figure-plain text-ink">{code}</span>
            <span className="text-ink-secondary">
              <ChevronDown size={14} />
            </span>
          </span>
        </button>
        <button
          ref={amountButton}
          type="button"
          data-amount
          aria-label={`Amount, ${spokenAmount(shown, code)}`}
          // biome-ignore lint/a11y/noAutofocus: the screen opens with the amount taking input
          autoFocus
          onClick={typeAmount}
          className="focus-ring flex max-w-full min-w-0 items-center gap-4 rounded-tile"
        >
          <span className={`${long ? 'type-symbol-move' : 'type-symbol-entry'} text-ink-secondary`}>{glyph}</span>
          {/* Before the placeholder while nothing is typed, after the digits once they are. */}
          {keypad && entry === '' && <Caret />}
          <span className={`${long ? 'type-move' : 'type-entry'} ${entry === '' ? 'text-placeholder' : 'text-ink'}`}>
            {entry === '' ? (
              shown
            ) : (
              <>
                {shown.slice(0, -1)}
                <span key={entry.length} ref={lastDigit} className="inline-block">
                  {shown.slice(-1)}
                </span>
              </>
            )}
          </span>
          {/* Keyed by the entry, so each key restarts the blink and the caret shows while typing. */}
          {keypad && entry !== '' && <Caret key={entry} />}
        </button>
        {was !== undefined && was.amountMinor !== amountMinor && (
          <p data-was className="type-secondary text-ink-secondary">
            <Sentence parts={['Was ', { figure: amount(was.amountMinor, digitsOf(was.currency)) }]} />
          </p>
        )}

      </section>
      <Field label="What was it for?" htmlFor={descriptionId}>
        <FieldBox>
          <Input id={descriptionId} placeholder="Dinner, taxi, groceries…" value={description} onChange={setDescription} onFocus={() => setKeypad(false)} onBlur={() => { if (byKeyboard()) setKeypad(true) }} onEnter={save} />
        </FieldBox>
      </Field>
      <ul className="rounded-card bg-surface px-4">
        {foreign && (
          <DetailRow label="Rate" onOpen={open('rate')} wrap>
            <span className={`min-w-0 type-row-name-move ${rateValue === null ? 'text-placeholder' : 'text-ink'}`}>{rateValue === null ? 'Add one' : <Sentence parts={rateValue} />}</span>
          </DetailRow>
        )}
        <DetailRow label="When" onOpen={open('when')} chosen={date}>
          <span className="truncate type-row-name-move text-ink">
            <Words text={dateWords(date, today)} />
          </span>
        </DetailRow>
        <DetailRow label="Paid by" onOpen={open('payer')} chosen={JSON.stringify(payers)}>
          {'member' in payers ? (
            <>
              {payerFaces[0] !== undefined && <Initials face={payerFaces[0]} size="value" />}
              <span className="truncate type-row-name-move text-ink">{short(payers.member)}</span>
            </>
          ) : (
            <>
              <InitialsStack {...stack(payerFaces)} size="inline" on="surface" />
              <span className="truncate type-row-name-move text-ink">
                <Sentence parts={paying.flatMap((p, i): Segment[] => [`${i === 0 ? '' : ', '}${short(p.member)} `, { figure: amount(p.amountMinor, digits) }])} />
              </span>
            </>
          )}
        </DetailRow>
        <DetailRow label="Split" onOpen={open('split')} chosen={JSON.stringify(split)} last>
          {/* Nobody picked yet is said in the row itself, where the command's words point (assertion 24). */}
          <span className={`truncate type-row-name-move ${splitValue === null ? 'text-placeholder' : 'text-ink'}`}>
            <Words text={splitValue ?? 'Nobody picked yet'} />
          </span>
        </DetailRow>
      </ul>
      {picking === 'currency' && (
        <Sheet
          label="Currency"
          search="Search currencies"
          rows={[]}
          sections={[
            { label: 'Suggested', rows: choices.suggested.map((c) => ({ key: c.code, name: c.code, aside: c.name, line: c.line })) },
            { label: 'All currencies', rows: choices.rest.map((c) => ({ key: c.code, name: c.code, aside: c.name })) },
          ]}
          // The frame's "at that day's rate" would promise a historical rate; the rate is today's, fixed when added.
          note="Paid in another currency? Chit keeps the amount you typed and converts it for everyone at the rate fixed when you add it."
          current={code}
          onPick={(next) => {
            if (next !== code) {
              setEntry((current) => reDigit(current, digitsOf(next)))
              setTypedRate(null)
            }
            setCode(next)
            close()
          }}
          onClose={close}
          returnTo={opener}
        />
      )}
      {picking === 'rate' && (
        <RateSheet
          from={code}
          to={groupCode}
          rate={rate ?? ''}
          note={rateNote}
          onUse={(next) => {
            if (next !== rate) setTypedRate({ rate: next, source: 'typed' })
            close()
          }}
          onClose={close}
          returnTo={opener}
        />
      )}
      {picking === 'when' && <WhenSheet date={date} today={today} onPick={(d) => {
            setDate(d)
            close()
          }} onClose={close} returnTo={opener} />}
      {picking === 'payer' && <PaidBySheet people={sheetPeople} payers={payers} amountMinor={amountMinor} digits={digits} onPick={(p) => {
            setPayers(p)
            close()
          }} onClose={close} returnTo={opener} />}
      {picking === 'split' && <SplitSheet people={sheetPeople} me={me} draft={split} amountMinor={amountMinor} digits={digits} preview={preview} onDone={(d) => {
            setSplit(d)
            close()
          }} onClose={close} returnTo={opener} />}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function AddExpense({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  useAdding(ledger)
  return ledger ? <ExpenseForm ledger={ledger} /> : null
}

// While the new-expense form is open and on screen, the others see "… is adding something"
// (DESIGN flow 10, ADR-0013). A hidden tab is not adding, and its timers are throttled.
function useAdding(ledger: Ledger | undefined): void {
  useEffect(() => {
    if (ledger === undefined) return
    const say = () => ledger.driver.adding(document.visibilityState === 'visible')
    say()
    document.addEventListener('visibilitychange', say)
    return () => {
      document.removeEventListener('visibilitychange', say)
      ledger.driver.adding(false)
    }
  }, [ledger])
}

// The values are taken once, when the form opens, so a sync arriving mid-edit does not reset
// what is being typed. Only a live, uncontested expense can be edited (ADR-0016), and one in
// another currency only while its rate is to the group's currency (ADR-0006).
function EditOf({ ledger, expense }: { ledger: Ledger; expense: ExpenseId }) {
  const view = useView(ledger)
  const [values] = useState(() => {
    const e = view.expenses.find((x) => x.id === expense)
    return e?.status === 'live' && e.contested.length === 0 && currencyInput(e.money, view.group?.currency ?? '') !== undefined ? { money: e.money, words: e.words } : null
  })
  return values === null ? null : <ExpenseForm ledger={ledger} editing={{ id: expense, values }} />
}

export function EditExpense({ group, expense }: { group: GroupId; expense: ExpenseId }) {
  const ledger = useLedger(group)
  return ledger ? <EditOf ledger={ledger} expense={expense} /> : null
}
