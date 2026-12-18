// The settlement plan, action view (09-settle-1-action-view, 09-settle-nothing-to-simplify):
// the count, my move, the others. The obligation is derived once, here; only the button is
// terracotta, as drawn, and it repeats my payment (assertions 02, 04). The footer shows, as on
// every screen with group money (DESIGN §10.12; the frame's missing footer is listed in §9).
import type { GroupId, View } from 'chit-ledger'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useView } from '../ledger/hooks.ts'
import { balanceObligation } from '../obligation.ts'
import { auditPath, cameFrom, groupPath, navigate } from '../route.ts'
import { MoveButton } from '../ui/Actions.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { ArrowRight } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { Link } from '../ui/Link.tsx'
import { ListSection, ListSheet, listItem } from '../ui/ListSection.tsx'
import { carry, simplify } from '../ui/motion.ts'
import { OneItem, rowLabel } from '../ui/OneItem.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Sentence } from '../ui/Words.tsx'
import { ClaimCards } from './Claim.tsx'
import { claimCards } from './claim-model.ts'
import { type MyMove, type Payment, planScreen } from './plan-model.ts'

// "See every position": the section label's role in --ink, as "See all" is; a 44px target.
function AuditLink({ group }: { group: GroupId }) {
  return (
    <Link href={auditPath(group)} className="focus-ring inline-flex min-h-tap items-center self-start rounded-pill type-section-label text-ink">
      See every position
    </Link>
  )
}

// The card is --surface, not the wash: the frame marks this move only with the button. The
// frame's 36px circles take the row size, and "Pay Nkem A." at 20/600 the sheet title role.
function Move({ move, glyph, audit, group, card }: { move: MyMove; glyph: string; audit: boolean; group: GroupId; card: RefObject<HTMLElement | null> }) {
  return (
    <section ref={card} aria-labelledby="your-move" className="flex flex-col gap-16 rounded-move-card bg-surface p-20">
      <h2 id="your-move" className="type-section-label text-ink-secondary">
        Your move
      </h2>
      {move.payments.map((p) => (
        <div key={p.to.key} className="flex flex-col gap-16">
          <p className="flex min-w-0 items-center gap-10">
            <Initials face={p.from} size="row" />
            <span className="text-ink-secondary">
              <ArrowRight size={18} />
            </span>
            <Initials face={p.to} size="row" />
            <span className="min-w-0 truncate type-sheet-title text-ink">{p.words}</span>
          </p>
          <OneItem label={p.spoken} className="flex items-center gap-4">
            <span className="type-symbol-move text-ink-secondary">{glyph}</span>
            <span className="type-move text-ink">{p.amount}</span>
          </OneItem>
        </div>
      ))}
      {(move.why !== null || audit) && (
        <>
          <hr className="border-line" />
          <div className="flex flex-col gap-4">
            {move.why !== null && (
              <>
                <h3 className="type-section-label text-ink">{move.why.title}</h3>
                <p className="type-secondary text-ink-secondary">
                  <Sentence parts={move.why.body} />
                </p>
                <p className="type-secondary text-ink-secondary">{move.why.replaces}</p>
              </>
            )}
            {audit && <AuditLink group={group} />}
          </div>
        </>
      )}
    </section>
  )
}

// Someone else's payment: who, an arrow, who, the words that say which way (assertion 08).
function Other({ row, last }: { row: Payment; last: boolean }) {
  return (
    <li className={listItem(last)}>
      <OneItem label={rowLabel(row.words, null, row.amount)} className="flex items-center gap-10 px-12 py-8">
        <Initials face={row.from} size="inline" />
        <span className="text-ink-secondary">
          <ArrowRight size={14} />
        </span>
        <Initials face={row.to} size="inline" />
        <span className="min-w-0 flex-1 truncate type-body text-ink">{row.words}</span>
        <span className="shrink-0 type-row-figure text-ink-secondary">{row.amount}</span>
      </OneItem>
    </li>
  )
}

function PlanOf({ ledger }: { ledger: Ledger }) {
  const live = useView(ledger)
  // While a claim is written the plan stays as it was tapped, so that its card is still there
  // to travel to the balance (DESIGN §3 Motion 11).
  const [held, setHeld] = useState<View | null>(null)
  const view = held ?? live
  const { group, member } = ledger.replica
  const screen = planScreen(view, member, balanceObligation(view, member))
  const [putBack, setPutBack] = useState<readonly string[]>([])
  // My own claims only: answering a claim to me is the balance's move.
  const sent = claimCards(view, member, null, putBack).filter((c) => c.kind === 'sent' || c.kind === 'not-arrived' || c.kind === 'put-back')
  // Opened by tapping Settle up, not by back, a reload or the way back from every position.
  const tapped = useRef(cameFrom() === groupPath(group))
  const count = useRef<HTMLParagraphElement>(null)
  const others = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    if (!tapped.current || count.current === null) return
    tapped.current = false
    simplify(count.current, [...(others.current?.children ?? [])])
  }, [])
  const writing = useRef(false)
  const card = useRef<HTMLElement>(null)
  const claim = async () => {
    if (screen.claim === null || writing.current) return
    writing.current = true
    flushSync(() => setHeld(view))
    try {
      const sent = await ledger.replica.claimPayment(screen.claim)
      // Said as sent on the balance (09-settle-1 → 09-settle-2). A claim moves nothing, so it is
      // written at once (DESIGN §10.36 applies only to actions a person cannot reverse alone).
      const open = () => flushSync(() => navigate(groupPath(group)))
      if (card.current === null) open()
      else carry(card.current, sent, open)
    } catch {
      // Refused: the plan changed under the tap; nothing was written, nothing plays, and the
      // screen shows what is true.
      setHeld(null)
    } finally {
      writing.current = false
    }
  }
  return (
    <Page
      trail={trails.plan(group, screen.title)}
      bottom={
        <>
          {screen.command !== null && (
            <div className="flex flex-col gap-12">
              <MoveButton move={screen.command} onMove={claim} />
              {screen.note !== null && <p className="text-center type-secondary text-ink-secondary">{screen.note}</p>}
            </div>
          )}
          <GroupFooter ledger={ledger} />
        </>
      }
    >
      <TopBar href={groupPath(group)} label={screen.title} />
      <section className="flex flex-col gap-6">
        <h1 className="type-title text-ink">Settle up</h1>
        <p ref={count} className="type-body text-ink-secondary">
          <Sentence parts={screen.count} strong />
        </p>
        {screen.move === null && screen.audit && <AuditLink group={group} />}
      </section>
      <ClaimCards cards={sent} replica={ledger.replica} onPutBack={(id) => setPutBack((ids) => [...ids, id])} />
      {screen.move !== null && <Move move={screen.move} glyph={screen.glyph} audit={screen.audit} group={group} card={card} />}
      {screen.others !== null && (
        <ListSection label={screen.others.label} aside={screen.others.aside}>
          <ListSheet>
            <ul ref={others}>
              {screen.others.rows.map((row, i, rows) => (
                <Other key={`${row.from.key}>${row.to.key}`} row={row} last={i === rows.length - 1} />
              ))}
            </ul>
          </ListSheet>
        </ListSection>
      )}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function Plan({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <PlanOf ledger={ledger} /> : null
}
