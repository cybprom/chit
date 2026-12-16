import { describe, expect, it } from 'vitest'
import { serves } from './check-live.ts'

const answers = (...list: (Response | Error)[]) => {
  let asked = 0
  const get = async () => {
    const next = list[Math.min(asked++, list.length - 1)]
    if (next === undefined || next instanceof Error) throw next
    return next.clone()
  }
  return { get, asked: () => asked }
}
const fast = { tries: 3, waitMs: 0 }

describe('check-live', () => {
  it('waits through an unreachable address and the previous build', async () => {
    const { get, asked } = answers(new Error('down'), new Response('old'), new Response('new'))
    expect(await serves('https://x.dev', 'new', { ...fast, get })).toBe(true)
    expect(asked()).toBe(3)
  })

  it('fails when the previous build stays, or the right page comes as an error', async () => {
    const old = answers(new Response('old'))
    expect(await serves('https://x.dev', 'new', { ...fast, get: old.get })).toBe(false)
    expect(old.asked()).toBe(3)
    expect(await serves('https://x.dev', 'new', { ...fast, get: answers(new Response('new', { status: 500 })).get })).toBe(false)
  })
})
