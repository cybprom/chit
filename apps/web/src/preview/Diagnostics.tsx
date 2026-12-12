// /diagnostics, in preview builds only (preview/preview.ts): what decides state 06 on this
// phone, for testing it on a real one. Ages are coarse and relative; no clock time.
import { useEffect, useState } from 'react'
import { useInstall } from '../install.ts'
import { storedPersist } from '../ledger/device.ts'
import { useDevice, useGroups } from '../ledger/hooks.ts'
import { atRiskNow, usePersisted } from '../storage.ts'
import { RISK_AFTER } from '../storage-model.ts'
import { Page } from '../ui/Page.tsx'
import { TopBar } from '../ui/TopBar.tsx'
import { PREVIEW_MARKER } from './preview.ts'

const MIB = 1024 * 1024
const mib = (bytes: number | undefined): string => (bytes === undefined ? 'unknown' : `${(bytes / MIB).toFixed(2)} MiB`)
const ago = (ms: number): string => (ms < 60_000 ? `${Math.round(ms / 1000)} s ago` : `${Math.round(ms / 60_000)} min ago`)

function Row({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex min-h-tap items-center justify-between gap-12 border-b border-line">
      <span className="type-body text-ink-secondary">{label}</span>
      <span className="min-w-0 text-right type-body text-ink">{value}</span>
    </li>
  )
}

export default function Diagnostics() {
  const device = useDevice()
  const groups = useGroups(device?.groups ?? [])
  const install = useInstall()
  const persisted = usePersisted()
  const [asked, setAsked] = useState<string | undefined>()
  const [estimate, setEstimate] = useState<StorageEstimate | undefined>()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const read = () => {
      setNow(Date.now())
      void storedPersist().then(setAsked).catch(() => undefined)
      void navigator.storage?.estimate?.().then(setEstimate).catch(() => undefined)
    }
    read()
    const timer = setInterval(read, 2_000)
    return () => clearInterval(timer)
  }, [])
  const answer = (() => {
    if (asked === undefined || asked === '') return 'Not asked yet'
    try {
      const { granted, supported } = JSON.parse(asked) as { granted?: boolean; supported?: boolean }
      return supported === false ? 'No storage API' : granted ? 'Asked: granted' : 'Asked: refused'
    } catch {
      return 'Asked: unreadable'
    }
  })()
  return (
    <Page bottom={null}>
      <TopBar href="/" label="Groups" />
      <h1 data-build={PREVIEW_MARKER} className="type-title text-ink">
        Diagnostics
      </h1>
      <ul>
        <Row label="persist()" value={answer} />
        <Row label="persisted() now" value={persisted === undefined ? 'reading' : persisted ? 'yes' : 'no'} />
        <Row label="Running as" value={install === undefined ? 'reading' : install.standalone ? 'Installed app' : 'Browser tab'} />
        <Row label="Platform" value={install?.platform ?? 'other'} />
        <Row label="Storage used" value={mib(estimate?.usage)} />
        <Row label="Storage quota" value={mib(estimate?.quota)} />
        <Row label="Risk after (tab, installed)" value={`${RISK_AFTER.tab / 60_000} min, ${RISK_AFTER.installed / 60_000} min`} />
      </ul>
      {groups.map((g) => (
        <section key={g.group} className="flex flex-col gap-4">
          <h2 className="type-card-title text-ink">{g.view.group?.name ?? g.group}</h2>
          <ul>
            <Row label="Sync" value={g.sync.status.state} />
            <Row label="Held" value={String(g.sync.status.held)} />
            <Row label="Oldest held" value={g.sync.heldSince === undefined ? 'none' : ago(now - g.sync.heldSince)} />
            <Row label="State 06" value={atRiskNow(g.sync.status.held, g.sync.heldSince, install?.standalone) ? 'showing' : 'not showing'} />
          </ul>
        </section>
      ))}
    </Page>
  )
}
