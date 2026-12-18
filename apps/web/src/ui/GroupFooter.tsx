// A group screen's footer (DESIGN §3 Sync footer). Refused for good with records held, it is
// the dark card instead (state 07): what was added can be lost until the cause is fixed.
// At storage risk, the other dark card (state 06, ADR-0014). Precedence is DESIGN §10.12.
// "Not now" folds either to a dark pill; the fold lasts for the visit.
import { useState } from 'react'
import { install, useInstall } from '../install.ts'
import { askForLinkMessage, isRefusal, refusedCopy, refusedTitle } from '../copy/refused.ts'
import type { Ledger } from '../ledger/device.ts'
import { useSync, useView } from '../ledger/hooks.ts'
import { saveCopy } from '../save-copy.ts'
import { useRisk } from '../storage.ts'
import { riskBody, riskLine, riskPill, riskTitle, type RiskFacts } from '../storage-model.ts'
import { shareText } from '../share.ts'
import { updateApp } from '../update.ts'
import { faceOf } from '../people.ts'
import { type Adding, footerLine } from './footer-state.ts'
import { ChevronUp, Smartphone, SquarePlus } from './icons.tsx'
import { SyncFooter } from './SyncFooter.tsx'
import { CopyWords, useCopied } from './CopyWords.tsx'

const folded = new Set<string>()
const PILL = 'focus-ring min-h-tap rounded-pill px-18 type-button'

export function GroupFooter({ ledger }: { ledger: Ledger }) {
  const sync = useSync(ledger)
  const view = useView(ledger)
  const [, redraw] = useState(0)
  const [copied, setCopied] = useCopied(ledger.replica.group)
  const risk = useRisk(ledger)
  const { status } = sync
  const { group } = ledger.replica
  if (risk !== null) return <StorageRisk ledger={ledger} risk={risk} />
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
    if (copy.fix?.kind === 'update') return updateApp()
    setCopied((await shareText(askForLinkMessage(view.group?.name ?? ''))) === 'copied')
  }
  return (
    <section data-attend data-refused className="flex flex-col gap-10 rounded-card card-attend p-18">
      <h2 className="type-card-title">{copy.title}</h2>
      <p className="type-secondary text-attend-quiet">{copy.body}</p>
      <div className="flex flex-wrap items-center gap-10">
        {copy.fix !== null && (
          <button type="button" onClick={() => void fix()} className={`${PILL} attend-button`}>
            {/* The refused card is risk: the word changes at once (ADR-0025 rule 5). */}
            <CopyWords copied={copied} rest={copy.fix.label} done="Message copied" still />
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

const riskFolded = new Set<string>()

// State 06 (10-sync-5, -6; 14-install-storage-risk-*): no divider above the install line,
// since the dark card has no hairline token (DESIGN §10.45).
function StorageRisk({ ledger, risk }: { ledger: Ledger; risk: RiskFacts }) {
  const facts = useInstall()
  const [, redraw] = useState(0)
  const { group } = ledger.replica
  const fold = (open: boolean) => {
    if (open) riskFolded.delete(group)
    else riskFolded.add(group)
    redraw((n) => n + 1)
  }
  if (riskFolded.has(group))
    return (
      <button type="button" data-attend data-storage-risk onClick={() => fold(true)} className={`${PILL} card-attend flex items-center gap-8 self-stretch`}>
        <Smartphone size={14} />
        <span className="min-w-0 flex-1 text-left">
          {riskPill(risk.held).map((part, i) =>
            typeof part === 'number' ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never reorder
              <span key={i} className="type-figure-plain">
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </span>
        <ChevronUp size={16} />
      </button>
    )
  const line = riskLine(facts, risk.held)
  return (
    <section data-attend data-storage-risk className="flex flex-col gap-10 rounded-card card-attend p-18">
      <div className="flex items-center gap-10">
        <Smartphone size={18} />
        <h2 className="min-w-0 flex-1 type-card-title">{riskTitle(risk.held)}</h2>
      </div>
      <p className="type-secondary text-attend-quiet">{riskBody(risk.held, risk.heldSince ?? risk.now, risk.now)}</p>
      {line !== null && (
        <div className="flex items-center gap-10">
          {line.show && (
            <span className="text-attend-quiet">
              <SquarePlus size={16} />
            </span>
          )}
          <p className="min-w-0 flex-1 type-secondary text-attend-quiet">{line.text}</p>
          {line.show && (
            <button type="button" onClick={() => void install()} className="focus-ring min-h-tap shrink-0 px-4 type-button">
              Show me how
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-10">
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
