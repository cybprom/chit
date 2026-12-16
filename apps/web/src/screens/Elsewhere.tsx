import { takeOverHere } from '../ledger/one-tab.ts'
import { Page } from '../ui/Page.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

// Another tab or window holds the writer lock (ADR-0023, DESIGN §10.46): 04-join-6's quiet
// layout with no icon, and a confirm-style button (DESIGN §3 States). No footer: a sync
// state here would be stale.
export default function Elsewhere() {
  return (
    <Page
      bare
      bottom={
        <button
          type="button"
          onClick={() => void takeOverHere()}
          className={`focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`}
        >
          Use Tally here
        </button>
      }
    >
      <div className="flex flex-1 flex-col justify-center gap-14">
        <h1 className="type-title text-ink">Tally is open somewhere else</h1>
        <p className="type-body text-ink-secondary">Tally runs in one tab or window at a time on this phone, so nothing you add gets mixed up.</p>
      </div>
    </Page>
  )
}
