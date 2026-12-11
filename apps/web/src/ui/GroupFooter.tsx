// A group screen's footer (DESIGN §3 Sync footer). Refused for good with records held, it is
// the dark card instead (state 07): what was added can be lost until the cause is fixed.
// "Not now" folds it to a dark pill; the fold lasts for the visit.
import { useState } from 'react'
import { askForLinkMessage, isRefusal, refusedCopy, refusedTitle } from '../copy/refused.ts'
import type { Ledger } from '../ledger/device.ts'
import { useSync, useView } from '../ledger/hooks.ts'
import { saveCopy } from '../save-copy.ts'
import { shareText } from '../share.ts'
import { updateTally } from '../update.ts'
import { faceOf } from '../people.ts'
import { type Adding, footerLine } from './footer-state.ts'
import { SyncFooter } from './SyncFooter.tsx'

const folded = new Set<string>()
const PILL = 'focus-ring min-h-tap rounded-pill px-18 type-button'

export function GroupFooter({ ledger }: { ledger: Ledger }) {
  const sync = useSync(ledger)
  const view = useView(ledger)
  const [, redraw] = useState(0)
  const [copied, setCopied] = useState(false)
  const { status } = sync
  const { group } = ledger.replica
  if (status.state !== 'stopped' || status.held === 0 || !isRefusal(status.reason)) {
    const adding = sync.adding.flatMap((id): Adding[] => {
      const name = view.members.find((m) => m.id === id)?.name
      return name === undefined ? [] : [{ face: faceOf(view, id, name), name }]
    })
    return <SyncFooter line={footerLine(status, adding)} />
  }
  const fold = (open: boolean) => {
    if (open) folded.delete(group)
    else folded.add(group)
    redraw((n) => n + 1)
  }
  if (folded.has(group))
    return (
      <button type="button" data-attend data-refused onClick={() => fold(true)} className={`${PILL} card-attend self-center`}>
        {refusedTitle(status.held)}
      </button>
    )
  const copy = refusedCopy(status.reason, status.held, view.group?.name ?? '')
  const fix = async () => {
    if (copy.fix?.kind === 'update') return updateTally()
    setCopied((await shareText(askForLinkMessage(view.group?.name ?? ''))) === 'copied')
  }
  return (
    <section data-attend data-refused className="flex flex-col gap-10 rounded-card card-attend p-18">
      <h2 className="type-card-title">{copy.title}</h2>
      <p className="type-secondary text-attend-quiet">{copy.body}</p>
      <div className="flex flex-wrap items-center gap-10">
        {copy.fix !== null && (
          <button type="button" onClick={() => void fix()} className={`${PILL} attend-button`}>
            {copied ? 'Message copied' : copy.fix.label}
          </button>
        )}
        <button type="button" onClick={() => saveCopy(ledger.replica)} className={`${PILL} attend-button`}>
          Save a copy
        </button>
        <button type="button" onClick={() => fold(false)} className="focus-ring min-h-tap px-4 type-button">
          Not now
        </button>
      </div>
    </section>
  )
}
