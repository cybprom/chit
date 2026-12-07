// Every position (09-settle-audit-2-every-position): what each person owes or is owed
// overall, the two totals, and the check that they agree. Nothing to do here, so no signal.
import type { GroupId } from 'chit-ledger'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useView } from '../ledger/hooks.ts'
import { planPath } from '../route.ts'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { Check } from '../ui/icons.tsx'
import { ListSection, ListSheet } from '../ui/ListSection.tsx'
import { PersonRow } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Sentence } from '../ui/Words.tsx'
import { auditScreen, type Position } from './plan-model.ts'

// `quiet`: a square person, in --ink-secondary as the frame draws them (the removed row's look).
function Positions({ rows, quiet = false }: { rows: readonly Position[]; quiet?: boolean }) {
  return (
    <ListSheet>
      <ul>
        {rows.map((r) => (
          <PersonRow key={r.member} face={r.face} name={r.name} line={r.line} amount={r.amount} size="dense" removed={quiet} />
        ))}
      </ul>
    </ListSheet>
  )
}

function AuditOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const { group, member } = ledger.replica
  const screen = auditScreen(view, member)
  const name = view.group?.name ?? ''
  return (
    <Page trail={trails.audit(group, name)} detail bottom={<GroupFooter ledger={ledger} />}>
      <TopBar href={planPath(group)} label="Settle up" />
      <h1 className="type-title text-ink">Every position</h1>
      <p className="type-body text-ink-secondary">{screen.intro}</p>
      {screen.owe.rows.length > 0 && (
        <ListSection label="Owe overall" aside={screen.owe.total}>
          <Positions rows={screen.owe.rows} />
        </ListSection>
      )}
      {screen.owed.rows.length > 0 && (
        <ListSection label="Owed overall" aside={screen.owed.total}>
          <Positions rows={screen.owed.rows} />
        </ListSection>
      )}
      {screen.square.length > 0 && <Positions rows={screen.square} quiet />}
      <p className="flex items-center justify-center gap-8 type-secondary text-ink-secondary">
        <Check size={14} />
        <span>
          <Sentence parts={screen.check} />
        </span>
      </p>
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function PlanAudit({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <AuditOf ledger={ledger} /> : null
}
