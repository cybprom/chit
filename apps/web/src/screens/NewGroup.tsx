// Screen 19: a group and its people, created with no network at all (ADR-0007).
import { type FormEvent, useRef, useState } from 'react'
import { currencies, currencyOf } from '../format.ts'
import { createGroup } from '../ledger/device.ts'
import { createCommand } from '../obligation.ts'
import { groupPath, navigate } from '../route.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { footerWords } from '../ui/footer-state.ts'
import { Header, HeaderAction } from '../ui/Header.tsx'
import { Caret, Plus } from '../ui/marks.tsx'
import { PRESS } from '../ui/press.ts'
import { Screen } from '../ui/Screen.tsx'
import { Section } from '../ui/Section.tsx'
import { Sheet } from '../ui/Sheet.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { RowField, TextField } from '../ui/TextField.tsx'

// EUR until someone picks another on the sheet (DESIGN §10.42, decided 2026-11-22).
const DEFAULT_CURRENCY = 'EUR'
// The group does not exist yet, so nothing can be waiting: state 01 (DESIGN §10.39).
const FOOTER = footerWords({ state: 'offline', held: 0 }, undefined, 0)

// Two people may share a name, so a row's identity is a key given when it is added.
type Person = { readonly key: number; readonly name: string }

export default function NewGroup({ me }: { me: string }) {
  const [name, setName] = useState('')
  const [people, setPeople] = useState<readonly Person[]>([])
  const [draft, setDraft] = useState('')
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY)
  const [picking, setPicking] = useState(false)
  const currencyButton = useRef<HTMLButtonElement>(null)
  const nextKey = useRef(0)
  const creating = useRef(false)
  const command = createCommand(name)

  const add = (event: FormEvent) => {
    event.preventDefault()
    const person = draft.trim()
    if (person === '') return
    setPeople([...people, { key: nextKey.current++, name: person }])
    setDraft('')
  }

  const rename = (key: number, to: string) => setPeople(people.map((p) => (p.key === key ? { key, name: to } : p)))
  // A name cleared and left empty removes its row (DESIGN §10.41).
  const settle = (key: number) => setPeople(people.filter((p) => p.key !== key || p.name.trim() !== ''))

  const create = async () => {
    if ('inactive' in command || creating.current) return
    creating.current = true
    try {
      // A name typed but not yet added is meant to be in the group.
      const everyone = [...people.map((p) => p.name), draft].map((n) => n.trim()).filter((n) => n !== '')
      const ledger = await createGroup({ name: name.trim(), currency, member: me })
      for (const person of everyone) await ledger.replica.addMember(person)
      navigate(groupPath(ledger.replica.group), { replace: true })
    } catch {
      creating.current = false
    }
  }

  return (
    <Screen
      header={<Header label="NEW GROUP" aside={<HeaderAction onClick={() => navigate('/', { replace: true })}>CLOSE</HeaderAction>} />}
      bottom={
        <>
          <SyncFooter words={FOOTER} />
          <CommandBar
            action={
              <CommandButton {...('inactive' in command ? { inactive: true } : { signal: command.signal })} onClick={create}>
                {command.words}
              </CommandButton>
            }
          />
        </>
      }
    >
      <div className="border-t-2 border-line px-6 pt-5 pb-6">
        <TextField label="Group name" placeholder="Name the group" value={name} onChange={setName} autoFocus />
      </div>
      <Section label="EVERYTHING IN">
        <button
          ref={currencyButton}
          type="button"
          aria-label={`Currency, ${currency}`}
          onClick={() => setPicking(true)}
          className={`flex min-h-tap w-full items-center gap-2 px-6 pt-1 pb-5 text-left type-row text-ink focus-ring-in ${PRESS}`}
        >
          <span>{currencyOf(currency).glyph}</span>
          <span>{currency}</span>
          <Caret />
        </button>
      </Section>
      {picking && (
        <Sheet
          label="EVERYTHING IN"
          rows={currencies().map((c) => ({ key: c.code, name: c.glyph === c.code ? c.code : `${c.glyph} ${c.code}`, aside: c.name }))}
          current={currency}
          onPick={(code) => {
            setCurrency(code)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
          returnTo={currencyButton}
        />
      )}
      <Section label="WHO’S IN">
        <ul>
          <li className="flex min-h-tap items-center justify-between gap-3 border-b border-line px-6">
            <span className="type-body text-ink">You</span>
            <span className="min-w-0 truncate type-list text-ink-quiet">{me}</span>
          </li>
          {people.map((person) => (
            <RowField
              key={person.key}
              label="Name"
              placeholder="Name"
              value={person.name}
              onChange={(to) => rename(person.key, to)}
              onBlur={() => settle(person.key)}
              aside={<span className="shrink-0 pr-6 type-meta text-ink-meta">NOT INVITED YET</span>}
            />
          ))}
        </ul>
        <form onSubmit={add}>
          <ul>
            <RowField
              label="Add someone"
              placeholder="Add someone"
              value={draft}
              onChange={setDraft}
              aside={
                <button type="submit" aria-label="Add" className="flex size-tap shrink-0 items-center justify-center text-ink-quiet focus-ring-in">
                  <Plus />
                </button>
              }
            />
          </ul>
        </form>
        <p className="px-6 pt-5 pb-6 type-sentence text-ink">
          Add people by name now and invite them whenever. Their balances work from the moment you add an expense — an invite just connects a name to a phone.
        </p>
      </Section>
    </Screen>
  )
}
