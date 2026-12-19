// A payment in flight as a card (09-settle-2, -3, 09-never-arrived-*). The payee's question
// carries the wash and "Yes, it arrived" the fill only when handed the screen's signal
// (DESIGN §4, §10.1). Confirming waits out the short undo (§10.36); "Not yet" and "Put it
// back" are written at once: neither moves a balance (ADR-0004, 2026-12-08).
import type { PaymentId, Replica } from 'chit-ledger'
import { useState } from 'react'
import { keepWaiting, rememberPutBack, waited } from '../ledger/device.ts'
import { ownWrite } from '../own-change.ts'
import { CardButton, MoveButton } from '../ui/Actions.tsx'
import { Fresh } from '../ui/Fresh.tsx'
import { useShiftArea } from '../ui/in-place.ts'
import { Undo2 } from '../ui/icons.tsx'
import { Initials } from '../ui/Initials.tsx'
import { useShortUndo } from '../ui/short-undo.ts'
import { signalWash } from '../ui/signal.ts'
import { Sentence, textOf } from '../ui/Words.tsx'
import type { ClaimCard } from './claim-model.ts'
import { Pending } from './People.tsx'

// Refused when the payment changed under the tap; nothing was written and the card updates.
const quietly = (write: Promise<unknown>) => void write.catch(() => undefined)

export function ClaimCards({ cards, replica, onPutBack }: { cards: readonly ClaimCard[]; replica: Replica; onPutBack: (payment: PaymentId) => void }) {
  const confirming = useShortUndo((payment: PaymentId) => ownWrite(replica, () => replica.confirmPayment(payment)))
  // "Keep waiting" writes no record: its card drops the question, remembered on this phone
  // (owner, 2026-12-08).
  const [waitedOn, setWaited] = useState<readonly PaymentId[]>(() => waited(replica.group))
  // An answer and the undo that replaces it fade in; a card that changes height moves what is
  // under it (DESIGN §3 Motion 16).
  useShiftArea(`${confirming.pending ?? ''} ${waitedOn.join(' ')}`)
  return cards.map((card) => {
    const pending = confirming.pending === card.payment
    const actions =
      card.kind === 'asked' ? (
        pending ? (
          <Pending words="Confirmed" onUndo={confirming.undo} />
        ) : (
          <div className="flex gap-10">
            {card.signal ? (
              <MoveButton move={{ words: 'Yes, it arrived', signal: card.signal }} onMove={() => confirming.start(card.payment)} />
            ) : (
              <CardButton words="Yes, it arrived" outlined onClick={() => confirming.start(card.payment)} />
            )}
            <CardButton words="Not yet" onClick={() => quietly(replica.notYetPayment(card.payment))} />
          </div>
        )
      ) : card.kind === 'waiting' ? (
        pending ? (
          <Pending words="Confirmed" onUndo={confirming.undo} />
        ) : (
          <CardButton words="It’s arrived now" outlined onClick={() => confirming.start(card.payment)} />
        )
      ) : card.kind === 'not-arrived' && !waitedOn.includes(card.payment) ? (
        <div className="flex gap-10">
          <CardButton
            words="Put it back"
            outlined
            onClick={() => {
              rememberPutBack(replica.group, card.payment)
              onPutBack(card.payment)
              quietly(replica.retractPayment(card.payment))
            }}
          />
          <CardButton
            words="Keep waiting"
            onClick={() => {
              keepWaiting(replica.group, card.payment)
              setWaited(waited(replica.group))
            }}
          />
        </div>
      ) : null
    return (
      <section
        key={`${card.kind}:${card.payment}`}
        data-claim={card.payment}
        data-shift={`claim-${card.kind}:${card.payment}`}
        data-shift-appear
        aria-label={textOf(card.title)}
        className={`flex flex-col gap-14 rounded-row p-16 ${card.signal ? signalWash(card.signal) : 'border border-line bg-surface'}`}
      >
        <div className="flex items-start gap-10">
          {card.kind === 'put-back' ? (
            <span className="flex size-initials-dense shrink-0 items-center justify-center text-ink-secondary">
              <Undo2 size={18} />
            </span>
          ) : (
            <Initials face={card.face} size="dense" />
          )}
          <p className="flex min-w-0 flex-col">
            <span className="type-card-title text-ink">
              <Sentence parts={card.title} />
            </span>
            <span className={`type-secondary ${card.signal ? 'text-ink' : 'text-ink-secondary'}`}>{card.body}</span>
          </p>
        </div>
        {actions !== null && <Fresh k={pending}>{actions}</Fresh>}
      </section>
    )
  })
}
