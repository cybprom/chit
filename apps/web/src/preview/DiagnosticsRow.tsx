// Your own sheet's way to /diagnostics in preview builds, where an installed app has no
// address bar. The row pattern of the Move row beside it; never in production (check-preview).
import { navigate } from '../route.ts'
import { ChevronRight, Smartphone } from '../ui/icons.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export default function DiagnosticsRow() {
  return (
    <button type="button" onClick={() => navigate('/diagnostics')} className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-4 py-10 text-left text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}>
      <Smartphone size={16} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body text-ink">Diagnostics</span>
        <span className="type-secondary text-ink-secondary">What decides the storage card on this phone</span>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
