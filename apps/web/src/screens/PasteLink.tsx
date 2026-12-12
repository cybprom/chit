// "I have an invite link" (01-first-run-*, 02-groups-empty; DESIGN §10.3, owner 2026-11-26):
// an app on the Home Screen does not receive links, so the link is pasted here. An invite
// opens the join screen; a move link shows its groups in place (14-install-ios-10). The
// field itself is not drawn; built from the first-run field.
import { type FormEvent, useId, useState } from 'react'
import { JOIN_PATH, readInviteUrl } from '../invite-link.ts'
import { readMoveUrl } from '../move-link.ts'
import { navigate } from '../route.ts'
import { Command } from '../ui/Command.tsx'
import { FieldBox, Input } from '../ui/Field.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { MovePreview } from './Move.tsx'

export default function PasteLink() {
  const [text, setText] = useState('')
  const ids = { title: useId(), form: useId() }
  const link = readInviteUrl(text)
  const move = readMoveUrl(text)
  const typed = text.trim() !== ''
  const command = link !== undefined ? { words: 'Open the invite', ready: true } : { words: typed ? 'Paste a Tally invite link' : 'Paste a link to continue', ready: false }

  const open = (event: FormEvent) => {
    event.preventDefault()
    if (link === undefined) return
    const url = new URL(text.trim())
    navigate(`${JOIN_PATH}${url.hash}`, { replace: true })
  }

  if (move !== undefined) return <MovePreview move={move} url={text.trim()} />
  return (
    <Page trail={trails.pasteLink} form bottom={<Command command={command} submit={ids.form} />}>
      <TopBar href="/" label="Groups" />
      <form id={ids.form} onSubmit={open} className="flex flex-col gap-16">
        <h1 id={ids.title} className="type-title text-ink">
          Open an invite link
        </h1>
        <p className="type-body text-ink-secondary">Paste the link a friend sent you, or your own move link.</p>
        <FieldBox>
          <Input id="invite-link" labelledBy={ids.title} placeholder="Paste the link here" value={text} onChange={setText} autoFocus />
        </FieldBox>
        {typed && link === undefined && <p className="type-secondary text-ink-secondary">That isn’t a Tally invite link.</p>}
      </form>
    </Page>
  )
}
