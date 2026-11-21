// Screen 03, the reference implementation. The obligation is derived once, here, and
// everything signal-coloured receives it as data (ADR-0015).
import type { GroupId } from 'chit-ledger'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useNow, useSync, useView } from '../ledger/hooks.ts'
import { balanceObligation } from '../obligation.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { footerWords } from '../ui/footer-state.ts'
import { Header } from '../ui/Header.tsx'
import { HeroBand } from '../ui/HeroBand.tsx'
import { ListRow } from '../ui/ListRow.tsx'
import { PersonRow } from '../ui/PersonRow.tsx'
import { Screen } from '../ui/Screen.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { balanceScreen } from './balance-model.ts'

// Often enough that a minute boundary shows within a quarter of a minute.
const AGE_TICK_MS = 15_000

function BalanceOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const now = useNow(AGE_TICK_MS)
  const me = ledger.replica.member
  const screen = balanceScreen(view, me, balanceObligation(view, me))
  const { command } = screen

  return (
    <Screen
      header={<Header label="GROUP" title={screen.title} chips={screen.chips} />}
      bottom={
        <>
          <SyncFooter words={footerWords(sync.status, sync.movedAt, now)} />
          {/* Payments and adding an expense are not built yet: both commands do nothing. */}
          <CommandBar
            action={command && <CommandButton signal={command.signal}>{command.words}</CommandButton>}
            rest={<CommandButton>ADD</CommandButton>}
          />
        </>
      }
    >
      <HeroBand {...screen.hero} />
      <ul>
        {screen.summary && <PersonRow {...screen.summary} />}
        {screen.rows.map((row) => (
          <PersonRow key={row.member} name={row.name} meta={row.meta} amount={row.amount} signal={row.signal} />
        ))}
      </ul>
      {screen.recent.length > 0 && (
        <section className="flex flex-col gap-3 border-t-2 border-line px-6 pt-5 pb-6">
          <h2 className="type-label text-ink-meta">RECENT</h2>
          <ul className="flex flex-col gap-2">
            {screen.recent.map((row) => (
              <ListRow key={row.id} name={row.description} by={row.payer} amount={row.amount} />
            ))}
          </ul>
        </section>
      )}
    </Screen>
  )
}

// Until storage is open, or for a group this device is not in: --field only (DESIGN §10.8).
export default function Balance({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <BalanceOf ledger={ledger} /> : null
}
