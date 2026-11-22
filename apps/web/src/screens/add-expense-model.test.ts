import { describe, expect, it } from 'vitest'
import { addCommand } from '../obligation.ts'
import { type Key, minorOf, perHead, press } from './add-expense-model.ts'

const typed = (keys: string, digits = 2): string => [...keys].reduce((entry, key) => press(entry, (key === '<' ? 'del' : key) as Key, digits), '')

describe('press: the keypad writes an amount as typed', () => {
  it('types digits and one decimal mark', () => {
    expect(typed('42.5')).toBe('42.5')
    expect(typed('42.50')).toBe('42.50')
    expect(typed('4.2.5')).toBe('4.25')
  })

  it('stops at the currency’s minor digits', () => {
    expect(typed('1.234')).toBe('1.23')
    expect(typed('12.5', 0)).toBe('125')
  })

  it('a leading mark becomes 0., and a leading zero gives way to a digit', () => {
    expect(typed('.5')).toBe('0.5')
    expect(typed('007')).toBe('7')
    expect(typed('0.07')).toBe('0.07')
  })

  it('deletes from the end, and deleting nothing is nothing', () => {
    expect(typed('42.5<')).toBe('42.')
    expect(typed('42.5<<')).toBe('42')
    expect(typed('<<')).toBe('')
  })

  it('caps the whole part at seven digits, far inside a safe integer', () => {
    expect(typed('123456789')).toBe('1234567')
    expect(typed('1234567.89')).toBe('1234567.89')
  })
})

describe('minorOf: typed text to integer minor units, with no float arithmetic (I7)', () => {
  it('pads the minor digits', () => {
    expect(minorOf('42.5', 2)).toBe(4250)
    expect(minorOf('42.', 2)).toBe(4200)
    expect(minorOf('42', 2)).toBe(4200)
    expect(minorOf('0.07', 2)).toBe(7)
    expect(minorOf('125', 0)).toBe(125)
  })

  it('is zero for nothing typed', () => {
    expect(minorOf('', 2)).toBe(0)
    expect(minorOf('0.', 2)).toBe(0)
  })

  it('is exact where floats are not', () => {
    expect(minorOf('0.29', 2)).toBe(29)
    expect(minorOf('1234567.89', 2)).toBe(123456789)
  })
})

const YOU = { id: 'm-you', name: 'Aleks R.' }
const MAYA = { id: 'm-maya', name: 'Maya O.' }
const INES = { id: 'm-ines', name: 'Inés R.' }

describe('perHead: the one number anyone checks at the table (screen 01)', () => {
  it('says each share and how many of you', () => {
    expect(perHead(4250, [YOU, MAYA, INES], YOU.id, 2)).toBe('14.17 each, three of you')
  })

  it('shows the larger share when the split is uneven, as the screenshot does', () => {
    expect(perHead(1000, [YOU, MAYA, INES], YOU.id, 2)).toBe('3.34 each, three of you')
  })

  it('counts people when I am left out', () => {
    expect(perHead(4250, [MAYA, INES], YOU.id, 2)).toBe('21.25 each, two people')
  })

  it('names the one person who has it all', () => {
    expect(perHead(4250, [MAYA], YOU.id, 2)).toBe('42.50, just Maya O.')
    expect(perHead(4250, [YOU], YOU.id, 2)).toBe('42.50, just you')
  })

  it('updates from nothing typed', () => {
    expect(perHead(0, [YOU, MAYA], YOU.id, 2)).toBe('0.00 each, two of you')
  })

  it('writes numerals past twelve', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ id: `m${i}`, name: `P${i}` }))
    expect(perHead(1300, many, 'nobody', 2)).toBe('1.00 each, 13 people')
  })

  it('is nothing when nobody shares it', () => {
    expect(perHead(4250, [], YOU.id, 2)).toBeNull()
  })
})

describe('addCommand: the button repeats the amount (assertion 04)', () => {
  it('is ADD and the amount, in --action', () => {
    const command = addCommand(4250, 3, 2)
    expect(command).toMatchObject({ words: 'ADD 42.50', signal: { colour: 'action' } })
  })

  it('says what is missing while nothing is typed (DESIGN §10.36)', () => {
    expect(addCommand(0, 3, 2)).toEqual({ words: 'TYPE AN AMOUNT', inactive: true })
  })

  it('says what is missing when everyone is left out', () => {
    expect(addCommand(4250, 0, 2)).toEqual({ words: 'PICK WHO SHARED', inactive: true })
  })
})
