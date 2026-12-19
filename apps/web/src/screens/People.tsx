// People (04-invite-2, -6) and the person sheet (04-invite-3, -4, 04-edit-name-*): who is in
// the group, whose phone has joined, inviting, renaming before they join (DESIGN §10.6),
// adding someone with a short undo (§10.36) and Remind (§10.37); removing my other phones and
// cancelling a link, each with the short undo (ADR-0022). Nothing here is a money move, so no
// terracotta (assertion 05).
import type { GroupId, MemberId } from 'chit-ledger'
import { type FormEvent, lazy, type ReactNode, Suspense, useId, useRef, useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useDevice, useLedger, useThisDevice, useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { groupPath } from '../route.ts'
import { shareText } from '../share.ts'
import { Command } from '../ui/Command.tsx'
import { FieldBox, Input, SheetFieldBox } from '../ui/Field.tsx'
import { ChevronRight, Pencil, Smartphone, UserPlus } from '../ui/icons.tsx'
import { Fresh } from '../ui/Fresh.tsx'
import { Initials } from '../ui/Initials.tsx'
import { ListSheet, listItem } from '../ui/ListSection.tsx'
import { Page } from '../ui/Page.tsx'
import { SheetFrame, useSheetHeight } from '../ui/Sheet.tsx'
import { useShortUndo } from '../ui/short-undo.ts'
import { UndoButton } from '../ui/UndoButton.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { isoDate } from '../when.ts'
import { amount, currencyOf, firstName } from '../format.ts'
import { minorOf, typed } from './add-expense-model.ts'
import { createInvite, type Invite, InviteStep } from './InviteStep.tsx'
import { InstallRow } from './Install.tsx'
import { ImportRow } from './ImportRow.tsx'
import { MOVE_GUIDE, MoveGuide } from './InstallGuide.tsx'
import { createMove, type Move, MoveStep } from './Move.tsx'
import { MOVE_ROW, MOVE_ROW_HINT } from './move-model.ts'
import { type DayOf, type PersonRow, peopleScreen, personSheet, remindMessage } from './people-model.ts'
import { CopyWords, useCopiedKey } from '../ui/CopyWords.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
// Preview builds only: folds away in production, chunk and all (check-preview).
const DiagnosticsRow = import.meta.env.VITE_PREVIEW === '1' ? lazy(() => import('../preview/DiagnosticsRow.tsx')) : null
const CHIP = `focus-ring min-h-tap shrink-0 rounded-pill bg-field px-12 type-section-label text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`
const CONFIRM = `focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`
const SECONDARY = `focus-ring flex h-button w-full items-center justify-center rounded-pill bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`

type Step = { readonly kind: 'guide' } | { readonly kind: 'move'; readonly move: Move } | { readonly kind: 'person'; readonly member: MemberId } | { readonly kind: 'received'; readonly member: MemberId } | { readonly kind: 'invite'; readonly invite: Invite; readonly back: MemberId | null } | { readonly kind: 'name'; readonly member: MemberId; readonly back: boolean }

export const dayOfIn =
  (ledger: Ledger): DayOf =>
  (event) => {
    const wall = ledger.replica.written(event)
    return wall === undefined ? undefined : isoDate(new Date(wall))
  }

// A shared message, or, with no share sheet, copied: the control says so in place, never a toast.
function useShare(): { done: string | null; share: (key: string, text: string) => Promise<void> } {
  // Back to its words after a while, as Copy (DESIGN §3 Motion 15).
  const [done, setDone] = useCopiedKey()
  return {
    done,
    share: async (key, text) => setDone((await shareText(text)) === 'copied' ? key : null),
  }
}

type Opener = (event: { currentTarget: HTMLElement }) => void

function Row({ row, last, onOpen, onChip, copied }: { row: PersonRow; last: boolean; onOpen: Opener; onChip: Opener; copied: boolean }) {
  return (
    <li className={listItem(last)}>
      <div className="flex items-center gap-4 pr-8">
        <button type="button" onClick={onOpen} className={`focus-ring flex min-w-0 flex-1 items-center gap-12 rounded-tile px-12 py-8 text-left ${RELEASE} hover:bg-field active:bg-selected`}>
          <Initials face={row.face} size="row" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate type-row-name text-ink">{row.name}</span>
            <span className="truncate type-secondary text-ink-secondary">{row.line}</span>
          </span>
        </button>
        {row.chip !== null && (
          <button type="button" aria-label={row.chip.name} onClick={onChip} className={CHIP}>
            <CopyWords copied={copied} rest={row.chip.label} done="Copied" />
          </button>
        )}
      </div>
    </li>
  )
}

function NameStep({ ledger, member, note, onDone }: { ledger: Ledger; member: MemberId; note: string; onDone: () => void }) {
  const current = ledger.replica.getSnapshot().members.find((m) => m.id === member)?.name ?? ''
  const [name, setName] = useState(current)
  const id = useId()
  const labelId = useId()
  const formId = useId()
  const saving = useRef(false)
  const ready = name.trim() !== ''
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready || saving.current) return
    saving.current = true
    try {
      await ledger.replica.renameMember(member, name.trim())
      onDone()
    } catch {
      saving.current = false
    }
  }
  return (
    <form id={formId} onSubmit={save} className="flex flex-col gap-14">
      <span id={labelId} className="type-section-label text-ink-secondary">
        Name
      </span>
      <SheetFieldBox>
        <Input id={id} labelledBy={labelId} value={name} onChange={setName} fill="field" autoFocus />
      </SheetFieldBox>
      <p className="type-secondary text-ink-secondary">{note}</p>
      <Command command={ready ? { words: 'Save name', ready: true } : { words: 'Type a name to save', ready: false }} submit={formId} />
    </form>
  )
}

type Undo<T> = ReturnType<typeof useShortUndo<T>>
type Received = { readonly member: MemberId; readonly amountMinor: number }

// "Theo paid me": the amount they owe me, changeable. It counts against me, so I may write it
// alone (ADR-0004, second amendment); it waits out the short undo (DESIGN §10.36). Not a
// money move in colour: money owed to me is never terracotta (assertion 05).
function ReceivedStep({ ledger, member, owed, onDone }: { ledger: Ledger; member: MemberId; owed: number; onDone: (received: Received) => void }) {
  const view = ledger.replica.getSnapshot()
  const { glyph, digits } = currencyOf(view.group?.currency ?? '')
  const first = firstName(view.members.find((m) => m.id === member)?.name ?? '')
  const [text, setText] = useState(amount(owed, digits))
  const id = useId()
  const labelId = useId()
  const glyphId = useId()
  const formId = useId()
  const amountMinor = minorOf(typed(text.replace(/,/g, ''), digits), digits)
  const ready = amountMinor > 0
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (ready) onDone({ member, amountMinor })
  }
  return (
    <form id={formId} onSubmit={save} className="flex flex-col gap-14">
      <span id={labelId} className="type-section-label text-ink-secondary">
        Amount
      </span>
      <SheetFieldBox>
        <span id={glyphId} aria-hidden="true" className="type-row-figure text-ink-secondary">{glyph}</span>
        <Input id={id} labelledBy={`${labelId} ${glyphId}`} value={text} onChange={(t) => setText(typed(t.replace(/,/g, ''), digits))} fill="field" figures autoFocus />
      </SheetFieldBox>
      <p className="type-secondary text-ink-secondary">{`It counts at once. To take it back later, ${first} has to agree.`}</p>
      <Command command={ready ? { words: `${first} paid me`, amount: amount(amountMinor, digits), ready: true } : { words: 'Type an amount', ready: false }} submit={formId} />
    </form>
  )
}

// In the control's place for 8 seconds; written when the window ends (DESIGN §10.36).
export function Pending({ words, onUndo }: { words: string; onUndo: () => void }) {
  return (
    <div role="status" className="flex h-button items-center gap-10 rounded-field border border-line bg-surface px-18">
      <span className="min-w-0 flex-1 truncate type-row-name text-ink">{words} ·</span>
      <UndoButton onUndo={onUndo} />
    </div>
  )
}

export const thisPhoneIn =
  (device: string | undefined) =>
  (event: string): boolean =>
    device !== undefined && event.startsWith(`${device}:`)

function PersonStep({
  ledger,
  member,
  onInvite,
  onName,
  share,
  removing,
  cancelling,
  recording,
  onReceived,
  onMove,
  onGuide,
}: {
  ledger: Ledger
  member: MemberId
  onMove: () => void
  onGuide: () => void
  onInvite: () => void
  onName: () => void
  share: ReturnType<typeof useShare>
  removing: Undo<string>
  cancelling: Undo<MemberId>
  recording: Undo<Received>
  onReceived: () => void
}) {
  const view = useView(ledger)
  const me = ledger.replica.member
  const device = useThisDevice()
  const [today] = useState(() => isoDate(new Date()))
  const sheet = personSheet(view, me, member, today, dayOfIn(ledger), thisPhoneIn(device))
  // An undo, or a write it waited for, that changes what the sheet holds moves its height (DESIGN §3 Motion 14).
  useSheetHeight(
    sheet === null
      ? null
      : [removing.pending, cancelling.pending === member, recording.pending?.member === member, sheet.body, sheet.phones.length, sheet.invite, sheet.cancel, sheet.received?.words, sheet.remind].join('|'),
  )
  if (sheet === null) return null
  const reminder = remindMessage(view, me, member)
  return (
    <>
      <p className="-mt-8 type-secondary text-ink-secondary">{sheet.line}</p>
      {sheet.body !== null && <p className="type-body text-ink">{sheet.body}</p>}
      {sheet.phones.length > 0 && (
        <div className="flex flex-col gap-4">
          <span className="type-section-label text-ink-secondary">Phones</span>
          <ul>
            {sheet.phones.map((phone) => (
              <li key={phone.device}>
                <Fresh k={removing.pending === phone.device} className={removing.pending === phone.device ? '' : 'flex min-h-tap items-center gap-12'}>
                  {removing.pending === phone.device ? (
                    <Pending words="Removing that phone" onUndo={removing.undo} />
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate type-body text-ink">{phone.line}</span>
                      {phone.remove !== null && (
                        <button type="button" aria-label={phone.remove} onClick={() => removing.start(phone.device)} className={CHIP}>
                          Remove
                        </button>
                      )}
                    </>
                  )}
                </Fresh>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sheet.invite !== null && (
        <button type="button" onClick={onInvite} className={CONFIRM}>
          {sheet.invite}
        </button>
      )}
      <Fresh k={cancelling.pending === member} className="empty:hidden">
        {cancelling.pending === member ? (
          <Pending words="Cancelling the link" onUndo={cancelling.undo} />
        ) : (
          sheet.cancel !== null && (
            <button type="button" onClick={() => cancelling.start(member)} className={SECONDARY}>
              {sheet.cancel}
            </button>
          )
        )}
      </Fresh>
      <Fresh k={recording.pending?.member === member} className="empty:hidden">
        {recording.pending?.member === member ? (
          <Pending words={`Recording ${amount(recording.pending.amountMinor, currencyOf(view.group?.currency ?? '').digits)} from ${firstName(sheet.title)}`} onUndo={recording.undo} />
        ) : (
          sheet.received !== null && (
            <button type="button" onClick={onReceived} className={CONFIRM}>
              {sheet.received.words}
            </button>
          )
        )}
      </Fresh>
      {sheet.remind !== null && reminder !== null && (
        <button type="button" onClick={() => void share.share(member, reminder)} className={SECONDARY}>
          <CopyWords copied={share.done === member} rest={sheet.remind} done="Reminder copied" />
        </button>
      )}
      {sheet.edit !== null && (
        <button type="button" onClick={onName} className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-4 text-left text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}>
          <Pencil size={16} />
          <span className="min-w-0 flex-1 type-body text-ink">{sheet.edit}</span>
          <ChevronRight size={16} />
        </button>
      )}
      {member === me && (
        <button type="button" onClick={onMove} className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-4 py-10 text-left text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}>
          <Smartphone size={16} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-body text-ink">{MOVE_ROW}</span>
            <span className="type-secondary text-ink-secondary">{MOVE_ROW_HINT}</span>
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      {member === me && <ImportRow ledger={ledger} />}
      {member === me && <InstallRow onGuide={onGuide} />}
      {import.meta.env.VITE_PREVIEW === '1' && DiagnosticsRow !== null && member === me && (
        <Suspense fallback={null}>
          <DiagnosticsRow />
        </Suspense>
      )}
    </>
  )
}

function SheetTitle({ children, face }: { children: ReactNode; face?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-12">
      {face}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

function PeopleOf({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const { replica } = ledger
  const me = replica.member
  const [today] = useState(() => isoDate(new Date()))
  const screen = peopleScreen(view, me, today, dayOfIn(ledger))
  const [step, setStep] = useState<Step | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const [draft, setDraft] = useState('')
  const ids = { title: useId(), add: useId() }
  const share = useShare()
  const adding = useShortUndo((name: string) => replica.addMember(name))
  const removing = useShortUndo((device: string) => replica.removePhone(device))
  const cancelling = useShortUndo((member: MemberId) => replica.revokeInvites(member))
  const recording = useShortUndo(({ member, amountMinor }: Received) => ownWrite(replica, () => replica.recordPayment({ from: member, amountMinor })))

  // Safari does not focus a tapped button, so the sheet is told where to return focus.
  const from = (event: { currentTarget: HTMLElement }) => {
    opener.current = event.currentTarget
  }
  const invite = async (member: MemberId, back: MemberId | null) => setStep({ kind: 'invite', invite: await createInvite(ledger, member), back })
  const device = useDevice()
  const as = device?.name ?? view.members.find((m) => m.id === me)?.name ?? ''
  const move = async () => setStep({ kind: 'move', move: await createMove(device?.groups ?? [ledger], as) })
  const chip = (row: PersonRow) => {
    if (row.chip?.kind === 'remind') {
      const text = remindMessage(view, me, row.member)
      if (text !== null) void share.share(row.member, text)
      return
    }
    void invite(row.member, null)
  }
  const add = (event: FormEvent) => {
    event.preventDefault()
    const name = draft.trim()
    if (name === '') return
    adding.start(name)
    setDraft('')
  }

  const sheet = (() => {
    if (step === null) return null
    const close = () => setStep(null)
    if (step.kind === 'invite') {
      const name = view.members.find((m) => m.id === step.invite.member)?.name ?? ''
      const { back } = step
      return (
        <SheetFrame title={`Invite ${name.split(/\s+/)[0] ?? name}`} onClose={close} returnTo={opener} back={back === null ? undefined : () => setStep({ kind: 'person', member: back })} closeLabel="Done">
          <InviteStep ledger={ledger} invite={step.invite} />
        </SheetFrame>
      )
    }
    if (step.kind === 'guide') {
      return (
        <SheetFrame title={MOVE_GUIDE} onClose={close} returnTo={opener} back={() => setStep({ kind: 'person', member: me })}>
          <MoveGuide onDone={close} />
        </SheetFrame>
      )
    }
    if (step.kind === 'move') {
      return (
        <SheetFrame title={MOVE_ROW} onClose={close} returnTo={opener} back={() => setStep({ kind: 'person', member: me })} closeLabel="Done">
          <MoveStep move={step.move} as={as} />
        </SheetFrame>
      )
    }
    const card = personSheet(view, me, step.member, today, dayOfIn(ledger))
    if (card === null) return null
    if (step.kind === 'received') {
      const back = () => setStep({ kind: 'person', member: step.member })
      if (card.received === null) return null
      return (
        <SheetFrame title={card.received.title} onClose={close} returnTo={opener} back={back}>
          <ReceivedStep
            ledger={ledger}
            member={step.member}
            owed={card.received.owed}
            onDone={(received) => {
              recording.start(received)
              back()
            }}
          />
        </SheetFrame>
      )
    }
    if (step.kind === 'name') {
      const back = step.back ? () => setStep({ kind: 'person', member: step.member }) : undefined
      return (
        <SheetFrame title={card.nameTitle} onClose={close} returnTo={opener} back={back}>
          <NameStep ledger={ledger} member={step.member} note={card.nameNote} onDone={() => (back === undefined ? close() : back())} />
        </SheetFrame>
      )
    }
    return (
      // "Done", not "Cancel", beside "Cancel this link" (as the invite sheet).
      <SheetFrame title={<SheetTitle face={<Initials face={card.face} size="row" />}>{card.title}</SheetTitle>} onClose={close} returnTo={opener} closeLabel="Done">
        <PersonStep
          ledger={ledger}
          member={step.member}
          share={share}
          removing={removing}
          cancelling={cancelling}
          recording={recording}
          onReceived={() => setStep({ kind: 'received', member: step.member })}
          onInvite={() => void invite(step.member, step.member)}
          onName={() => setStep({ kind: 'name', member: step.member, back: true })}
          onMove={() => void move()}
          onGuide={() => setStep({ kind: 'guide' })}
        />
      </SheetFrame>
    )
  })()

  return (
    <Page trail={trails.people(replica.group, screen.group)} detail bottom={null}>
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <h1 id={ids.title} className="type-title text-ink">
        People
      </h1>
      <p className="type-body text-ink-secondary">Everyone here can add expenses. People without a phone yet can be invited any time.</p>
      <ListSheet>
        <ul>
          {screen.rows.map((row, i) => (
            <Row
              key={row.member}
              row={row}
              last={i === screen.rows.length - 1}
              copied={row.chip?.kind === 'remind' && share.done === row.member}
              onOpen={(event) => {
                from(event)
                setStep({ kind: 'person', member: row.member })
              }}
              onChip={(event) => {
                from(event)
                chip(row)
              }}
            />
          ))}
        </ul>
      </ListSheet>
      <Fresh k={adding.pending === null}>
      {adding.pending === null ? (
        <form onSubmit={add}>
          <FieldBox>
            <span className="text-ink-secondary">
              <UserPlus size={16} />
            </span>
            {/* Named by the People heading: the placeholder is never its only label (assertion 24). */}
            <Input id={ids.add} labelledBy={ids.title} placeholder="Add someone by name" value={draft} onChange={setDraft} />
            {draft.trim() !== '' && (
              <button type="submit" className={`focus-ring min-h-tap shrink-0 rounded-pill bg-field px-16 type-button text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}>
                Add
              </button>
            )}
          </FieldBox>
        </form>
      ) : (
        <Pending words={`Adding ${adding.pending}`} onUndo={adding.undo} />
      )}
      </Fresh>
      {sheet}
    </Page>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function People({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <PeopleOf ledger={ledger} /> : null
}
