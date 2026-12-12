// 01-first-run-name-*: one question. The device key exists once storage opens; the name is
// all we ask. The question is the field's visible label (assertion 24).
import { type FormEvent, useState } from 'react'
import { continueCommand } from '../commands.ts'
import { PASTE_LINK_PATH } from '../route.ts'
import { Command } from '../ui/Command.tsx'
import { LinkIcon } from '../ui/icons.tsx'
import { Link } from '../ui/Link.tsx'
import { FieldBox, Input } from '../ui/Field.tsx'
import { Page } from '../ui/Page.tsx'
import { InstallFirst } from './InstallGuide.tsx'

const FORM = 'first-run'
const FIELD = 'first-run-name'
const QUESTION = 'first-run-question'

export default function FirstRun({ onName }: { onName: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const command = continueCommand(name)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!command.ready || saving) return
    setSaving(true)
    onName(name.trim()).catch(() => setSaving(false))
  }

  return (
    <Page form bare bottom={<Command command={command} submit={FORM} />}>
      <form id={FORM} onSubmit={submit} className="flex flex-col gap-16">
        {/* The frame's 15/600 wordmark has no role (DESIGN §9); the nearest is the section label. */}
        <p className="type-section-label text-ink-secondary">Tally</p>
        <h1 id={QUESTION} className="type-title text-ink">
          What should people call you?
        </h1>
        <p className="type-body text-ink-secondary">Your friends see this next to everything you add. You can change it later.</p>
        <FieldBox>
          <Input id={FIELD} labelledBy={QUESTION} placeholder="Your first name" value={name} onChange={setName} autoComplete="given-name" autoFocus />
        </FieldBox>
        <p className="type-secondary text-ink-secondary">No account and no email. Tally works offline from the first tap.</p>
        <InstallFirst />
        {/* For a move link or a friend's invite (01-first-run-*); the 15/600 text link is the button role, as on 02-groups-empty. */}
        <Link href={PASTE_LINK_PATH} className="focus-ring flex min-h-tap items-center gap-8 self-start type-button text-ink">
          <LinkIcon size={16} />
          I have an invite link
        </Link>
      </form>
    </Page>
  )
}
