// An amount whose changed digits roll to their new values (DESIGN §3 Motion 1). Its text is
// the new amount from the first frame; the old digits are drawn from attributes, so nothing
// that reads the page ever meets them. At rest it is plain text.
import { useLayoutEffect, useRef, useState } from 'react'
import { offsetOf, reducedMotion, rollUp, slide } from './motion.ts'
import { BLANK, type Column, stillColumns, turn } from './roll.ts'

const widthOf = (element: Element): number => element.getBoundingClientRect().width

// `from`: what it said before, when it opens on a change already made.
export function RollingAmount({ amount, from, className }: { amount: string; from: string; className: string }) {
  const strip = useRef<HTMLSpanElement>(null)
  const shown = useRef(from)
  const rolling = useRef<readonly Column[] | null>(null)
  const running = useRef(new Map<number, { column: Column; motion: Animation }>())
  const sliding = useRef<Animation | null>(null)
  // Where the last digit is on screen when a change lands in mid-roll.
  const last = useRef<number | null>(null)
  const [columns, setColumns] = useState<readonly Column[] | null>(null)

  useLayoutEffect(() => {
    if (shown.current === amount) return
    const was = rolling.current ?? stillColumns(shown.current)
    shown.current = amount
    const cells = strip.current === null ? [] : [...strip.current.children]
    const cellOf = (place: number) => cells[cells.length - 1 - place]
    const leftOf = (place: number) => {
      const cell = cellOf(place)
      return cell === undefined ? 0 : Math.max(0, offsetOf(cell).y / cell.getBoundingClientRect().height)
    }
    last.current = strip.current === null ? null : (cellOf(0)?.getBoundingClientRect().left ?? 0) - (strip.current.parentElement?.getBoundingClientRect().left ?? 0)
    rolling.current = reducedMotion() ? null : turn(was, amount, leftOf)
    setColumns(rolling.current)
  }, [amount])

  // Before the first paint of the new amount, so there is no frame of it at rest.
  useLayoutEffect(() => {
    const el = strip.current
    if (columns === null || el === null) return
    const cells = [...el.children]
    let turns = 0
    // The strip closes over a lost digit only as that digit leaves: any sooner and the digits
    // still waiting their turn would read as an amount that was never true.
    let closing = 0
    let able = true
    const places = new Set(columns.map((c) => c.place))
    for (const [place, { motion }] of running.current) {
      if (places.has(place)) continue
      motion.cancel()
      running.current.delete(place)
    }
    for (const [i, column] of [...columns.entries()].reverse()) {
      const before = running.current.get(column.place)
      const cell = cells[i]
      if (before?.column === column || cell === undefined) continue
      before?.motion.cancel()
      running.current.delete(column.place)
      if (column.left === 0) continue
      if (column.now === BLANK && closing === 0 && last.current === null) closing = turns
      // One already moving carries on at once; the rest take their turn from the right.
      const motion = rollUp(cell, column.left, Number.isInteger(column.left) ? turns++ : 0)
      if (motion === null) able = false
      else running.current.set(column.place, { column, motion })
    }

    const widths = (some: (c: Column) => boolean) => columns.reduce((sum, c, i) => sum + (some(c) && cells[i] !== undefined ? widthOf(cells[i]) : 0), 0)
    const to = -widths((c) => c.now === BLANK)
    const lead = widths((c) => c.place > 0)
    const start = last.current === null ? -widths((c) => c.was.length === 1 && c.was[0] === BLANK) : last.current - lead
    sliding.current?.cancel()
    sliding.current = Math.abs(start) < 0.5 && to === 0 ? null : slide(el, start, to, closing)

    const rest = () => {
      if (rolling.current !== columns) return
      rolling.current = null
      running.current.clear()
      sliding.current = null
      setColumns(null)
    }
    if (!able) return rest()
    const motions = [...running.current.values()].map((r) => r.motion)
    if (sliding.current !== null) motions.push(sliding.current)
    Promise.all(motions.map((m) => m.finished)).then(rest, () => undefined)
  }, [columns])

  if (columns === null) return <span className={className}>{amount}</span>
  return (
    <span className={`${className} roll`}>
      <span ref={strip} className="roll-strip">
        {columns.map(({ place, was, now }) => (
          <span key={place} className="roll-column" data-was={was.length === 0 ? undefined : was.join('\n')} data-gone={now === BLANK ? was.find((g) => g !== BLANK) : undefined}>
            {now === BLANK ? null : now}
          </span>
        ))}
      </span>
    </span>
  )
}
