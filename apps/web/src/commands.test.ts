import { describe, expect, it } from 'vitest'
import { addCommand, assignCommand, continueCommand, createCommand, paidCommand } from './commands.ts'

describe('form commands: inactive until the input is there, saying what is missing (DESIGN §3 States)', () => {
  it('first run: a name, then "Continue as" it (01-first-run-name-*)', () => {
    expect(continueCommand('  ')).toEqual({ words: 'Type a name to continue', ready: false })
    expect(continueCommand(' Ade ')).toEqual({ words: 'Continue as Ade', ready: true })
  })

  it('create group: a name and at least one person besides you (03-create-group-*)', () => {
    expect(createCommand('', 0)).toEqual({ words: 'Name the group and add someone', ready: false })
    expect(createCommand(' Ski house, Jan ', 0)).toEqual({ words: 'Add at least one person', ready: false })
    expect(createCommand('  ', 2)).toEqual({ words: 'Name the group', ready: false })
    expect(createCommand(' Ski house, Jan ', 1)).toEqual({ words: 'Create Ski house, Jan', ready: true })
  })

  it('carries no signal: a form command is never a money move (DESIGN §4)', () => {
    expect(Object.keys(createCommand('Flat', 1)).sort()).toEqual(['ready', 'words'])
    expect(Object.keys(continueCommand('Ade')).sort()).toEqual(['ready', 'words'])
    expect(Object.keys(addCommand(add)).sort()).toEqual(['amount', 'ready', 'words'])
  })
})

const add = { amountMinor: 4250, sharing: 9, payerGap: 0, splitGap: 0, percent: false, digits: 2 }

describe('add expense: the button repeats the amount (06-add-expense-*, assertion 04)', () => {
  it('is Add and the amount once everything adds up', () => {
    expect(addCommand(add)).toEqual({ words: 'Add', amount: '42.50', ready: true })
    expect(addCommand({ ...add, amountMinor: 128450 })).toMatchObject({ amount: '1,284.50' })
  })

  it('edit says Save and repeats the new amount (07-expense-3-edit)', () => {
    expect(addCommand({ ...add, amountMinor: 4600, verb: 'Save' })).toEqual({ words: 'Save', amount: '46.00', ready: true })
    expect(addCommand({ ...add, amountMinor: 0, verb: 'Save' })).toEqual({ words: 'Type an amount', ready: false })
  })

  it('in another currency, names it by code, and asks for a rate before anything else adds up (06-add-expense-other-currency)', () => {
    expect(addCommand({ ...add, amountMinor: 4502, code: 'CHF' })).toEqual({ words: 'Add', amount: 'CHF 45.02', ready: true })
    expect(addCommand({ ...add, amountMinor: 4502, code: 'CHF', noRate: true })).toEqual({ words: 'Type a rate', ready: false })
    expect(addCommand({ ...add, amountMinor: 0, code: 'CHF', noRate: true })).toEqual({ words: 'Type an amount', ready: false })
    expect(addCommand({ ...add, amountMinor: 4502, code: 'CHF', noRate: true, sharing: 0 })).toEqual({ words: 'Pick who shared', ready: false })
  })

  it('asks for the amount first, then who shared (06-add-expense-empty, -pick-who-shared)', () => {
    expect(addCommand({ ...add, amountMinor: 0, sharing: 0 })).toEqual({ words: 'Type an amount', ready: false })
    expect(addCommand({ ...add, sharing: 0 })).toEqual({ words: 'Pick who shared', ready: false })
  })

  it('says what a sheet left not adding up, who paid before the split', () => {
    expect(addCommand({ ...add, splitGap: 450 })).toEqual({ words: 'Assign 4.50 more to finish', ready: false })
    expect(addCommand({ ...add, splitGap: -450 })).toEqual({ words: 'Take 4.50 off to finish', ready: false })
    expect(addCommand({ ...add, splitGap: 2000, percent: true })).toEqual({ words: 'Assign 20% more to finish', ready: false })
    expect(addCommand({ ...add, splitGap: 1250, percent: true })).toMatchObject({ words: 'Assign 12.5% more to finish' })
    expect(addCommand({ ...add, payerGap: 450, splitGap: 100 })).toEqual({ words: 'Say who paid the other 4.50', ready: false })
    expect(addCommand({ ...add, payerGap: -450 })).toEqual({ words: 'Payers come to 4.50 too much', ready: false })
  })
})

describe('sheet commands', () => {
  const done = { words: 'Done', ready: true }
  it('hold the unassigned amount until the sum is right (06-add-expense-exact-left-to-assign)', () => {
    expect(assignCommand(450, (n) => `${n}`, done)).toEqual({ words: 'Assign 450 more to finish', ready: false })
    expect(assignCommand(0, (n) => `${n}`, done)).toBe(done)
    expect(paidCommand(0, 2, done)).toBe(done)
  })
})
