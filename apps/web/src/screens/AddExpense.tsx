// Screen 01. Opens with the keypad up and the amount taking input; everything below is
// pre-answered (paid by me, split equally among everyone), so type-and-save is two taps.
// The save is local either way: no state here knows about the network (assertion 19).
import type { GroupId, MemberId } from 'chit-ledger'
import { useEffect, useRef, useState } from 'react'
import { amount, currencyOf, firstName } from '../format.ts'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useNow, useSync, useView } from '../ledger/hooks.ts'
import { addCommand, keypadCursor } from '../obligation.ts'
import { groupPath, navigate } from '../route.ts'
import { ToggleChip } from '../ui/Chip.tsx'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { footerWords } from '../ui/footer-state.ts'
import { Header, HeaderAction } from '../ui/Header.tsx'
import { Keypad } from '../ui/Keypad.tsx'
import { Rail } from '../ui/Rail.tsx'
import { Screen } from '../ui/Screen.tsx'
import { Section } from '../ui/Section.tsx'
import { Picker, Sheet } from '../ui/Sheet.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { InlineField } from '../ui/TextField.tsx'
import { dateWords, isoDate, whenRows } from '../when.ts'
import { type Key, minorOf, perHead, press } from './add-expense-model.ts'

const AGE_TICK_MS = 15_000
// As the hero figure does: narrow on the width axis before anything shrinks (DESIGN §10.17).
const NARROW_FROM = 8
const KEYS = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.'])

// The keypad stays where it is under a sheet; only the description puts it away.
type Picking = 'payer' | 'when' | null

function AddTo({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const now = useNow(AGE_TICK_MS)
  const me = ledger.replica.member
  const back = () => navigate(groupPath(ledger.replica.group), { replace: true })

  const [today] = useState(() => isoDate(new Date()))
  const [entry, setEntry] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(today)
  const [payer, setPayer] = useState<MemberId>(me)
  const [left, setLeft] = useState<ReadonlySet<MemberId>>(new Set())
  const [keypad, setKeypad] = useState(true)
  const [picking, setPicking] = useState<Picking>(null)
  const amountButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement>(null)
  const saving = useRef(false)

  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const people = [...view.members.filter((m) => m.id === me), ...view.members.filter((m) => m.id !== me)]
  const nameOf = (id: MemberId) => (id === me ? 'You' : (people.find((p) => p.id === id)?.name ?? ''))
  // First names keep the chips on one row, so the per-head line stays on screen; a shared
  // first name falls back to the full name.
  const chipName = (id: MemberId) => {
    if (id === me) return 'You'
    const name = nameOf(id)
    const first = firstName(name)
    return people.filter((p) => p.id !== me && firstName(p.name) === first).length > 1 ? name : first
  }
  const among = people.filter((p) => !left.has(p.id))
  const amountMinor = minorOf(entry, digits)
  const command = addCommand(amountMinor, among.length, digits)

  const key = (k: Key) => setEntry((current) => press(current, k, digits))
  const toggle = (id: MemberId) => setLeft((current) => (current.has(id) ? new Set([...current].filter((x) => x !== id)) : new Set([...current, id])))
  const typeAmount = () => {
    setKeypad(true)
    amountButton.current?.focus()
  }

  const save = async () => {
    if ('inactive' in command || saving.current) return
    saving.current = true
    try {
      const members = among.map((p) => p.id)
      await ledger.replica.addExpense({ amountMinor, payers: [{ member: payer, amountMinor }], split: { kind: 'equal', members }, description: description.trim(), date })
      back()
    } catch {
      saving.current = false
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

  const head = perHead(amountMinor, among, me, digits)

  return (
    <Screen
      header={<Header label={`ADD TO ${(view.group?.name ?? '').toUpperCase()}`} aside={<HeaderAction onClick={back}>CLOSE</HeaderAction>} />}
      keypad={keypad && <Keypad onKey={key} decimal={digits > 0} />}
      bottom={
        <>
          <SyncFooter words={footerWords(sync.status, sync.movedAt, now)} />
          <CommandBar
            action={
              <CommandButton {...('inactive' in command ? { inactive: true } : { signal: command.signal })} onClick={save}>
                {command.words}
              </CommandButton>
            }
          />
        </>
      }
    >
      <section className="border-t-2 border-line pb-5">
        <div className="relative">
          {keypad && <Rail signal={keypadCursor()} />}
          {/* The group's currency, no caret: an expense has no currency of its own yet (DESIGN §10.42). */}
          <button
            ref={amountButton}
            type="button"
            data-amount
            // biome-ignore lint/a11y/noAutofocus: the screen opens with the amount taking input (screen 01)
            autoFocus
            onClick={typeAmount}
            className="flex w-full min-w-0 items-baseline gap-2 px-6 pt-6 pb-3 text-left focus-ring-in"
          >
            <span className="sr-only">Amount</span>
            <span className="type-amount text-ink-quiet">{glyph}</span>
            {keypad && entry === '' && <span aria-hidden="true" className="self-stretch border-l-2 border-ink" />}
            <span className={`min-w-0 truncate type-entry ${entry === '' ? 'text-ink-disabled' : 'text-ink'} ${entry.length >= NARROW_FROM ? 'font-stretch-condensed' : ''}`}>
              {entry === '' ? amount(0, digits) : entry}
            </span>
            {keypad && entry !== '' && <span aria-hidden="true" className="self-stretch border-l-2 border-ink" />}
          </button>
        </div>
        <div className="flex items-end gap-4 px-6">
          <InlineField label="What was it for?" placeholder="What was it for?" value={description} onChange={setDescription} onFocus={() => setKeypad(false)} onEnter={save} />
          <Picker label="WHEN" value={dateWords(date, today)} onOpen={(from) => {
              opener.current = from
              setPicking('when')
            }} end />
        </div>
      </section>
      <section className="grid grid-cols-2 border-t-2 border-line">
        <div className="min-w-0 px-6 py-3">
          <Picker label="PAID BY" value={nameOf(payer)} onOpen={(from) => {
              opener.current = from
              setPicking('payer')
            }} />
        </div>
        {/* One mode until exact and percentage arrive, so no caret. */}
        <div className="flex min-w-0 flex-col justify-center gap-1 border-l border-line px-6 py-3">
          <span className="type-label text-ink-meta">SPLIT</span>
          <span className="type-row text-ink">Equally</span>
        </div>
      </section>
      <Section label="BETWEEN — TAP TO LEAVE SOMEONE OUT">
        <ul className="flex flex-wrap gap-2 px-6 pt-2">
          {people.map((p) => (
            <li key={p.id} className="max-w-full">
              <ToggleChip name={chipName(p.id)} on={!left.has(p.id)} onToggle={() => toggle(p.id)} />
            </li>
          ))}
        </ul>
        {head !== null && <p className="px-6 pt-3 pb-6 type-sentence text-ink">{head}</p>}
      </Section>
      {picking === 'payer' && (
        <Sheet
          label="PAID BY"
          rows={people.map((p) => ({ key: p.id, name: nameOf(p.id) }))}
          current={payer}
          onPick={(id) => {
            setPayer(id)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
          returnTo={opener}
        />
      )}
      {picking === 'when' && (
        <Sheet
          label="WHEN"
          rows={whenRows(today).map((row) => ({ key: row.date, name: row.words }))}
          current={date}
          onPick={(picked) => {
            setDate(picked)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
          returnTo={opener}
        />
      )}
    </Screen>
  )
}

// Until storage is open, or for a group this device is not in: --field only (DESIGN §10.8).
export default function AddExpense({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <AddTo ledger={ledger} /> : null
}
