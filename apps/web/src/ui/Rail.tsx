import type { Signal } from '../obligation.ts'
import { signalRail } from './signal.ts'

// 3px down the left edge, bleeding to the column edge (DESIGN §3). Absolute, so the row's
// text keeps the gutter whether or not a rail is drawn. The parent must be relative.
export function Rail({ signal }: { signal: Signal }) {
  return <span aria-hidden="true" data-rail className={`absolute inset-y-0 left-0 border-l-3 ${signalRail(signal)}`} />
}
