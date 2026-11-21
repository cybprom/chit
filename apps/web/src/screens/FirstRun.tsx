// Screen 22: one question. The device key exists once storage opens; the name is all we ask.
import { type FormEvent, useState } from 'react'
import { startCommand } from '../obligation.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { Header } from '../ui/Header.tsx'
import { Screen } from '../ui/Screen.tsx'
import { TextField } from '../ui/TextField.tsx'

const FORM = 'first-run'
const FIELD = 'first-run-name'

export default function FirstRun({ onName }: { onName: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const command = startCommand(name)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if ('inactive' in command || saving) return
    setSaving(true)
    onName(name.trim()).catch(() => setSaving(false))
  }

  return (
    <Screen
      header={<Header title="TALLY" />}
      bottom={
        <>
          <p className="type-sentence-sm text-ink-meta">No email, no password, no account. Your phone is your identity here, and it stays on your phone.</p>
          <CommandBar
            action={
              <CommandButton type="submit" form={FORM} {...('inactive' in command ? { inactive: true } : { signal: command.signal })}>
                {command.words}
              </CommandButton>
            }
          />
        </>
      }
    >
      <form id={FORM} onSubmit={submit} className="flex flex-col gap-3 px-6 pt-5">
        <label htmlFor={FIELD} className="type-label text-ink-meta">
          WHAT SHOULD PEOPLE CALL YOU?
        </label>
        <TextField id={FIELD} placeholder="Your name" value={name} onChange={setName} autoComplete="nickname" autoFocus />
        <p className="pt-3 type-sentence text-ink">This is the name your friends will see next to amounts. You can change it whenever.</p>
      </form>
    </Screen>
  )
}
