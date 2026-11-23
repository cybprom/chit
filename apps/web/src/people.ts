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
