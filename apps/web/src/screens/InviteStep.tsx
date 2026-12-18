// The invite sheet's content (04-invite-4): the link, Copy, what the link is for, and the OS
// share sheet where there is one (DESIGN §10.5), not the frame's app grid. The invite is
// written before this shows, offline or not (ADR-0007).
import type { MemberId } from 'chit-ledger'
import { hintOf, inviteUrl } from '../invite-link.ts'
import type { Ledger } from '../ledger/device.ts'
import { canShare, copyText, shareText } from '../share.ts'
import { LinkIcon } from '../ui/icons.tsx'
import { inviteMessage, inviteNote } from './people-model.ts'
import { CopyWords, useCopied } from '../ui/CopyWords.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export type Invite = { readonly member: MemberId; readonly url: string; readonly expenses: number }

// Writes the invite and builds its link, with the hint as this phone knows it now.
export async function createInvite(ledger: Ledger, member: MemberId): Promise<Invite> {
  const { replica } = ledger
  const token = await replica.createInvite(member)
  const hint = hintOf(replica.getSnapshot(), replica.member, member, Date.now())
  return { member, url: inviteUrl(location.origin, { group: replica.group, token, hint }), expenses: hint.expenses }
}

export function InviteStep({ ledger, invite }: { ledger: Ledger; invite: Invite }) {
  const view = ledger.replica.getSnapshot()
  const [copied, setCopied] = useCopied(invite.url)
  const copy = async () => setCopied(await copyText(invite.url))
  return (
    <>
      {/* --field with a --surface chip on it: the frame's Copy, with secondary states (§3 States). */}
      <div className="flex flex-col gap-10 rounded-field bg-field p-16">
        <div className="flex items-start gap-10">
          <span className="mt-4 text-ink-secondary">
            <LinkIcon size={16} />
          </span>
          {/* A machine string: zero tracking, breaking anywhere, never cut (owner, 2026-11-26; DESIGN §6). */}
          <span data-invite-link className="min-w-0 flex-1 break-all type-body text-ink">
            {invite.url}
          </span>
          <button type="button" onClick={copy} className={`focus-ring min-h-tap shrink-0 rounded-pill bg-surface px-12 type-section-label text-ink ${RELEASE} hover:bg-field active:bg-selected`}>
            <CopyWords copied={copied} rest="Copy" done="Copied" link={invite.url} />
          </button>
        </div>
        <p className="type-secondary text-ink-secondary">{inviteNote(view, invite.member)}</p>
      </div>
      {canShare() && (
        <button
          type="button"
          onClick={() => void shareText(inviteMessage(view, invite.member, invite.expenses, invite.url))}
          className={`focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`}
        >
          Share link
        </button>
      )}
    </>
  )
}
