import { describe, expect, it } from 'vitest'
import { continueCommand, createCommand } from './commands.ts'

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
  })
})
