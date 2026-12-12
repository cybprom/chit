// What the move screens say (14-install-ios-7, -8, -10; ADR-0019 amendment 2026-12-12).
import type { MoveGroup, MoveLink } from '../move-link.ts'
import { listOf } from './balance-model.ts'

export const MOVE_ROW = 'Move to another phone'
export const MOVE_ROW_HINT = 'One link brings all your groups to another phone'
const ACROSS = 'Everything that reached the others comes across.'

const only = (groups: readonly MoveGroup[]): MoveGroup | undefined => (groups.length === 1 ? groups[0] : undefined)

export function moveTitle(move: MoveLink): string {
  const one = only(move.groups)
  return `You’re moving ${one === undefined ? `${move.groups.length} groups` : one.name} to this phone as ${move.as}`
}

export function moveBody(move: MoveLink): string {
  if (only(move.groups) !== undefined) return ACROSS
  const settled = move.groups.filter((g) => g.settled).length
  const parts = [...move.groups.filter((g) => !g.settled).map((g) => g.name), ...(settled === 0 ? [] : [`${settled} settled ${settled === 1 ? 'group' : 'groups'}`])]
  return `${listOf(parts)}. ${ACROSS}`
}

export const moveCommand = (move: MoveLink): string => (only(move.groups) === undefined ? `Join all ${move.groups.length} as ${move.as}` : `Join as ${move.as}`)

export function moveNote(groups: readonly MoveGroup[], as: string): string {
  const one = only(groups)
  return one === undefined
    ? `One link for all ${groups.length} of your groups. Only for your own phones: whoever opens it joins every group as you, ${as}.`
    : `One link for ${one.name}. Only for your own phones: whoever opens it joins it as you, ${as}.`
}
