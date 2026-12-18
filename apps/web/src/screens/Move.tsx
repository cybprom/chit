// Moving to another phone (14-install-ios-7, -8, -10; ADR-0019 amendment 2026-12-12): one
// link holding an invite for your own member in every group, and what pasting it shows.
// Nothing here is a money move, so no terracotta.
import { compareText } from 'chit-ledger'
import { initial } from '../format.ts'
import { type Ledger, joinMove } from '../ledger/device.ts'
import { type MoveGroup, type MoveLink, moveUrl } from '../move-link.ts'
import { faceOf, type PersonColour } from '../people.ts'
import { navigate } from '../route.ts'
import { canShare, copyText, shareText } from '../share.ts'
import { Command } from '../ui/Command.tsx'
import { LinkIcon } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { Page } from '../ui/Page.tsx'
import { trails } from '../ui/TopBar.tsx'
import { settledGroup } from './groups-model.ts'
import { moveBody, moveCommand, moveNote, moveTitle } from './move-model.ts'
import { CopyWords, useCopied } from '../ui/CopyWords.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// Characters kept after the ellipsis: enough to tell two links apart.
const TAIL = 12

// A move link on one line, cut in the middle (DESIGN §6, the exception for links): start…end.
// Copy and Share send it whole.
function LinkLine({ url }: { url: string }) {
  return (
    <span data-move-link={url} className="flex min-w-0 flex-1 type-body text-ink">
      <span className="min-w-0 truncate">{url.slice(0, -TAIL)}</span>
      <span className="shrink-0">{url.slice(-TAIL)}</span>
    </span>
  )
}

export type Move = { readonly url: string; readonly groups: readonly MoveGroup[] }

// Writes a fresh invite for your own member in every group this phone holds, then the link.
export async function createMove(groups: readonly Ledger[], as: string): Promise<Move> {
  const made: MoveGroup[] = []
  for (const { replica } of groups) {
    const token = await replica.createInvite(replica.member)
    const view = replica.getSnapshot()
    made.push({ group: replica.group, token, name: view.group?.name ?? '', settled: settledGroup(view, replica.member) })
  }
  made.sort((a, b) => compareText(a.name, b.name) || compareText(a.group, b.group))
  const first = groups[0]?.replica
  const colour = first === undefined ? 1 : faceOf(first.getSnapshot(), first.member, as).colour
  return { url: moveUrl(location.origin, { as, colour, at: Date.now(), groups: made }), groups: made }
}

// The move sheet's content (14-install-ios-8): Copy and the phone's own share sheet only.
export function MoveStep({ move, as }: { move: Move; as: string }) {
  const [copied, setCopied] = useCopied(move.url)
  const copy = async () => setCopied(await copyText(move.url))
  return (
    <>
      <div className="flex flex-col gap-10 rounded-field bg-field p-16">
        <div className="flex items-center gap-10">
          <span className="text-ink-secondary">
            <LinkIcon size={16} />
          </span>
          <LinkLine url={move.url} />
          <button type="button" onClick={copy} className={`focus-ring min-h-tap shrink-0 rounded-pill bg-surface px-12 type-section-label text-ink ${RELEASE} hover:bg-field active:bg-selected`}>
            <CopyWords copied={copied} rest="Copy" done="Copied" link={move.url} />
          </button>
        </div>
        <p className="type-secondary text-ink-secondary">{moveNote(move.groups, as)}</p>
      </div>
      {canShare() && (
        <button
          type="button"
          onClick={() => void shareText(move.url)}
          // The long link must not squeeze it below the button height (assertion 20).
          className={`focus-ring flex h-button w-full shrink-0 items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`}
        >
          Share
        </button>
      )}
    </>
  )
}

// What a pasted move link shows (14-install-ios-10). Joining lands on the group list at once;
// each group joins, or waits, by itself.
export function MovePreview({ move, url }: { move: MoveLink; url: string }) {
  const face = { key: 'you', initial: initial(move.as), colour: move.colour as PersonColour }
  const join = () => {
    void joinMove(move)
    navigate('/', { replace: true })
  }
  return (
    <Page
      trail={trails.join}
      bare
      bottom={
        <div className="flex flex-col gap-12">
          <Command command={{ words: moveCommand(move), ready: true }} onClick={join} />
          <p className="type-secondary text-ink-secondary">No account and no email. Works offline too.</p>
        </div>
      }
    >
      {/* As on first run: the frame's 15/600 wordmark has no role; the section label is nearest. */}
      <p className="type-section-label text-ink-secondary">Chit</p>
      <div className="flex items-center gap-10 rounded-tile bg-surface px-14 py-12">
        <span className="text-ink-secondary">
          <LinkIcon size={16} />
        </span>
        <LinkLine url={url} />
        <span className="shrink-0 type-secondary text-ink-secondary">Pasted</span>
      </div>
      <p className="type-body text-ink-secondary">Your move link</p>
      <h1 className="type-title wrap-break-word text-ink">{moveTitle(move)}</h1>
      <p className="type-body text-ink-secondary">{moveBody(move)}</p>
      <div className="flex items-center gap-12 rounded-row bg-surface p-16">
        <Initials face={face} size="row" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate type-card-title text-ink">{move.as}</span>
          <span className="type-secondary text-ink-secondary">How you’ll appear to others</span>
        </div>
      </div>
    </Page>
  )
}
