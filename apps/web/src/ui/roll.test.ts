import { describe, expect, it } from 'vitest'
import { type Column, stillColumns, turn } from './roll.ts'

const done = () => 0
const waiting = (columns: readonly Column[]) => (place: number) => columns.find((c) => c.place === place)?.left ?? 0
// "was>now" for each column that moves, "=" for one that does not, left to right.
const told = (columns: readonly Column[]) => columns.map((c) => (c.left === 0 ? `=${c.now}` : `${c.was.join('')}>${c.now}`))
const rolled = (from: string, to: string) => turn(stillColumns(from), to, done)

describe('the rolling total (DESIGN §3 Motion 1, ADR-0025)', () => {
  it('moves only the digits that changed, matched by place value', () => {
    expect(told(rolled('103.90', '146.40'))).toEqual(['=1', '0>4', '3>6', '=.', '9>4', '=0'])
  })

  it('brings a new digit in from nothing, and its comma with it', () => {
    expect(told(rolled('42.50', '142.50'))).toEqual([' >1', '=4', '=2', '=.', '=5', '=0'])
    expect(told(rolled('999.99', '1,284.50'))).toEqual([' >1', ' >,', '9>2', '9>8', '9>4', '=.', '9>5', '9>0'])
  })

  it('takes a lost digit out to nothing', () => {
    expect(told(rolled('1,018.00', '0.00'))).toEqual(['1> ', ',> ', '0> ', '1> ', '8>0', '=.', '=0', '=0'])
  })

  it('has no minor digits to line up on in a currency without them', () => {
    expect(told(rolled('900', '1,200'))).toEqual([' >1', ' >,', '9>2', '=0', '=0'])
  })

  it('a column already going to the right digit is left alone', () => {
    const first = rolled('18.00', '42.00')
    const second = turn(first, '43.00', () => 0.5)
    expect(second.find((c) => c.place === 4)).toBe(first.find((c) => c.place === 4))
  })

  it('a change in mid-roll starts from what is showing', () => {
    const first = rolled('18.00', '42.00')
    const units = turn(first, '45.00', () => 0.25).find((c) => c.place === 3)
    // Three quarters of the way from 8 to 2: both are in the window, then 5 comes.
    expect(units).toEqual({ place: 3, was: ['8', '2'], now: '5', left: 1.25 })
  })

  it('a column that has not started yet never shows the total it skipped', () => {
    const first = rolled('18.00', '42.00')
    expect(told(turn(first, '45.00', waiting(first)))).toEqual(['1>4', '8>5', '=.', '=0', '=0'])
    expect(told(turn(first, '18.00', waiting(first)))).toEqual(['=1', '=8', '=.', '=0', '=0'])
  })

  it('drops a column once it has left', () => {
    const first = rolled('118.00', '18.00')
    expect(told(turn(first, '19.00', done))).toEqual(['=1', '8>9', '=.', '=0', '=0'])
  })

  it('always reads as the latest total', () => {
    let columns = stillColumns('0.00')
    for (const [to, left] of [['1,284.50', 0.4], ['9.99', 1], ['100.00', 0], ['124,880.50', 0.7]] as const) {
      columns = turn(columns, to, (place) => Math.min(left, columns.find((c) => c.place === place)?.left ?? 0))
      expect(columns.map((c) => c.now).join('').trim()).toBe(to)
    }
  })
})
