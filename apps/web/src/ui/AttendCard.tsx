import { Split } from './icons.tsx'
import { type Segment, Sentence } from './Words.tsx'

// The dark card: only where something is contested or could be lost (DESIGN §4, assertion
// 07). The screen decides that; this only draws it. The ring inside is --page (§3 Focus).
export function AttendCard({ title, body, action, onAction }: { title: string; body: readonly Segment[]; action: string; onAction?: (() => void) | undefined }) {
  return (
    <section data-attend className="flex flex-col gap-10 rounded-card card-attend p-18">
      <h2 className="flex items-start gap-10 type-card-title">
        <Split size={18} />
        <span className="min-w-0">{title}</span>
      </h2>
      <p className="type-secondary text-attend-quiet">
        <Sentence parts={body} />
      </p>
      <button type="button" onClick={onAction} className="focus-ring attend-button min-h-tap self-start rounded-pill px-18 type-button">
        {action}
      </button>
    </section>
  )
}
