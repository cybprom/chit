// How a member is shown: an initial on their person colour (DESIGN §1 Person colours).
import type { MemberId, View } from 'chit-ledger'
import { initial } from './format.ts'

export type PersonColour = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
export type Face = { readonly key: string; readonly initial: string; readonly colour: PersonColour }

// By member order, so everyone sees the same colour for the same person; past nine it
// repeats. A local choice: how a member gets a colour is open (DESIGN §10.28).
export function faceOf(view: View, id: MemberId, name: string): Face {
  const index = Math.max(0, view.members.findIndex((m) => m.id === id))
  return { key: id, initial: initial(name), colour: ((index % 9) + 1) as PersonColour }
}

// The colour a row has before its member exists: by row order, as faceOf is by member order.
export const faceAt = (index: number, key: string, name: string): Face => ({ key, initial: initial(name), colour: ((index % 9) + 1) as PersonColour })

// Circles before +N (DESIGN §3 Spacing: header circles, max four then +N).
const STACK = 4

export const stack = (faces: readonly Face[]): { faces: readonly Face[]; more: number } =>
  faces.length > STACK ? { faces: faces.slice(0, STACK), more: faces.length - STACK } : { faces, more: 0 }
