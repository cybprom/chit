// "I have an invite link" (02-groups-empty; DESIGN §10.3, owner 2026-11-26): an app on the
// home screen does not receive links, so the link is pasted here and opens the join screen.
// Not drawn; built from the first-run field (01-first-run-*).
import { type FormEvent, useId, useState } from 'react'
import { JOIN_PATH, readInviteUrl } from '../invite-link.ts'
import { navigate } from '../route.ts'
import { Command } from '../ui/Command.tsx'
import { FieldBox, Input } from '../ui/Field.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'

export default function PasteLink() {
  const [text, setText] = useState('')
  const ids = { title: useId(), form: useId() }
  const link = readInviteUrl(text)
  const typed = text.trim() !== ''
  const command = link !== undefined ? { words: 'Open the invite', ready: true } : { words: typed ? 'Paste a Tally invite link' : 'Paste a link to continue', ready: false }

  const open = (event: FormEvent) => {
    event.preventDefault()
    if (link === undefined) return
    const url = new URL(text.trim())
    navigate(`${JOIN_PATH}${url.hash}`, { replace: true })
  }

  return (
    <Page trail={trails.pasteLink} form bottom={<Command command={command} submit={ids.form} />}>
      <TopBar href="/" label="Groups" />
      <form id={ids.form} onSubmit={open} className="flex flex-col gap-16">
        <h1 id={ids.title} className="type-title text-ink">
          Open an invite link
        </h1>
        <p className="type-body text-ink-secondary">Paste the link a friend sent you.</p>
        <FieldBox>
          <Input id="invite-link" labelledBy={ids.title} placeholder="Paste the link here" value={text} onChange={setText} autoFocus />
        </FieldBox>
        {typed && link === undefined && <p className="type-secondary text-ink-secondary">That isn’t a Tally invite link.</p>}
      </form>
    </Page>
  )
}
