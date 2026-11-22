// Screen 03, the reference implementation. The obligation is derived once, here, and
// everything signal-coloured receives it as data (ADR-0015).
import type { GroupId } from 'chit-ledger'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useNow, useSync, useView } from '../ledger/hooks.ts'
import { balanceObligation } from '../obligation.ts'
import { addPath, navigate } from '../route.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { footerWords } from '../ui/footer-state.ts'
import { Header, HeaderBack, HeaderChips } from '../ui/Header.tsx'
import { HeroBand } from '../ui/HeroBand.tsx'
import { ListRow } from '../ui/ListRow.tsx'
import { PersonRow } from '../ui/PersonRow.tsx'
import { Screen } from '../ui/Screen.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { balanceScreen } from './balance-model.ts'

const EMPTY = 'Nobody’s spent anything yet. Add what you paid for and Tally works out who owes what — you don’t have to tell it anything else.'
const SQUARE = 'Everyone’s square — nothing owed in either direction. The group stays here in case someone buys the next round.'

// Often enough that a minute boundary shows within a quarter of a minute.
const AGE_TICK_MS = 15_000

function BalanceOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const sync = useSync(ledger)
  const now = useNow(AGE_TICK_MS)
  const me = ledger.replica.member
  const screen = balanceScreen(view, me, balanceObligation(view, me))
  const { command } = screen
  const add = () => navigate(addPath(ledger.replica.group))

  return (
    <Screen
      header={<Header label={<HeaderBack href="/">ALL GROUPS</HeaderBack>} title={screen.title} aside={<HeaderChips chips={screen.chips} />} />}
      bottom={
        <>
          <SyncFooter words={footerWords(sync.status, sync.movedAt, now)} />
          {/* Payments are not built yet: PAY and SETTLE do nothing. */}
          <CommandBar
            action={
              command && (
                <CommandButton signal={command.signal} onClick={screen.state === 'empty' ? add : undefined}>
                  {command.words}
                </CommandButton>
              )
            }
            rest={screen.add && <CommandButton onClick={add}>{screen.add}</CommandButton>}
          />
        </>
      }
    >
      {screen.state === 'empty' ? (
        <p className="px-6 pt-6 type-sentence text-ink">{EMPTY}</p>
      ) : (
        <HeroBand {...screen.hero} />
      )}
      {screen.state === 'square' && <p className="px-6 pt-6 pb-6 type-sentence text-ink">{SQUARE}</p>}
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
