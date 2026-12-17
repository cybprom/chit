// The rolling total as data (DESIGN §3 Motion 1). An amount is columns counted from the right:
// the minor digits are fixed per currency and commas fall every third digit, so the same
// place is always the same column.
export type Column = {
  readonly place: number
  // What is above the window and rolls out of it, oldest first; a blank is a digit not there.
  readonly was: readonly string[]
  readonly now: string
  // How far it has to travel when it starts, in digits. 0 is still.
  readonly left: number
}

export const BLANK = ' '

const glyphAt = (amount: string, place: number): string => amount[amount.length - 1 - place] ?? BLANK

export const stillColumns = (amount: string): Column[] => [...amount].map((now, i) => ({ place: amount.length - 1 - i, was: [], now, left: 0 }))

// The digits a moving column has in its window, and how far the first is already out of it.
function showing({ was, now }: Column, left: number): { glyphs: string[]; out: number } {
  const strip = [...was, now]
  const top = was.length - left
  const first = Math.floor(top + 0.001)
  return { glyphs: strip.slice(first, Math.ceil(top - 0.001) + 1), out: Math.max(0, top - first) }
}

// The columns on their way to `to`. `leftOf` says how far each still has to go right now.
export function turn(columns: readonly Column[], to: string, leftOf: (place: number) => number): Column[] {
  const places = Math.max(to.length, ...columns.map((c) => c.place + 1))
  const next: Column[] = []
  for (let place = places - 1; place >= 0; place--) {
    const now = glyphAt(to, place)
    const column = columns.find((c) => c.place === place)
    const left = column === undefined ? 0 : leftOf(place)
    if (column !== undefined && column.now === now) {
      if (now !== BLANK || left > 0) next.push(column)
      continue
    }
    const { glyphs, out } = column === undefined ? { glyphs: [BLANK], out: 0 } : showing(column, left)
    if (glyphs.every((g) => g === now)) {
      if (now !== BLANK) next.push({ place, was: [], now, left: 0 })
    } else next.push({ place, was: glyphs, now, left: glyphs.length - out })
  }
  return next
}
