// The group history (05-history-2), reached by "See all" on the balance. Days are the dates
// people gave; within a day, rows say who paid and anything not sent yet. Never a dark card
// (assertion 07), never a clock (assertion 15).
import type { GroupId, MemberId } from 'chit-ledger'
import { useRef, useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useSync, useThisDevice, useView } from '../ledger/hooks.ts'
import { expensePath, groupPath } from '../route.ts'
import { footerLine } from '../ui/footer-state.ts'
import { ListSection, ListSheet } from '../ui/ListSection.tsx'
import { Initials } from '../ui/Initials.tsx'
import { PersonRow } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { SheetFrame } from '../ui/Sheet.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { isoDate } from '../when.ts'
import { firstName } from '../format.ts'
import { createInvite, type Invite, InviteStep } from './InviteStep.tsx'
import { type JoinLine, historyScreen } from './history-model.ts'
import { dayOfIn } from './People.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

// 04-join-7's line: a quiet card, never the dark card (assertion 07: never in history).
function Joined({ line, onNot }: { line: JoinLine; onNot: (event: { currentTarget: HTMLElement }) => void }) {
  return (
    <div data-joined className="flex items-center gap-12 rounded-row border border-line bg-surface p-16">
      <Initials face={line.face} size="dense" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="type-card-title text-ink">{line.title}</span>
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

// "Not Theo?" (DESIGN §10.3, owner 2026-11-26): says plainly that the phone stays, since a
// phone cannot be removed yet, and offers a fresh link for the real Theo.
function NotThem({ ledger, member, onClose, returnTo }: { ledger: Ledger; member: MemberId; onClose: () => void; returnTo: { current: HTMLElement | null } }) {
  const view = useView(ledger)
  const [invite, setInvite] = useState<Invite | null>(null)
  const me = ledger.replica.member === member
  const name = view.members.find((m) => m.id === member)?.name ?? ''
  const first = firstName(name)
  const group = view.group?.name ?? ''
  if (invite !== null)
    return (
      <SheetFrame title={`Invite ${first}`} onClose={onClose} returnTo={returnTo} back={() => setInvite(null)} closeLabel="Done">
        <InviteStep ledger={ledger} invite={invite} />
      </SheetFrame>
    )
  return (
    <SheetFrame title={me ? 'Not you?' : `Not ${first}?`} onClose={onClose} returnTo={returnTo}>
      <p className="type-body text-ink">
        {me
          ? `If this wasn’t you, that phone stays in ${group} as you. Tally can’t remove a phone yet.`
          : `If this wasn’t ${first}, that phone stays in ${group} as ${first}. Tally can’t remove a phone yet. Invite ${first} again so the real ${first} can join from a new link.`}
      </p>
      {!me && (
        <button
          type="button"
          onClick={async () => setInvite(await createInvite(ledger, member))}
          className={`focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`}
        >
          Invite {first} again
        </button>
      )}
    </SheetFrame>
  )
}

function HistoryOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const { replica } = ledger
  const [today] = useState(() => isoDate(new Date()))
  const device = useThisDevice()
  const [not, setNot] = useState<MemberId | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const phones = { dayOf: dayOfIn(ledger), thisPhone: (event: string) => device !== undefined && event.startsWith(`${device}:`) }
  const screen = historyScreen(view, replica.member, today, (event) => sync.status.state !== 'live' && replica.held(event), phones)

  return (
    <Page trail={trails.history(replica.group, screen.group)} detail bottom={<SyncFooter line={footerLine(sync.status)} />}>
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <h1 className="type-title text-ink">History</h1>
      {screen.sections.map((section) => (
        <ListSection key={section.date} label={section.label}>
          {section.joins.map((line) => (
            <Joined
              key={line.event}
              line={line}
              onNot={(event) => {
                opener.current = event.currentTarget
                setNot(line.member)
              }}
            />
          ))}
          {section.rows.length > 0 && (
            <ListSheet>
              <ul>
                {section.rows.map((row) => (
                  <PersonRow
                    key={row.id}
                    face={row.face}
                    name={row.title}
                    line={row.line}
                    amount={row.amount}
                    size="dense"
                    href={expensePath(replica.group, row.id)}
                    removed={row.removed}
                  />
                ))}
              </ul>
            </ListSheet>
          )}
        </ListSection>
      ))}
      {not !== null && <NotThem ledger={ledger} member={not} onClose={() => setNot(null)} returnTo={opener} />}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function History({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <HistoryOf ledger={ledger} /> : null
}
