// The group history (05-history-2), reached by "See all" on the balance. Days are the dates
// people gave; within a day, rows say who paid and anything not sent yet. Never a dark card
// (assertion 07), never a clock (assertion 15).
import type { GroupId } from 'chit-ledger'
import { useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useSync, useView } from '../ledger/hooks.ts'
import { expensePath, groupPath } from '../route.ts'
import { footerLine } from '../ui/footer-state.ts'
import { ListSection, ListSheet } from '../ui/ListSection.tsx'
import { PersonRow } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { isoDate } from '../when.ts'
import { historyScreen } from './history-model.ts'

function HistoryOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const { replica } = ledger
  const [today] = useState(() => isoDate(new Date()))
  const screen = historyScreen(view, replica.member, today, (event) => sync.status.state !== 'live' && replica.held(event))

  return (
    <Page trail={trails.history(replica.group, screen.group)} detail bottom={<SyncFooter line={footerLine(sync.status)} />}>
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <h1 className="type-title text-ink">History</h1>
      {screen.sections.map((section) => (
        <ListSection key={section.date} label={section.label}>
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
        </ListSection>
      ))}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function History({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <HistoryOf ledger={ledger} /> : null
}
