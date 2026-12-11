import { describe, expect, it } from 'vitest'
import { activityFrame, PING, PONG, PresenceBoard, PRESENCE_TTL_MS, parseActivity, parsePresence, presenceFrame } from './presence.ts'

describe('presence frames (ADR-0013, ADR-0009 item 6)', () => {
  it('round-trips activity and presence', () => {
    expect(parseActivity(activityFrame(true))).toEqual({ adding: true })
    expect(parseActivity(activityFrame(false))).toEqual({ adding: false })
    expect(parsePresence(presenceFrame(['m2', 'm1']))).toEqual({ adding: ['m1', 'm2'] })
    expect(parsePresence(presenceFrame([]))).toEqual({ adding: [] })
  })

  it('refuses anything else', () => {
    for (const text of ['{', '[]', '{"t":"activity"}', '{"t":"activity","adding":1}', '{"t":"activity","adding":true,"x":1}', PING, PONG]) {
      expect(parseActivity(text)).toBeUndefined()
    }
    for (const text of ['{"t":"presence"}', '{"t":"presence","adding":"m1"}', '{"t":"presence","adding":[""]}', '{"t":"presence","adding":[1]}', activityFrame(true)]) {
      expect(parsePresence(text)).toBeUndefined()
    }
  })

  it('keeps the ping exact, as the runtime that answers it matches bytes', () => {
    expect(PING).toBe('{"t":"ping"}')
    expect(PONG).toBe('{"t":"pong"}')
  })
})

describe('PresenceBoard', () => {
  it('lists who was heard adding, in member order, until one TTL passes unrefreshed', () => {
    const board = new PresenceBoard()
    board.heard(['m2', 'm1'], 1000)
    expect(board.adding(1000)).toEqual(['m1', 'm2'])
    expect(board.adding(1000 + PRESENCE_TTL_MS - 1)).toEqual(['m1', 'm2'])
    expect(board.adding(1000 + PRESENCE_TTL_MS)).toEqual([])
  })

  it('takes each frame as the whole list: a refresh extends, an absence clears', () => {
    const board = new PresenceBoard()
    board.heard(['m1', 'm2'], 0)
    board.heard(['m1'], 10_000)
    expect(board.adding(10_000)).toEqual(['m1'])
    expect(board.adding(PRESENCE_TTL_MS + 1)).toEqual(['m1'])
    expect(board.next(10_000)).toBe(PRESENCE_TTL_MS)
    board.clear()
    expect(board.adding(10_000)).toEqual([])
    expect(board.next(10_000)).toBeUndefined()
  })
})
