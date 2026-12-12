// The install guide on Android (14-install-android-1, 14-install-not-now-*): a quiet card on
// the balance and a row in your own sheet. Never terracotta, never the dark card (DESIGN §10.45).
import { INSTALL_COPY, installCard, installRow } from '../install-model.ts'
import { install, notNow, useInstall } from '../install.ts'
import { ChevronRight, SquarePlus } from '../ui/icons.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export function InstallCard() {
  const facts = useInstall()
  if (facts === undefined || !installCard(facts)) return null
  return (
    <section aria-label={INSTALL_COPY.title} className="flex items-start gap-12 rounded-row bg-surface p-16">
      <span aria-hidden="true" className="flex size-initials-row shrink-0 items-center justify-center rounded-pill bg-field text-ink-secondary">
        <SquarePlus size={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-12">
        <div className="flex flex-col gap-4">
          <h2 className="type-card-title text-ink">{INSTALL_COPY.title}</h2>
          <p className="type-secondary text-ink-secondary">{INSTALL_COPY.why}</p>
        </div>
        <div className="flex flex-wrap items-center gap-14">
          <button type="button" onClick={() => void install()} className={`focus-ring min-h-tap rounded-pill bg-field px-16 type-section-label text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}>
            {INSTALL_COPY.install}
          </button>
          <button type="button" onClick={notNow} className="focus-ring min-h-tap rounded-pill px-4 type-section-label text-ink-secondary">
            {INSTALL_COPY.notNow}
          </button>
        </div>
      </div>
    </section>
  )
}

export function InstallRow() {
  const facts = useInstall()
  if (facts === undefined || !installRow(facts)) return null
  return (
    <button type="button" onClick={() => void install()} className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-4 py-10 text-left text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}>
      <SquarePlus size={16} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body text-ink">{INSTALL_COPY.row}</span>
        <span className="type-secondary text-ink-secondary">{INSTALL_COPY.rowHint}</span>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
