import { describe, expect, it } from 'vitest'
import { auditPath, duplicatePath, choosePath, editPath, expensePath, mergedPath, openingOf, historyPath, PASTE_LINK_PATH, peoplePath, planPath, routeOf } from './route.ts'

describe('routeOf: a path to a screen', () => {
  it('names the four routes', () => {
    expect(routeOf('/')).toEqual({ screen: 'groups' })
    expect(routeOf('/new')).toEqual({ screen: 'new-group' })
    expect(routeOf('/g/0a1b2c')).toEqual({ screen: 'group', group: '0a1b2c' })
    expect(routeOf('/specimen')).toEqual({ screen: 'specimen' })
    expect(routeOf('/g/0a1b2c/add')).toEqual({ screen: 'add-expense', group: '0a1b2c' })
    expect(routeOf('/g/0a1b2c/history')).toEqual({ screen: 'history', group: '0a1b2c' })
    expect(routeOf('/g/0a1b2c/people')).toEqual({ screen: 'people', group: '0a1b2c' })
    expect(routeOf('/g/0a1b2c/settle')).toEqual({ screen: 'plan', group: '0a1b2c' })
    expect(routeOf('/g/0a1b2c/settle/positions')).toEqual({ screen: 'audit', group: '0a1b2c' })
    expect(routeOf('/j')).toEqual({ screen: 'join' })
    expect(routeOf('/join')).toEqual({ screen: 'paste-link' })
    expect(routeOf('/g/0a1b2c/e/9f8e')).toEqual({ screen: 'expense', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf('/g/0a1b2c/e/9f8e/edit')).toEqual({ screen: 'edit-expense', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf('/g/0a1b2c/e/9f8e/choose')).toEqual({ screen: 'choose', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf('/g/0a1b2c/e/9f8e/merged')).toEqual({ screen: 'merged', group: '0a1b2c', expense: '9f8e' })
  })

  it('builds the paths it reads', () => {
    expect(routeOf(historyPath('0a1b2c'))).toEqual({ screen: 'history', group: '0a1b2c' })
    expect(routeOf(expensePath('0a1b2c', '9f8e'))).toEqual({ screen: 'expense', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf(editPath('0a1b2c', '9f8e'))).toEqual({ screen: 'edit-expense', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf(choosePath('0a1b2c', '9f8e'))).toEqual({ screen: 'choose', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf(mergedPath('0a1b2c', '9f8e'))).toEqual({ screen: 'merged', group: '0a1b2c', expense: '9f8e' })
    expect(routeOf(peoplePath('0a1b2c'))).toEqual({ screen: 'people', group: '0a1b2c' })
    expect(routeOf(planPath('0a1b2c'))).toEqual({ screen: 'plan', group: '0a1b2c' })
    expect(routeOf(auditPath('0a1b2c'))).toEqual({ screen: 'audit', group: '0a1b2c' })
    expect(routeOf(duplicatePath('0a1b2c', 'c1', 'r1'))).toEqual({ screen: 'duplicate', group: '0a1b2c', claim: 'c1', record: 'r1' })
    expect(routeOf(PASTE_LINK_PATH)).toEqual({ screen: 'paste-link' })
  })

  it('tolerates one trailing slash, as a pasted link may carry it', () => {
    expect(routeOf('/g/0a1b2c/')).toEqual({ screen: 'group', group: '0a1b2c' })
    expect(routeOf('/new/')).toEqual({ screen: 'new-group' })
    expect(routeOf('/g/0a1b2c/add/')).toEqual({ screen: 'add-expense', group: '0a1b2c' })
  })

  it('anything else is no screen, which renders --field (DESIGN §10.8)', () => {
    for (const path of ['/g/', '/g/a/b', '/groups', '/G/abc', '//', '/new/x', '/g/a/add/x', '/g//add', '/g/a/e', '/g/a/e/', '/g/a/e/b/c', '/g/a/history/x', '/g/a/e/b/edit/x', '/g/a/e/b/choose/x', '/g/a/e/b/chose', '/g/a/settle/x', '/g/a/settle/positions/x', '/g/a/twice/c', '/g/a/twice/c/r/x']) {
      expect(routeOf(path)).toEqual({ screen: 'none' })
    }
  })
})

describe('a row that opens a screen named after it (DESIGN §3 Motion 5)', () => {
  it('a group on the list and an expense on the balance, there and back', () => {
    expect(openingOf('/', '/g/a')).toEqual({ row: '/g/a', opens: true, amount: false })
    expect(openingOf('/g/a', '/')).toEqual({ row: '/g/a', opens: false, amount: false })
    expect(openingOf('/g/a', '/g/a/e/x')).toEqual({ row: '/g/a/e/x', opens: true, amount: true })
    expect(openingOf('/g/a/e/x', '/g/a')).toEqual({ row: '/g/a/e/x', opens: false, amount: true })
  })

  it('every other change of screen cuts', () => {
    for (const [from, to] of [['/', '/new'], ['/', '/g/a/e/x'], ['/g/a', '/g/b'], ['/g/a', '/g/b/e/x'], ['/g/a/e/x', '/'], ['/g/a/history', '/g/a/e/x'], ['/g/a/e/x/choose', '/g/a/e/x'], ['/g/a/e/x/edit', '/g/a/e/x'], ['/g/a', '/g/a/people'], ['/g/a/settle', '/g/a'], ['/j', '/g/a'], ['/g/a', '/g/a'], ['/', '/']] as const)
      expect(openingOf(from, to), `${from} to ${to}`).toBeNull()
  })
})
