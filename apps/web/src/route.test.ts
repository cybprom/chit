import { describe, expect, it } from 'vitest'
import { routeOf } from './route.ts'

describe('routeOf: a path to a screen', () => {
  it('names the four routes', () => {
    expect(routeOf('/')).toEqual({ screen: 'groups' })
    expect(routeOf('/new')).toEqual({ screen: 'new-group' })
    expect(routeOf('/g/0a1b2c')).toEqual({ screen: 'group', group: '0a1b2c' })
    expect(routeOf('/specimen')).toEqual({ screen: 'specimen' })
    expect(routeOf('/g/0a1b2c/add')).toEqual({ screen: 'add-expense', group: '0a1b2c' })
  })

  it('tolerates one trailing slash, as a pasted link may carry it', () => {
    expect(routeOf('/g/0a1b2c/')).toEqual({ screen: 'group', group: '0a1b2c' })
    expect(routeOf('/new/')).toEqual({ screen: 'new-group' })
    expect(routeOf('/g/0a1b2c/add/')).toEqual({ screen: 'add-expense', group: '0a1b2c' })
  })

  it('anything else is no screen, which renders --field (DESIGN §10.8)', () => {
    for (const path of ['/g/', '/g/a/b', '/groups', '/G/abc', '//', '/new/x', '/g/a/add/x', '/g//add']) {
      expect(routeOf(path)).toEqual({ screen: 'none' })
    }
  })
})
