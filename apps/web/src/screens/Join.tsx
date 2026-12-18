// Joining (04-join-1 … -6): the one place that needs signal (assertion 19). Before first
// contact everything shown comes from the link's hint, said as of the invite (DESIGN
// §10.15). With no signal it waits, with no spinner, retry or error, and finishes by
// itself (ADR-0021). Only an expired link stops it (ADR-0007).
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { type InviteLink, readInvite } from '../invite-link.ts'
import { type DeviceSnapshot, joinGroup, type PendingJoin } from '../ledger/device.ts'
import { useDevice } from '../ledger/hooks.ts'
import type { PersonColour } from '../people.ts'
import { initial } from '../format.ts'
import { groupPath, navigate } from '../route.ts'
import { shareText } from '../share.ts'
import { Command } from '../ui/Command.tsx'
import { FieldBox, Input } from '../ui/Field.tsx'
import { WAITING_TO_JOIN } from '../ui/footer-state.ts'
import { CalendarX, ChevronLeft, Pencil } from '../ui/icons.tsx'
import { Initials, InitialsStack } from '../ui/Initials.tsx'
import { Link } from '../ui/Link.tsx'
import { Page } from '../ui/Page.tsx'
import { trails } from '../ui/TopBar.tsx'
import { SyncFooter } from '../ui/SyncFooter.tsx'
import { CopyWords, useCopied } from '../ui/CopyWords.tsx'
import {
  askLabel,
  askMessage,
  cancelledBody,
  cancelledMessage,
  cancelledTitle,
  expiredBody,
  expiredTitle,
  invitedBy,
  joiningTitle,
  NOT_A_LINK,
  previewBody,
  refusedSentence,
  renameNote,
  stackOf,
  waitingWords,
} from './join-model.ts'

const noSubscribe = () => () => undefined
const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// The frames' 15/600 text links: the button role in --ink (02-groups-empty, 04-join-6).
const TEXT_LINK = 'focus-ring flex min-h-tap items-center justify-center gap-6 type-button text-ink'

function Wordmark() {
  // As on first run: the frame's 15/600 wordmark has no role; the section label is nearest.
  return <p className="type-section-label text-ink-secondary">Chit</p>
}

function Stack({ link, words }: { link: InviteLink; words?: string }) {
  const { faces, more } = stackOf(link.hint)
  return (
    <div className="flex items-center gap-10">
      <InitialsStack faces={faces} more={more} size="header" />
      {words !== undefined && <p className="min-w-0 type-body text-ink-secondary">{words}</p>}
    </div>
  )
}

// One sentence where the result would have been (DESIGN §10.11).
function Sentence({ text }: { text: string }) {
  return (
    <Page trail={trails.join} bare bottom={<Command command={{ words: 'Done', ready: true }} onClick={() => navigate('/', { replace: true })} />}>
      <Wordmark />
      <p className="type-body text-ink">{text}</p>
    </Page>
  )
}

function Preview({ link, name, onRename, onJoin }: { link: InviteLink; name: string; onRename: () => void; onJoin: () => void }) {
  const face = { key: 'you', initial: initial(name), colour: link.hint.colour as PersonColour }
  return (
    <Page
      trail={trails.join}
      bare
      bottom={
        <div className="flex flex-col gap-12">
          <Command command={{ words: `Join as ${name}`, ready: true }} onClick={onJoin} />
          <p className="type-secondary text-ink-secondary">No account and no email. Works offline too.</p>
        </div>
      }
    >
      <Wordmark />
      <Stack link={link} words={invitedBy(link.hint)} />
      <h1 className="type-title wrap-break-word text-ink">{joiningTitle(link.hint, name)}</h1>
      <p className="type-body text-ink-secondary">{previewBody(link.hint, name)}</p>
      {/* A quiet card (DESIGN §3 Surface); the frame's 40px circle is the row size here. */}
      <div className="flex items-center gap-12 rounded-row bg-surface p-16">
        <Initials face={face} size="row" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate type-card-title text-ink">{name}</span>
          <span className="type-secondary text-ink-secondary">How you’ll appear to others</span>
        </div>
      </div>
      <button type="button" onClick={onRename} className={`${TEXT_LINK} self-start`}>
        <Pencil size={16} />
        Use a different name
      </button>
    </Page>
  )
}

function Naming({ link, name, onBack, onUse }: { link: InviteLink; name: string; onBack: () => void; onUse: (name: string) => void }) {
  const [draft, setDraft] = useState(name)
  const ids = { title: useId(), field: useId(), form: useId() }
  const ready = draft.trim() !== ''
  const use = (event: FormEvent) => {
    event.preventDefault()
    if (ready) onUse(draft.trim())
  }
  return (
    <Page trail={trails.join} form bottom={<Command command={ready ? { words: 'Use this name', ready: true } : { words: 'Type a name to continue', ready: false }} submit={ids.form} />}>
      <nav>
        <button type="button" onClick={onBack} className="focus-ring inline-flex min-h-tap items-center gap-6 type-body text-ink-secondary">
          <ChevronLeft size={20} />
          Back
        </button>
      </nav>
      <form id={ids.form} onSubmit={use} className="flex flex-col gap-16">
        <h1 id={ids.title} className="type-title text-ink">
          How should people see you?
        </h1>
        <FieldBox>
          <Input id={ids.field} labelledBy={ids.title} value={draft} onChange={setDraft} autoComplete="name" autoFocus />
        </FieldBox>
        <p className="type-body text-ink-secondary">{renameNote(link.hint)}</p>
      </form>
    </Page>
  )
}

// 04-join-5: the footer's join line is the only network words, as assertion 19 allows.
function Waiting({ pending }: { pending: PendingJoin }) {
  const [now] = useState(() => Date.now())
  return (
    <Page
      trail={trails.join}
      bare
      bottom={
        <>
          <Command command={{ words: 'Done', ready: true }} onClick={() => navigate('/', { replace: true })} />
          <SyncFooter line={WAITING_TO_JOIN} />
        </>
      }
    >
      <div className="flex flex-1 flex-col justify-center gap-14">
        <Stack link={pending.link} />
        <h1 className="type-title wrap-break-word text-ink">{joiningTitle(pending.link.hint, pending.name)}</h1>
        {waitingWords(pending.link.hint, pending.reason, now, pending.move === true).map((line) => (
          <p key={line} className="type-body text-ink-secondary">
            {line}
          </p>
        ))}
      </div>
    </Page>
  )
}

// 04-join-6.
// Expired (04-join-6), or cancelled, which reuses it without the calendar: no icon was
// drawn for it (DESIGN §10.4).
function Ended({ link, why }: { link: InviteLink; why: 'expired' | 'cancelled' }) {
  const [copied, setCopied] = useCopied(why)
  const expired = why === 'expired'
  const ask = async () => setCopied((await shareText(expired ? askMessage(link.hint) : cancelledMessage(link.hint))) === 'copied')
  return (
    <Page
      trail={trails.join}
      bare
      bottom={
        <div className="flex flex-col gap-12">
          <button type="button" onClick={ask} className={`focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`}>
            <CopyWords copied={copied} rest={askLabel(link.hint)} done="Message copied" />
          </button>
          <Link href="/new" className={TEXT_LINK}>
            Start my own group instead
          </Link>
        </div>
      }
    >
      <div className="flex flex-1 flex-col justify-center gap-14">
        {expired && (
          <span aria-hidden="true" className="flex size-button items-center justify-center rounded-pill bg-surface text-ink-secondary">
            <CalendarX size={24} />
          </span>
        )}
        <h1 className="type-title text-ink">{expired ? expiredTitle : cancelledTitle}</h1>
        <p className="type-body text-ink-secondary">{expired ? expiredBody(link.hint) : cancelledBody(link.hint)}</p>
      </div>
    </Page>
  )
}

function JoinOf({ device, link }: { device: DeviceSnapshot; link: InviteLink }) {
  const [stage, setStage] = useState<'preview' | 'naming'>('preview')
  // The joiner's own name, else the inviter's label (ADR-0007).
  const [name, setName] = useState(device.name ?? link.hint.as)
  const [own, setOwn] = useState(device.name !== undefined)
  const trying = useRef(false)
  const ledger = device.groups.find((g) => g.replica.group === link.group)
  // A phone the server no longer knows joins again with a new link; any other phone already
  // in the group just opens it, once its first try at the server says which (state 07).
  const status = useSyncExternalStore(ledger?.sync.subscribe ?? noSubscribe, () => ledger?.sync.getSnapshot().status)
  const refusedHere = status?.state === 'stopped' && status.reason === 'unauthorized'
  const deciding = ledger !== undefined && status?.state === 'connecting'
  const member = ledger !== undefined && !refusedHere && !deciding
  const pending = device.joins.find((j) => j.link.token === link.token)
  const refused = device.refused[link.token]

  // Already in the group, by this link or another: open it (ADR-0021).
  useEffect(() => {
    if (member) navigate(groupPath(link.group), { replace: true })
  }, [member, link.group])

  const join = async () => {
    if (trying.current) return
    trying.current = true
    try {
      const wasRefused = refusedHere
      if ((await joinGroup(link, name, own)) === 'joined' && wasRefused) navigate(groupPath(link.group), { replace: true })
    } finally {
      trying.current = false
    }
  }

  if (member || deciding) return null
  if (refused === 'expired' || refused === 'cancelled') return <Ended link={link} why={refused} />
  if (refused !== undefined) return <Sentence text={refusedSentence(link.hint, refused)} />
  if (pending !== undefined) return <Waiting pending={pending} />
  if (stage === 'naming')
    return (
      <Naming
        link={link}
        name={name}
        onBack={() => setStage('preview')}
        onUse={(next) => {
          setName(next)
          setOwn(true)
          setStage('preview')
        }}
      />
    )
  return <Preview link={link} name={name} onRename={() => setStage('naming')} onJoin={() => void join()} />
}

export default function Join(): ReactNode {
  const device = useDevice()
  const [link] = useState(() => readInvite(location.hash))
  if (device === undefined) return null
  if (link === undefined) return <Sentence text={NOT_A_LINK} />
  return <JoinOf device={device} link={link} />
}
