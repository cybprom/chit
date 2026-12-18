// The group list (02-groups-*). Which groups need me is derived once, here; every
// signal-coloured row receives it as data (ADR-0015, DESIGN §10.1).
import type { GroupId } from 'chit-ledger'
import { useLayoutEffect, useRef, useState } from 'react'
import { inviteUrl } from '../invite-link.ts'
import type { DeviceSnapshot, PendingJoin } from '../ledger/device.ts'
import { useGroups } from '../ledger/hooks.ts'
import { groupsObligation } from '../obligation.ts'
import { choosePath, duplicatePath, groupPath, navigate, PASTE_LINK_PATH } from '../route.ts'
import { AttendCard } from '../ui/AttendCard.tsx'
import { appearInTurn } from '../ui/motion.ts'
import { Command } from '../ui/Command.tsx'
import { EmptyState } from '../ui/EmptyState.tsx'
import { groupsFooterLine, SAVED } from '../ui/footer-state.ts'
import { useInstall } from '../install.ts'
import { atRiskNow, usePersisted } from '../storage.ts'
import { Plus, Users } from '../ui/icons.tsx'
import { Link } from '../ui/Link.tsx'
import { ListSection, ListSheet } from '../ui/ListSection.tsx'
import { Disclosure, Expand, GroupRow, SummaryRow } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { trails } from '../ui/TopBar.tsx'
import { type GroupRow as GroupRowModel, type GroupsScreen, groupsScreen } from './groups-model.ts'
import { stackOf } from './join-model.ts'
import { InstallFirst } from './InstallGuide.tsx'

const NEW_GROUP = '/new'
const START = { words: 'Start a group', ready: true } as const
// As on the balance screen (Balance.tsx).
const FOLD = 'Fold into one row'

const Row = ({ row }: { row: GroupRowModel }) => (
  <GroupRow href={groupPath(row.group)} name={row.name} faces={row.faces} more={row.more} line={row.line} amount={row.amount} signal={row.signal} />
)

// "I have an invite link" opens the paste screen (DESIGN §10.3, owner 2026-11-26).
function NoGroups() {
  return (
    <Page
      trail={trails.groups}
      bare
      bottom={
        <>
          <div className="flex flex-col gap-12">
            {/* Above Start a group on an iPhone browser (14-install-ios-new-2). */}
            <InstallFirst />
            <Command command={START} onClick={() => navigate(NEW_GROUP)} />
            {/* The frame's 15/600 link: the button role in --ink. */}
            <Link href={PASTE_LINK_PATH} className="focus-ring flex min-h-tap items-center justify-center type-button text-ink">
              I have an invite link
            </Link>
          </div>
          <SyncFooter line={SAVED} />
        </>
      }
    >
      <EmptyState
        icon={<Users size={24} />}
        title="No groups yet"
        body="A group is everyone sharing costs: a flat, a trip, a crew on a job. Start one, or open the invite link a friend sent you."
      />
    </Page>
  )
}

function Needs({ needs }: { needs: NonNullable<GroupsScreen['needs']> }) {
  const [open, setOpen] = useState(false)
  const { summary } = needs
  return (
    <ListSection label="Needs you" aside={needs.aside}>
      <ListSheet move>
        {summary === null ? (
          <ul className="flex flex-col gap-6">
            {needs.rows.map((row) => (
              <Row key={row.group} row={row} />
            ))}
          </ul>
        ) : (
          <>
            <ul>
              <SummaryRow title={summary.title} line={[open ? summary.lineOpen : summary.line]} amount={summary.amount} signal={summary.signal} />
            </ul>
            <div>
              {/* Expanded, only the summary row keeps the wash: the model gives these rows no signal (assertion 03, DESIGN §10.20). */}
              <Expand open={open}>
                <ul>
                  {needs.rows.map((row) => (
                    <Row key={row.group} row={row} />
                  ))}
                </ul>
              </Expand>
              <Disclosure open={open} onToggle={() => setOpen(!open)} closed={summary.showAll} opened={FOLD} />
            </div>
          </>
        )}
      </ListSheet>
    </ListSection>
  )
}

// Settled groups folded into one row (02-groups-list-default); open, the groups behind it.
function Settled({ settled }: { settled: NonNullable<GroupsScreen['settled']> }) {
  const [open, setOpen] = useState(false)
  return (
    <ListSheet>
      <Expand open={open}>
        <ul>
          {settled.rows.map((row) => (
            <Row key={row.group} row={row} />
          ))}
        </ul>
      </Expand>
      <Disclosure open={open} onToggle={() => setOpen(!open)} closed={settled.words} opened={settled.words} />
    </ListSheet>
  )
}

// A join waiting for signal: a plain row that reopens its screen (DESIGN §10.39).
function Waiting({ joins }: { joins: readonly PendingJoin[] }) {
  return (
    <ListSheet>
      <ul>
        {joins.map((join) => {
          const { faces, more } = stackOf(join.link.hint)
          return <GroupRow key={join.link.token} href={inviteUrl('', join.link)} name={join.link.hint.group} faces={faces} more={more} line="Waiting for signal to join" amount={null} />
        })}
      </ul>
    </ListSheet>
  )
}

// A group new to the list while it shows, as each a move brings joins: in turn (DESIGN §3
// Motion 10). Nothing on opening the list.
function useInTurn(ids: readonly GroupId[]): void {
  const seen = useRef<ReadonlySet<GroupId> | null>(null)
  useLayoutEffect(() => {
    const before = seen.current
    seen.current = new Set(ids)
    if (before === null) return
    const fresh = new Set(ids.filter((id) => !before.has(id)).map(groupPath))
    if (fresh.size > 0) appearInTurn([...document.querySelectorAll('main a')].filter((a) => fresh.has(a.getAttribute('href') ?? '')))
  })
}

export default function Groups({ device }: { device: DeviceSnapshot }) {
  const groups = useGroups(device.groups)
  const standalone = useInstall()?.standalone
  usePersisted()
  useInTurn(device.groups.map((l) => l.replica.group))
  if (groups.length === 0 && device.joins.length === 0) return <NoGroups />
  const screen = groupsScreen(groups, groupsObligation(groups))
  const footer = groupsFooterLine(groups.map((g) => ({ status: g.sync.status, risk: g.sync.status.state !== 'stopped' && atRiskNow(g.sync.status.held, g.sync.heldSince, standalone) })))

  return (
    <Page trail={trails.groups} bare bottom={<SyncFooter line={footer} />}>
      <header className="flex items-center justify-between gap-12">
        <h1 className="type-title text-ink">Groups</h1>
        {/* Secondary (DESIGN §3 States). The frame's 14px label is the button role, as on the dark card. */}
        <Link
          href={NEW_GROUP}
          className="focus-ring flex min-h-tap items-center gap-6 rounded-pill bg-surface px-14 type-button text-ink transition-colors duration-(--duration-release) ease-release hover:bg-field active:bg-selected"
        >
          <Plus size={16} />
          New group
        </Link>
      </header>
      {screen.needs && <Needs needs={screen.needs} />}
      {screen.contested.map((card) => (
        // One open question opens its screen; several open the group (owner, 2026-12-07).
        <AttendCard
          key={card.group}
          title={card.title}
          body={card.body}
          action={card.action}
          onAction={() =>
            navigate(card.expense !== null ? choosePath(card.group, card.expense) : card.duplicate !== null ? duplicatePath(card.group, card.duplicate.claim, card.duplicate.record) : groupPath(card.group))
          }
        />
      ))}
      {device.joins.length > 0 && <Waiting joins={device.joins} />}
      {screen.ticking.length > 0 && (
        <ListSection label="Ticking along">
          <ListSheet>
            <ul>
              {screen.ticking.map((row) => (
                <Row key={row.group} row={row} />
              ))}
            </ul>
          </ListSheet>
        </ListSection>
      )}
      {screen.settled && <Settled settled={screen.settled} />}
    </Page>
  )
}
