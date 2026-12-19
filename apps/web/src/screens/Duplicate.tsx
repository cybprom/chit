// One payment or two (DESIGN §10.35, not drawn): the conflict screen's geometry. The dark
// card heads it, since the question is contested (assertion 07); the two payments sit side by
// side at equal size; the answers are confirm buttons that name their outcome, each waiting
// out the short undo (§10.36). Once decided, back to the group, with no dark card left.
import type { DuplicateChoice, GroupId, PaymentId } from 'chit-ledger'
import { useEffect } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { groupPath, navigate } from '../route.ts'
import { AttendCard } from '../ui/AttendCard.tsx'
import { Command } from '../ui/Command.tsx'
import { Fresh } from '../ui/Fresh.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { Page } from '../ui/Page.tsx'
import { useShortUndo } from '../ui/short-undo.ts'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Version } from './Conflict.tsx'
import { duplicateScreen } from './duplicate-model.ts'
import { Pending } from './People.tsx'

function DuplicateOf({ ledger, claim, record }: { ledger: Ledger; claim: PaymentId; record: PaymentId }) {
  const view = useView(ledger)
  const { replica } = ledger
  const screen = duplicateScreen(view, replica.member, claim, record)
  // Stale when the question changed under the tap: nothing was written, the screen shows it.
  const deciding = useShortUndo((choice: DuplicateChoice) => ownWrite(replica, () => replica.decideDuplicate(choice)))
  const decided = screen === null
  useEffect(() => {
    if (decided) navigate(groupPath(replica.group), { replace: true })
  }, [decided, replica.group])
  if (screen === null) return null
  const pending = deciding.pending === screen.same.choice ? screen.same : deciding.pending === screen.two.choice ? screen.two : null

  return (
    <Page
      trail={trails.duplicate(replica.group, screen.group)}
      detail
      bottom={
        <>
          <div className="flex flex-col gap-12">
            <Fresh k={pending !== null}>
            {pending !== null ? (
              <Pending words={pending.pending} onUndo={deciding.undo} />
            ) : (
              // Stacked, in the cards' order, as on the expense decision screen.
              <div className="flex flex-col gap-10">
                <Command command={screen.same.button} onClick={() => deciding.start(screen.same.choice)} />
                <Command command={screen.two.button} onClick={() => deciding.start(screen.two.choice)} />
              </div>
            )}
            </Fresh>
            <p className="text-center type-secondary text-ink-secondary">{screen.note}</p>
          </div>
          <GroupFooter ledger={ledger} />
        </>
      }
    >
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <AttendCard heads title={screen.title} body={screen.body} />
      <ul aria-label="Payments" className="grid grid-cols-2 gap-10">
        {screen.versions.map((v) => (
          <Version key={v.event} card={v}>
            {null}
          </Version>
        ))}
      </ul>
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function Duplicate({ group, claim, record }: { group: GroupId; claim: PaymentId; record: PaymentId }) {
  const ledger = useLedger(group)
  return ledger ? <DuplicateOf ledger={ledger} claim={claim} record={record} /> : null
}
