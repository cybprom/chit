// 03-create-group-*: a group and its people, created with no network at all (ADR-0007).
// Names before phones; names edit in place; the currency on a sheet. A group needs at least
// one person besides you.
import { type FormEvent, type ReactNode, useId, useRef, useState } from 'react'
import { createCommand } from '../commands.ts'
import { currencies } from '../format.ts'
import { createGroup } from '../ledger/device.ts'
import { type Face, faceAt } from '../people.ts'
import { groupPath, navigate } from '../route.ts'
import { Command } from '../ui/Command.tsx'
import { Field, FieldBox, Input } from '../ui/Field.tsx'
import { ChevronRight, Pencil, UserPlus } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { ListSection, ListSheet, listItem } from '../ui/ListSection.tsx'
import { Disclosure, Expand } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { Sheet } from '../ui/Sheet.tsx'
import { CancelBar, trails } from '../ui/TopBar.tsx'

// EUR until someone picks another on the sheet.
const DEFAULT_CURRENCY = 'EUR'
// You and three others before the rest fold into "N more" (03-create-group-ready).
const SHOWN = 3
const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// Rows of a list (DESIGN §3 Lists). `last` is given, not :last-child: the rows behind the fold
// are a second list, and the divider runs across the join.

// Two people may share a name, so a row's identity is a key given when it is added.
type Person = { readonly key: number; readonly name: string }

function PersonLine({ face, name, line, last, children }: { face: Face; name: string; line: string; last: boolean; children?: ReactNode }) {
  return (
    <li className={listItem(last)}>
      <div className="flex items-center gap-12 px-12 py-6">
        <Initials face={face} size="row" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate type-row-name text-ink">{name}</span>
          <span className="truncate type-secondary text-ink-secondary">{line}</span>
        </div>
        {children}
      </div>
    </li>
  )
}

// A name being edited in place: the row takes the field's focus border (§3 States, Focus).
// The input is a full 44px target (assertion 20), so it takes the row's two lines; the
// frame keeps "No phone yet" under it, and the rule wins.
function EditLine({ face, value, last, onChange, onDone }: { face: Face; value: string; last: boolean; onChange: (name: string) => void; onDone: () => void }) {
  const id = useId()
  return (
    <li className={listItem(last)}>
      <div className="flex items-center gap-12 rounded-tile border border-line px-12 py-8 field-typing">
        <Initials face={face} size="row" />
        <div className="flex min-h-tap min-w-0 flex-1">
          {/* No placeholder, so the row is its label: the name it holds (assertion 24). */}
          <Input id={id} label="Name" value={value} onChange={onChange} onBlur={onDone} onEnter={onDone} autoFocus />
        </div>
        <button type="button" onClick={onDone} className="focus-ring min-h-tap min-w-tap shrink-0 type-button text-ink">
          Done
        </button>
      </div>
    </li>
  )
}

export default function CreateGroup({ me }: { me: string }) {
  const [name, setName] = useState('')
  const [people, setPeople] = useState<readonly Person[]>([])
  const [draft, setDraft] = useState('')
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY)
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const currencyButton = useRef<HTMLButtonElement>(null)
  const nextKey = useRef(0)
  const creating = useRef(false)
  const ids = { name: useId(), add: useId(), people: useId() }
  const all = currencies()
  const command = createCommand(name, people.length)

  const add = (event: FormEvent) => {
    event.preventDefault()
    const person = draft.trim()
    if (person === '') return
    setPeople([...people, { key: nextKey.current++, name: person }])
    setDraft('')
    // The name just added stays in view rather than folding away (local choice, DESIGN §10).
    if (people.length >= SHOWN) setOpen(true)
  }

  const rename = (key: number, to: string) => setPeople(people.map((p) => (p.key === key ? { key, name: to } : p)))
  // A name cleared and left empty removes its row.
  const done = (key: number) => {
    setPeople(people.flatMap((p) => (p.key !== key ? [p] : p.name.trim() === '' ? [] : [{ key, name: p.name.trim() }])))
    setEditing(null)
  }

  const create = async () => {
    if (!command.ready || creating.current) return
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

  // Colours by row order until the members exist (people.ts faceAt).
  const row = (p: Person, i: number) =>
    p.key === editing ? (
      <EditLine key={p.key} last={i === people.length - 1} face={faceAt(i + 1, String(p.key), p.name)} value={p.name} onChange={(to) => rename(p.key, to)} onDone={() => done(p.key)} />
    ) : (
      <PersonLine key={p.key} last={i === people.length - 1} face={faceAt(i + 1, String(p.key), p.name)} name={p.name} line="No phone yet">
        <button
          type="button"
          aria-label={`Edit ${p.name}’s name`}
          onClick={() => setEditing(p.key)}
          className={`focus-ring flex size-tap shrink-0 items-center justify-center rounded-pill text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}
        >
          <Pencil size={16} />
        </button>
      </PersonLine>
    )

  return (
    <Page
      trail={trails.newGroup}
      form
      bottom={
        <div className="flex flex-col gap-10">
          <Command command={command} onClick={create} />
          {command.ready && <p className="type-secondary text-ink-secondary">Works offline. Invite people whenever you like.</p>}
        </div>
      }
    >
      <CancelBar title="New group" onCancel={() => navigate('/', { replace: true })} />
      <Field label="Group name" htmlFor={ids.name}>
        <FieldBox>
          <Input id={ids.name} placeholder="A flat, a trip, a crew…" value={name} onChange={setName} autoFocus />
        </FieldBox>
      </Field>
      <div className="flex flex-col gap-10">
        <span className="type-section-label text-ink-secondary">
          Currency
        </span>
        <button
          ref={currencyButton}
          type="button"
          aria-label={`Currency, ${currency}`}
          onClick={() => setPicking(true)}
          className={`focus-ring flex h-button w-full items-center gap-10 rounded-field bg-surface px-18 text-left ${RELEASE} hover:bg-field active:bg-selected`}
        >
          <span className="shrink-0 type-row-name-move text-ink">{currency}</span>
          <span className="min-w-0 flex-1 truncate type-body text-ink-secondary">{all.find((c) => c.code === currency)?.name}</span>
          <span className="text-ink-secondary">
            <ChevronRight size={16} />
          </span>
        </button>
      </div>
      {picking && (
        // The frame's suggestions and their reasons are invented (DESIGN §9): every currency, searched.
        <Sheet
          label="Group currency"
          search="Search currencies"
          rows={all.map((c) => ({ key: c.code, name: c.code, aside: c.name }))}
          current={currency}
          onPick={(code) => {
            setCurrency(code)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
          returnTo={currencyButton}
        />
      )}
      <div className="flex flex-col gap-10">
        {/* "so far" while the group is being made, "people" once it exists (DESIGN §10.23). */}
        <ListSection label="People" labelId={ids.people} aside={people.length > 0 ? `${people.length + 1} so far` : null}>
          <ListSheet>
            <ul>
              <PersonLine face={faceAt(0, 'you', 'You')} name="You" line={`Others see you as ${me}`} last={people.length === 0} />
              {people.slice(0, SHOWN).map(row)}
            </ul>
            {people.length > SHOWN && (
              <div>
                <Expand open={open}>
                  <ul>{people.slice(SHOWN).map((p, i) => row(p, i + SHOWN))}</ul>
                </Expand>
                <Disclosure open={open} onToggle={() => setOpen(!open)} closed={`${people.length - SHOWN} more`} opened={`${people.length - SHOWN} more`} />
              </div>
            )}
          </ListSheet>
        </ListSection>
        <form onSubmit={add}>
          <FieldBox>
            <span className="text-ink-secondary">
              <UserPlus size={16} />
            </span>
            {/* Named by the People heading above it: its placeholder is never its only label (assertion 24). */}
            <Input id={ids.add} labelledBy={ids.people} placeholder="Add someone by name" value={draft} onChange={setDraft} />
            {draft.trim() !== '' && (
              <button type="submit" className={`focus-ring min-h-tap shrink-0 rounded-pill bg-field px-16 type-button text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}>
                Add
              </button>
            )}
          </FieldBox>
        </form>
        {people.length === 0 && <p className="type-secondary text-ink-secondary">They don’t need Tally yet. You can invite them once the group exists.</p>}
      </div>
    </Page>
  )
}
