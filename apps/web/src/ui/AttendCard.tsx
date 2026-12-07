import { Split } from './icons.tsx'
import { type Segment, Sentence } from './Words.tsx'

// The dark card: only where something is contested or could be lost (DESIGN §4, assertion
// 07). The screen decides that; this only draws it. The ring inside is --page (§3 Focus).
// `heads`: the card heads its own screen, with the larger title and no button (DESIGN §2).
export function AttendCard({ title, body, action, onAction, heads = false }: { title: string; body: readonly Segment[]; action?: string; onAction?: (() => void) | undefined; heads?: boolean }) {
  const Heading = heads ? 'h1' : 'h2'
  return (
    <section data-attend className="flex flex-col gap-10 rounded-card card-attend p-18">
      <Heading className={`flex items-start gap-10 ${heads ? 'type-card-title-lg' : 'type-card-title'}`}>
        <Split size={18} />
        <span className="min-w-0">{title}</span>
      </Heading>
      <p className="type-secondary text-attend-quiet">
        <Sentence parts={body} />
      </p>
      {action !== undefined && (
        <button type="button" onClick={onAction} className="focus-ring attend-button min-h-tap self-start rounded-pill px-18 type-button">
          {action}
        </button>
      )}
    </section>
  )
}
