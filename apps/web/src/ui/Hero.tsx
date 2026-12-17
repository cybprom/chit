import { useLayoutEffect, useRef } from 'react'
import { fadeIn } from './motion.ts'
import { OneItem } from './OneItem.tsx'
import { RollingAmount } from './RollingAmount.tsx'

// Above 99,999.99 the total steps down from Display to Move, the symbol with it (DESIGN §3
// Long content). Never signal-coloured. `from`: what it said before a change this person made
// on another screen; a change that arrives while it shows goes from what it says. New words
// fade in with the old already gone, so old words never stand over a new total (§3 Motion 1).
const STEP_DOWN_FROM_DIGITS = 8

export function Hero({ hero, from }: { from: { label: string | null; figure: string }; hero: { label: string; glyph: string; amount: string; spoken: string; note: string | null } }) {
  const long = hero.amount.replace(/\D/g, '').length >= STEP_DOWN_FROM_DIGITS
  const words = useRef<HTMLHeadingElement>(null)
  const said = useRef(from.label)
  useLayoutEffect(() => {
    const before = said.current
    said.current = hero.label
    if (before !== null && before !== hero.label && words.current !== null) fadeIn(words.current)
  }, [hero.label])
  return (
    <section className="flex flex-col">
      <h2 ref={words} className="type-body text-ink-secondary">{hero.label}</h2>
      <OneItem label={hero.spoken} className="flex items-center gap-4">
        <span className={`${long ? 'type-symbol-move' : 'type-symbol-display'} text-ink-secondary`}>{hero.glyph}</span>
        <RollingAmount amount={hero.amount} from={from.figure} className={`${long ? 'type-move' : 'type-display'} text-ink`} />
      </OneItem>
      {hero.note !== null && <p className="type-body text-ink-secondary">{hero.note}</p>}
    </section>
  )
}
