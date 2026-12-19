// The group history (05-history-2), reached by "See all" on the balance (DESIGN §10.41). Days are the dates
// people gave; within a day, rows say who paid and anything not sent yet. Never a dark card
// (assertion 07), never a clock (assertion 15).
import type { GroupId } from 'chit-ledger'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useSync, useThisDevice, useView } from '../ledger/hooks.ts'
import { forgetOwnChange, ownChange, showingScreen } from '../own-change.ts'
import { expensePath, groupPath } from '../route.ts'
import { ListSection, ListSheet } from '../ui/ListSection.tsx'
import { Fresh } from '../ui/Fresh.tsx'
import { Initials } from '../ui/Initials.tsx'
import { PersonRow } from '../ui/MoneyRow.tsx'
import { Check, Clock } from '../ui/icons.tsx'
import { Sentence, textOf } from '../ui/Words.tsx'
import { drawAcross } from '../ui/motion.ts'
import { Page } from '../ui/Page.tsx'
import { SheetFrame } from '../ui/Sheet.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { isoDate } from '../when.ts'
import { firstName } from '../format.ts'
import { createInvite, type Invite, InviteStep } from './InviteStep.tsx'
import { type HistoryEntry, type HistoryRow, type JoinLine, historyScreen, notThemSheet, type SettlementLine } from './history-model.ts'
import { dayOfIn, Pending, thisPhoneIn } from './People.tsx'
import { SettlementSheet } from './Reopen.tsx'
import { useShortUndo } from '../ui/short-undo.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const BUTTON = `focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`

// 04-join-7's line: a quiet card, never the dark card (assertion 07: never in history).
export function Joined({ line, onNot }: { line: JoinLine; onNot: (event: { currentTarget: HTMLElement }) => void }) {
  return (
    <div data-joined className="flex items-center gap-12 rounded-row border border-line bg-surface p-16">
      <Initials face={line.face} size="dense" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={`type-card-title ${line.before ? 'text-ink-secondary' : 'text-ink'}`}>{line.title}</span>
        <span className="type-secondary text-ink-secondary">{line.line}</span>
      </div>
      {line.not !== null && (
        <button type="button" onClick={onNot} className="focus-ring min-h-tap shrink-0 rounded-pill type-section-label text-ink">
          {line.not}
        </button>
      )}
    </div>
  )
}

// "Not Theo?" (DESIGN §10.3): Theo may remove the phone, with the short undo; anyone else can
// invite Theo again, so the real Theo can join and remove it (ADR-0022).
export function NotThem({ ledger, line, onClose, returnTo }: { ledger: Ledger; line: JoinLine; onClose: () => void; returnTo: { current: HTMLElement | null } }) {
  const view = useView(ledger)
  const [invite, setInvite] = useState<Invite | null>(null)
  const removing = useShortUndo((device: string) => ledger.replica.removePhone(device))
  const { member } = line
  const first = firstName(view.members.find((m) => m.id === member)?.name ?? '')
  const sheet = notThemSheet(view, ledger.replica.member, line.event)
  const device = view.people.flatMap((p) => p.phones).find((p) => p.event === line.event)?.device
  if (sheet === null) return null
  if (invite !== null)
    return (
      <SheetFrame title={`Invite ${first}`} onClose={onClose} returnTo={returnTo} back={() => setInvite(null)} closeLabel="Done">
        <InviteStep ledger={ledger} invite={invite} />
      </SheetFrame>
    )
  return (
    <SheetFrame title={sheet.title} onClose={onClose} returnTo={returnTo}>
      <p className="type-body text-ink">{sheet.body}</p>
      <Fresh k={removing.pending !== null} className="empty:hidden">
        {removing.pending !== null ? (
          <Pending words="Removing that phone" onUndo={removing.undo} />
        ) : (
          sheet.remove !== null &&
          device !== undefined && (
            <button type="button" onClick={() => removing.start(device)} className={BUTTON}>
              {sheet.remove}
            </button>
          )
        )}
      </Fresh>
      {sheet.invite !== null && (
        <button type="button" onClick={async () => setInvite(await createInvite(ledger, member))} className={BUTTON}>
          {sheet.invite}
        </button>
      )}
    </SheetFrame>
  )
}

// The settlement barrier (09-settle-4; DESIGN §3 Surface): 1px --ink-secondary rules either
// side of a pill that names it, the causal sentence under it. The pill's 13/600 is the section
// label role, the nearest on the board (DESIGN §2). Tapping the pill opens the settlement
// (09-reopen-1); while my request to reopen it waits, the pill carries the clock (09-reopen-4).
// `draw`: the settlement is news here, so the line is drawn in its place (DESIGN §3 Motion 4).
function Barrier({ line, draw, onOpen }: { line: SettlementLine; draw: boolean; onOpen: (event: { currentTarget: HTMLElement }) => void }) {
  const row = useRef<HTMLDivElement>(null)
  const drawn = useRef(false)
  useLayoutEffect(() => {
    if (!draw || drawn.current || row.current === null) return
    drawn.current = true
    drawAcross(row.current, row.current.querySelectorAll('[data-drawn]'))
  }, [draw])
  return (
    <section aria-label={textOf(line.title)} className="flex flex-col items-center gap-8">
      <div ref={row} className="flex w-full items-center gap-8">
        <span aria-hidden="true" data-drawn className="rule-barrier flex-1" />
        {/* The pill as drawn, in a button the height of a tap. */}
        <button type="button" onClick={onOpen} className="group focus-ring flex min-h-tap shrink-0 items-center rounded-pill">
          <span data-drawn className={`flex items-center gap-6 rounded-pill border-barrier bg-page px-12 py-6 type-section-label text-ink ${RELEASE} group-hover:bg-field group-active:bg-selected`}>
            {line.asked ? <Clock size={14} /> : <Check size={14} />}
            <span>
              <Sentence parts={line.title} />
            </span>
          </span>
        </button>
        <span aria-hidden="true" data-drawn className="rule-barrier flex-1" />
      </div>
      <p className="text-center type-secondary text-ink-secondary">
        <Sentence parts={line.line} />
      </p>
    </section>
  )
}

// Entries in order: a join is a card between the list sheets that hold the rows around it.
const runsOf = (entries: readonly HistoryEntry[]): (JoinLine | HistoryRow[])[] =>
  entries.reduce<(JoinLine | HistoryRow[])[]>((runs, entry) => {
    const last = runs[runs.length - 1]
    if ('join' in entry) runs.push(entry.join)
    else if (Array.isArray(last)) last.push(entry.row)
    else runs.push([entry.row])
    return runs
  }, [])

function HistoryOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const { replica } = ledger
  const [today] = useState(() => isoDate(new Date()))
  const device = useThisDevice()
  const [not, setNot] = useState<JoinLine | null>(null)
  const [settlement, setSettlement] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const open = (payment: string) => (event: { currentTarget: HTMLElement }) => {
    opener.current = event.currentTarget
    setSettlement(payment)
  }
  const phones = { dayOf: dayOfIn(ledger), thisPhone: thisPhoneIn(device) }
  const screen = historyScreen(view, replica.member, today, (event) => sync.status.state !== 'live' && replica.held(event), phones, {
    inside: (id) => replica.barrier(id),
    after: (id) => replica.after(id),
    remainder: (id) => replica.remainder(id),
  })
  // Lines already seen: those here on opening, but for a settlement this person made on the way
  // here. Any other is drawn, once.
  const seen = useRef<ReadonlySet<string> | null>(null)
  if (seen.current === null) {
    const settled = ownChange(replica.group, 'history')?.settled
    seen.current = new Set(screen.lines.map((l) => l.payment).filter((id) => settled?.has(id) !== true))
  }
  const known = seen.current
  const barrier = (line: SettlementLine) => <Barrier key={line.payment} line={line} draw={!known.has(line.payment)} onOpen={open(line.payment)} />
  useEffect(() => {
    if (device === undefined) return
    seen.current = new Set(screen.lines.map((l) => l.payment))
    forgetOwnChange(replica.group, 'history')
  })
  useEffect(() => showingScreen(replica.group, 'history'), [replica.group])
  const settlementLine = screen.lines.find((l) => l.payment === settlement)
  // Until this phone knows its own id, its own join would read "A new phone joined as you".
  if (device === undefined) return null

  return (
    <Page trail={trails.history(replica.group, screen.group)} detail bottom={<GroupFooter ledger={ledger} />}>
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <h1 className="type-title text-ink">History</h1>
      {screen.sections.map((section, i) => {
        const line = section.band > 0 && screen.sections[i - 1]?.band !== section.band ? screen.lines[section.band - 1] : undefined
        return (
          <Fragment key={`${section.band}:${section.date}`}>
            {line !== undefined && barrier(line)}
            <ListSection label={section.label}>
              {runsOf(section.entries).map((run) =>
                Array.isArray(run) ? (
                  <ListSheet key={run[0]?.id}>
                    <ul>
                      {run.map((row) => (
                        <PersonRow
                          key={row.id}
                          face={row.face}
                          name={row.title}
                          line={row.line}
                          amount={row.amount}
                          size="dense"
                          href={row.payment ? undefined : expensePath(replica.group, row.id)}
                          quiet={row.before}
                          struck={row.removed}
                          note={row.late}
                        />
                      ))}
                    </ul>
                  </ListSheet>
                ) : (
                  <Joined
                    key={run.event}
                    line={run}
                    onNot={(event) => {
                      opener.current = event.currentTarget
                      setNot(run)
                    }}
                  />
                ),
              )}
            </ListSection>
          </Fragment>
        )
      })}
      {/* A line with nothing under it still marks the settlement. */}
      {screen.lines.map((line, k) => (screen.sections.some((s) => s.band === k + 1) ? null : barrier(line)))}
      {not !== null && <NotThem ledger={ledger} line={not} onClose={() => setNot(null)} returnTo={opener} />}
      {settlementLine !== undefined && <SettlementSheet ledger={ledger} line={settlementLine} onClose={() => setSettlement(null)} returnTo={opener} />}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function History({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <HistoryOf ledger={ledger} /> : null
}
