// A phone the server has refused for good (DESIGN §3 Sync footer, state 07; owner
// 2026-11-26). What it added cannot reach anyone until the cause is fixed, so with
// anything held it is the dark card: something can be lost (§4 attend rule). Never red.
import type { CloseReason } from 'chit-ledger'

export type Refusal = Extract<CloseReason, 'unauthorized' | 'protocol' | 'mismatch' | 'revoked'>
export type RefusedCopy = { readonly title: string; readonly body: string; readonly fix: { readonly kind: 'ask' | 'update'; readonly label: string } | null }

export const isRefusal = (reason: CloseReason | undefined): reason is Refusal => reason === 'unauthorized' || reason === 'protocol' || reason === 'mismatch' || reason === 'revoked'

export const refusedTitle = (held: number): string => `${held} can’t reach the others`

export function refusedCopy(reason: Refusal, held: number, group: string): RefusedCopy {
  const title = refusedTitle(held)
  switch (reason) {
    case 'unauthorized':
      return {
        title,
        body: `The server doesn’t know this phone in ${group} any more. What you added is safe on this phone. Ask someone for a new invite link: once you join again, it sends.`,
        fix: { kind: 'ask', label: 'Ask for a new link' },
      }
    case 'protocol':
      return { title, body: 'This version of Tally is too old for the group’s server. Update Tally and what you added will send.', fix: { kind: 'update', label: 'Update Tally' } }
    case 'mismatch':
      return { title, body: 'This phone and the server disagree about what was saved. What you added stays on this phone.', fix: null }
    // Removed by its own member: a removed key never syncs again, so no fix (ADR-0022).
    case 'revoked':
      return { title, body: `This phone was removed from ${group}. What you added after that stays on this phone and won’t reach the group.`, fix: null }
  }
}

// With nothing held, nothing can be lost: a footer line, hollow (state 07 folded to words).
export const REFUSED_LINE = 'This phone can’t sync with the group'

export const askForLinkMessage = (group: string): string => `Hi, Tally can’t sync my phone in ${group} any more. Could you send me a new invite link?`
