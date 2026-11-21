// Screen 19: a group and its people, created with no network at all (ADR-0007).
import { type FormEvent, useRef, useState } from 'react'
import { currencyOf } from '../format.ts'
import { createGroup } from '../ledger/device.ts'
import { createCommand } from '../obligation.ts'
import { groupPath, navigate } from '../route.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { footerWords } from '../ui/footer-state.ts'
import { Header, HeaderAction } from '../ui/Header.tsx'
import { Plus } from '../ui/marks.tsx'
import { Screen } from '../ui/Screen.tsx'
import { Section } from '../ui/Section.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { TextField } from '../ui/TextField.tsx'

// Fixed until the picker sheet exists (DESIGN §10.42).
const CURRENCY = 'EUR'
// The group does not exist yet, so nothing can be waiting: state 01 (DESIGN §10.39).
const FOOTER = footerWords({ state: 'offline', held: 0 }, undefined, 0)

const ROW = 'flex min-h-tap items-center justify-between gap-3 border-t border-line px-6 first:border-t-0'

export default function NewGroup({ me }: { me: string }) {
  const [name, setName] = useState('')
  const [people, setPeople] = useState<readonly string[]>([])
  const [draft, setDraft] = useState('')
  const creating = useRef(false)
  const command = createCommand(name)

  const add = (event: FormEvent) => {
    event.preventDefault()
    const person = draft.trim()
    if (person === '') return
    setPeople([...people, person])
    setDraft('')
  }

  const create = async () => {
    if (command === null || creating.current) return
    creating.current = true
    try {
      // A name typed but not yet added is meant to be in the group.
      const everyone = draft.trim() === '' ? people : [...people, draft.trim()]
      const ledger = await createGroup({ name: name.trim(), currency: CURRENCY, member: me })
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
              <CommandButton signal={command?.signal} onClick={create}>
                {command?.words ?? 'CREATE'}
              </CommandButton>
            }
          />
        </>
      }
    >
      <div className="border-t-2 border-line px-6 pt-5 pb-6">
        <TextField label="Group name" value={name} onChange={setName} autoFocus />
      </div>
      <Section label="EVERYTHING IN">
        <p className="flex gap-2 px-6 pt-1 pb-5 type-row text-ink">
          <span>{currencyOf(CURRENCY).glyph}</span>
          <span>{CURRENCY}</span>
        </p>
      </Section>
      <Section label="WHO’S IN">
        <ul>
          <li className={ROW}>
            <span className="type-body text-ink">You</span>
            <span className="min-w-0 truncate type-list text-ink-quiet">{me}</span>
          </li>
          {people.map((person, i) => (
            // Two people may share a name; position is their identity until the group exists.
            // biome-ignore lint/suspicious/noArrayIndexKey: names repeat and the list only grows
            <li key={i} className={ROW}>
              <span className="min-w-0 truncate type-body text-ink">{person}</span>
              <span className="shrink-0 type-meta text-ink-meta">NOT INVITED YET</span>
            </li>
          ))}
          <li className="border-t border-line first:border-t-0">
            <form onSubmit={add} className="flex items-center gap-3 pl-6">
              <input
                aria-label="Add someone"
                placeholder="Add someone"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="min-h-tap min-w-0 flex-1 bg-field type-body text-ink placeholder:text-ink-quiet focus-ring-in"
              />
              <button type="submit" aria-label="Add" className="flex size-tap shrink-0 items-center justify-center text-ink-quiet focus-ring-in">
                <Plus />
              </button>
            </form>
          </li>
        </ul>
        <p className="border-t border-line px-6 pt-5 pb-6 type-sentence text-ink">
          Add people by name now and invite them whenever. Their balances work from the moment you add an expense — an invite just connects a name to a phone.
        </p>
      </Section>
    </Screen>
  )
}
