// Screen 04, and 21's "no groups yet". Which groups need me is derived once, here, and
// every signal-coloured row receives it as data (ADR-0015, DESIGN §10.32).
import type { DeviceSnapshot } from '../ledger/device.ts'
import { useGroups, useNow } from '../ledger/hooks.ts'
import { firstGroupCommand, groupsObligation } from '../obligation.ts'
import { groupPath, navigate } from '../route.ts'
import { CommandBar, CommandButton } from '../ui/CommandBar.tsx'
import { groupsFooterWords } from '../ui/footer-state.ts'
import { Header, HeaderName } from '../ui/Header.tsx'
import { PersonRow } from '../ui/PersonRow.tsx'
import { Screen } from '../ui/Screen.tsx'
import { Section } from '../ui/Section.tsx'
import { SettledRow } from '../ui/SettledRow.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { groupsScreen } from './groups-model.ts'

const AGE_TICK_MS = 15_000
const NEW_GROUP = '/new'

function NoGroups({ name }: { name: string }) {
  const command = firstGroupCommand()
  return (
    <Screen
      header={<Header title="TALLY" aside={<HeaderName name={name} />} />}
      // Nothing exists to sync, so there is no footer (screen 21).
      bottom={
        <CommandBar
          action={
            <CommandButton signal={command.signal} onClick={() => navigate(NEW_GROUP)}>
              {command.words}
            </CommandButton>
          }
        />
      }
    >
      <p className="border-t-2 border-line px-6 pt-6 type-sentence text-ink">
        Nothing here yet. A group is just a name and the people in it — a flat, a trip, a job. You can make one now and invite anyone later.
      </p>
    </Screen>
  )
}

export default function Groups({ device }: { device: DeviceSnapshot & { readonly name: string } }) {
  const groups = useGroups(device.groups)
  const now = useNow(AGE_TICK_MS)
  if (groups.length === 0) return <NoGroups name={device.name} />
  const screen = groupsScreen(groups, groupsObligation(groups))
  const { needs } = screen

  return (
    <Screen
      header={<Header title="TALLY" aside={<HeaderName name={device.name} />} />}
      bottom={
        <>
          <SyncFooter words={groupsFooterWords(groups.map((g) => g.sync), now)} />
          <CommandBar rest={<CommandButton onClick={() => navigate(NEW_GROUP)}>NEW GROUP</CommandButton>} />
        </>
      }
    >
      {needs && (
        <Section label={needs.label} signal={needs.labelSignal}>
          <ul>
            {needs.summary && <PersonRow {...needs.summary} />}
            {needs.rows.map((row) => (
              <PersonRow key={row.group} {...row} href={groupPath(row.group)} />
            ))}
          </ul>
        </Section>
      )}
      {screen.ticking.length > 0 && (
        <Section label="TICKING ALONG">
          <ul>
            {screen.ticking.map((row) => (
              <PersonRow key={row.group} {...row} href={groupPath(row.group)} />
            ))}
          </ul>
        </Section>
      )}
      {screen.settled.length > 0 && (
        <Section label="SETTLED">
          <ul className="pb-6">
            {screen.settled.map((row) => (
              <SettledRow key={row.group} name={row.name} href={groupPath(row.group)} />
            ))}
          </ul>
        </Section>
      )}
    </Screen>
  )
}
