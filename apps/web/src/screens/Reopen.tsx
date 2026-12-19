// Reopening a settlement (09-reopen-*). Asking is a form, not a confirmation (DESIGN §4): it
// moves nothing, so it and "Take the request back" are written at once. Reopening it moves
// what two people agreed, so it waits out the short undo (§10.36); leaving it closed moves
// nothing and is written at once (ADR-0004).
import type { Replica, RequestId } from 'chit-ledger'
import { type FormEvent, useId, useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { CardButton } from '../ui/Actions.tsx'
import { Fresh } from '../ui/Fresh.tsx'
import { useShiftArea } from '../ui/in-place.ts'
import { Input, SheetFieldBox } from '../ui/Field.tsx'
import { ChevronRight, RotateCcw } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { SheetFrame } from '../ui/Sheet.tsx'
import { useShortUndo } from '../ui/short-undo.ts'
import { Sentence } from '../ui/Words.tsx'
import type { SettlementLine } from './history-model.ts'
import { Pending } from './People.tsx'
import { type ReopenCard, settlementSheet } from './reopen-model.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const BUTTON = `focus-ring flex h-button w-full items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`

// Refused when the payment changed under the tap; nothing was written and the screen updates.
const quietly = (write: Promise<unknown>) => void write.catch(() => undefined)

const plain = (parts: readonly (string | { readonly figure: string })[]): string => parts.map((part) => (typeof part === 'string' ? part : part.figure)).join('')

// "Reopen it" / "Leave it closed": each names what it does (09-reopen-5).
function Answer({ replica, request }: { replica: Replica; request: RequestId }) {
  const reopening = useShortUndo((id: RequestId) => ownWrite(replica, () => replica.answerReopen(id, true)))
  const pending = reopening.pending === request
  useShiftArea(pending)
  return (
    <Fresh k={pending}>
      {pending ? (
        <Pending words="Reopening it" onUndo={reopening.undo} />
      ) : (
        <div className="flex gap-10">
          <CardButton words="Reopen it" outlined onClick={() => reopening.start(request)} />
          <CardButton words="Leave it closed" outlined onClick={() => quietly(replica.answerReopen(request, false))} />
        </div>
      )}
    </Fresh>
  )
}

// On the balance: a quiet card, never the dark card (assertion 07: nothing is contested).
export function ReopenCards({ cards, replica }: { cards: readonly ReopenCard[]; replica: Replica }) {
  return cards.map((card) => (
    <section key={`${card.kind}:${card.request}`} data-shift={`reopen-${card.kind}:${card.request}`} data-shift-appear aria-label={plain(card.title)} className="flex flex-col gap-14 rounded-row border border-line bg-surface p-16">
      <div className="flex items-start gap-10">
        <Initials face={card.face} size="dense" />
        <p className="flex min-w-0 flex-col">
          <span className="type-card-title text-ink">
            <Sentence parts={card.title} />
          </span>
          <span className="type-secondary text-ink-secondary">
            <Sentence parts={card.body} />
          </span>
        </p>
      </div>
      {card.kind === 'asked-me' && <Answer replica={replica} request={card.request} />}
    </section>
  ))
}

// Tapping a settlement line in History (09-reopen-2), then asking (09-reopen-3).
export function SettlementSheet({ ledger, line, onClose, returnTo }: { ledger: Ledger; line: SettlementLine; onClose: () => void; returnTo: { current: HTMLElement | null } }) {
  const view = useView(ledger)
  const { replica } = ledger
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const formId = useId()
  const noteId = useId()
  const sheet = settlementSheet(view, replica.member, line.payment, { title: line.title, line: line.settled })
  // Reopened, here or on the other phone: there is no settlement left to show.
  if (sheet === null) return null
  const { ask } = sheet
  if (asking && ask !== null) {
    const send = (event: FormEvent) => {
      event.preventDefault()
      quietly(replica.requestReopen(line.payment, note.trim()))
      onClose()
    }
    return (
      <SheetFrame title={ask.title} onClose={onClose} returnTo={returnTo} back={() => setAsking(false)}>
        <form id={formId} onSubmit={send} className="flex flex-col gap-14">
          <p className="type-body text-ink">
            <Sentence parts={ask.body} />
          </p>
          <div className="flex flex-col gap-10">
            <SheetFieldBox>
              <Input id={noteId} label="Note" value={note} onChange={setNote} fill="field" autoFocus />
            </SheetFieldBox>
            <p className="type-secondary text-ink-secondary">{ask.hint}</p>
          </div>
          <button type="submit" className={BUTTON}>
            {ask.button}
          </button>
        </form>
      </SheetFrame>
    )
  }
  return (
    <SheetFrame title={<Sentence parts={sheet.title} />} onClose={onClose} returnTo={returnTo} closeLabel="Done">
      <p className="type-body text-ink">
        <Sentence parts={sheet.body} />
      </p>
      {ask !== null && (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile bg-field px-14 py-12 text-left text-ink ${RELEASE} hover:bg-chip-hover active:bg-selected`}
        >
          <RotateCcw size={18} />
          <span className="min-w-0 flex-1 type-row-name-move">{ask.row}</span>
          <span className="text-ink-secondary">
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {sheet.withdraw !== null && (
        <button
          type="button"
          onClick={() => {
            if (sheet.withdraw !== null) quietly(replica.withdrawReopen(sheet.withdraw.request))
            onClose()
          }}
          className={BUTTON}
        >
          {sheet.withdraw.words}
        </button>
      )}
      {sheet.answer !== null && <Answer replica={replica} request={sheet.answer.request} />}
    </SheetFrame>
  )
}
