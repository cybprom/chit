// Payments and the barrier. Every rule here is ADR-0004; validity is the reversal rule
// (DESIGN §4) read from `author`, so every device ignores the same records.
import { compareDots, compareText, concurrent, type Dot, inPast } from '../clock.ts'
import { type FoldRecord, hasExactly, isCount, isName, type MemberId } from '../record.ts'
import type { ExpenseView } from './expenses.ts'

export type PaymentId = string
export type RequestId = string

export type PaymentClaim = { readonly type: 'payment.claim'; readonly paymentId: PaymentId; readonly from: MemberId; readonly to: MemberId; readonly amountMinor: number; readonly note: string }
export type PaymentConfirm = { readonly type: 'payment.confirm'; readonly paymentId: PaymentId }
export type PaymentRetract = { readonly type: 'payment.retract'; readonly paymentId: PaymentId }
export type ReopenRequest = { readonly type: 'reopen.request'; readonly paymentId: PaymentId; readonly requestId: RequestId; readonly note: string }
export type ReopenAnswer = { readonly type: 'reopen.answer'; readonly requestId: RequestId; readonly accept: boolean }

export type PaymentStatus = 'in-flight' | 'confirmed' | 'void'
export type PaymentEventKind = 'claimed' | 'confirmed' | 'retracted' | 'reopen-requested' | 'reopen-accepted' | 'reopen-declined'

// One per counted record, each after everything its author had seen. `unseen`: events of
// this payment its author had not seen and whose authors had not seen it.
export type PaymentEvent = { readonly id: string; readonly kind: PaymentEventKind; readonly author: MemberId; readonly unseen: readonly string[] }

// 'declined' while any current answer declines: undoing an agreement needs a clear yes.
export type ReopenView = { readonly id: RequestId; readonly by: MemberId; readonly note: string; readonly answer: 'pending' | 'accepted' | 'declined' }

export type PaymentView = {
  readonly id: PaymentId
  readonly from: MemberId
  readonly to: MemberId
  readonly amountMinor: number
  readonly note: string
  readonly status: PaymentStatus
  readonly uncounted: 'unknown-member' | undefined
  readonly reopen: readonly ReopenView[]
  readonly history: readonly PaymentEvent[]
}

export type PaymentErrorReason = 'values' | 'unknown-payment' | 'not-yours' | 'confirmed' | 'void' | 'not-confirmed' | 'pending' | 'unknown-request' | 'answered'

export class PaymentError extends Error {
  readonly reason: PaymentErrorReason

  constructor(reason: PaymentErrorReason) {
    super(`payment: ${reason}`)
    this.name = 'PaymentError'
    this.reason = reason
  }
}

// ---------- reading bodies ----------

type Envelope = { readonly dot: Dot; readonly deps: FoldRecord['deps']; readonly author: MemberId }
type Read<B> = Envelope & { readonly body: B }

const key = (dot: Dot): string => `${dot.replica}:${dot.seq}`

const keyDot = (id: string): Dot => {
  const at = id.lastIndexOf(':')
  return { replica: id.slice(0, at), seq: Number(id.slice(at + 1)) }
}

const readClaim = (r: FoldRecord): Read<PaymentClaim> | undefined => {
  const { body } = r
  if (body.type !== 'payment.claim' || !hasExactly(body, ['type', 'paymentId', 'from', 'to', 'amountMinor', 'note'])) return undefined
  const { paymentId, from, to, amountMinor, note } = body
  if (!isName(paymentId) || !isName(from) || !isName(to) || from === to || !isCount(amountMinor) || typeof note !== 'string') return undefined
  return { ...r, body: { type: 'payment.claim', paymentId, from, to, amountMinor, note } }
}

const readById = <T extends 'payment.confirm' | 'payment.retract'>(r: FoldRecord, type: T): Read<{ readonly type: T; readonly paymentId: PaymentId }> | undefined => {
  const { body } = r
  if (body.type !== type || !hasExactly(body, ['type', 'paymentId']) || !isName(body.paymentId)) return undefined
  return { ...r, body: { type, paymentId: body.paymentId } }
}

const readRequest = (r: FoldRecord): Read<ReopenRequest> | undefined => {
  const { body } = r
  if (body.type !== 'reopen.request' || !hasExactly(body, ['type', 'paymentId', 'requestId', 'note'])) return undefined
  const { paymentId, requestId, note } = body
  if (!isName(paymentId) || !isName(requestId) || typeof note !== 'string') return undefined
  return { ...r, body: { type: 'reopen.request', paymentId, requestId, note } }
}

const readAnswer = (r: FoldRecord): Read<ReopenAnswer> | undefined => {
  const { body } = r
  if (body.type !== 'reopen.answer' || !hasExactly(body, ['type', 'requestId', 'accept'])) return undefined
  const { requestId, accept } = body
  if (!isName(requestId) || typeof accept !== 'boolean') return undefined
  return { ...r, body: { type: 'reopen.answer', requestId, accept } }
}

const defined = <T>(x: T | undefined): x is T => x !== undefined

// Records in the causal past of a record are fewer than its own: the sum of a vector is a
// linear extension of causality, the same on every device, and needs no lamport.
const pastSize = (r: Envelope): number => Object.values(r.deps).reduce((sum, n) => sum + n, 0)
const causalOrder = (a: Envelope, b: Envelope): number => pastSize(a) - pastSize(b) || compareDots(a.dot, b.dot)

// The first of each id, in causal order: a later record reusing an id is ignored.
const firstById = <R extends Envelope>(records: readonly R[], id: (r: R) => string): Map<string, R> => {
  const out = new Map<string, R>()
  for (const r of [...records].sort(causalOrder)) if (!out.has(id(r))) out.set(id(r), r)
  return out
}

// Looked up by id only, never iterated; each list keeps the records' own order.
const groupBy = <R>(items: readonly R[], id: (r: R) => string): Map<string, R[]> => {
  const out = new Map<string, R[]>()
  for (const item of items) {
    const held = out.get(id(item))
    if (held === undefined) out.set(id(item), [item])
    else held.push(item)
  }
  return out
}

// The answers to a request that no other answer to it had seen.
const currentOf = (answers: readonly Read<ReopenAnswer>[]): Read<ReopenAnswer>[] => answers.filter((a) => !answers.some((b) => inPast(a.dot, b)))

type Folded = {
  readonly claim: Read<PaymentClaim>
  readonly confirms: readonly Read<PaymentConfirm>[]
  readonly retracts: readonly Read<PaymentRetract>[]
  readonly requests: readonly { readonly request: Read<ReopenRequest>; readonly answers: readonly Read<ReopenAnswer>[] }[]
}

function foldEach(records: readonly FoldRecord[]): Folded[] {
  // A claim is valid only from the payer it names.
  const claims = firstById(records.map(readClaim).filter(defined).filter((c) => c.author === c.body.from), (c) => c.body.paymentId)
  const confirms = groupBy(records.map((r) => readById(r, 'payment.confirm')).filter(defined), (c) => c.body.paymentId)
  const retracts = groupBy(records.map((r) => readById(r, 'payment.retract')).filter(defined), (r) => r.body.paymentId)
  const requests = groupBy(records.map(readRequest).filter(defined), (q) => q.body.paymentId)
  const answers = groupBy(records.map(readAnswer).filter(defined), (a) => a.body.requestId)

  const each = [...claims.values()].sort(causalOrder).map((claim) => {
    const { paymentId, from, to } = claim.body
    const seenClaim = (r: Envelope): boolean => inPast(claim.dot, r)
    // Confirm: the payee, having seen the claim.
    const confirmed = (confirms.get(paymentId) ?? []).filter((c) => c.author === to && seenClaim(c))
    // Retract: the payer, having seen the claim and no confirm. Concurrent with one, it stands.
    const retracted = (retracts.get(paymentId) ?? []).filter((r) => r.author === from && seenClaim(r) && !confirmed.some((c) => inPast(c.dot, r)))
    // Reopen: either party, having seen a confirm.
    const asked = (requests.get(paymentId) ?? []).filter((q) => (q.author === from || q.author === to) && confirmed.some((c) => inPast(c.dot, q)))
    return { claim, confirms: confirmed, retracts: retracted, asked }
  })
  // Among valid requests only, so nobody can take a request's id by writing first.
  const firstRequests = new Set(firstById(each.flatMap((f) => f.asked), (q) => q.body.requestId).values())
  return each.map(({ claim, confirms: confirmed, retracts: retracted, asked }) => {
    const { from, to } = claim.body
    return {
      claim,
      confirms: confirmed,
      retracts: retracted,
      // Answered by the other party, having seen the request.
      requests: asked
        .filter((q) => firstRequests.has(q))
        .sort(causalOrder)
        .map((request) => ({
          request,
          answers: (answers.get(request.body.requestId) ?? []).filter((a) => a.author !== request.author && (a.author === from || a.author === to) && inPast(request.dot, a)),
        })),
    }
  })
}

const answerOf = (answers: readonly Read<ReopenAnswer>[]): ReopenView['answer'] => {
  const current = currentOf(answers)
  if (current.length === 0) return 'pending'
  return current.every((a) => a.body.accept) ? 'accepted' : 'declined'
}

const statusOf = (f: Folded): PaymentStatus => {
  if (f.retracts.length > 0 || f.requests.some((q) => answerOf(q.answers) === 'accepted')) return 'void'
  return f.confirms.length > 0 ? 'confirmed' : 'in-flight'
}

const historyOf = (f: Folded): PaymentEvent[] => {
  const events: (Envelope & { readonly kind: PaymentEventKind })[] = [
    { ...f.claim, kind: 'claimed' },
    ...f.confirms.map((c) => ({ ...c, kind: 'confirmed' as const })),
    ...f.retracts.map((r) => ({ ...r, kind: 'retracted' as const })),
    ...f.requests.flatMap(({ request, answers }) => [
      { ...request, kind: 'reopen-requested' as const },
      ...answers.map((a) => ({ ...a, kind: a.body.accept ? ('reopen-accepted' as const) : ('reopen-declined' as const) })),
    ]),
  ]
  return events
    .sort(causalOrder)
    .map((e) => ({ id: key(e.dot), kind: e.kind, author: e.author, unseen: events.filter((o) => o !== e && concurrent(o, e)).map((o) => key(o.dot)).sort(compareText) }))
}

// `members`: who exists; a payment naming anyone else counts for nothing until they do.
export function foldPayments(records: readonly FoldRecord[], members?: ReadonlySet<MemberId>): PaymentView[] {
  return foldEach(records).map((f) => {
    const { paymentId, from, to, amountMinor, note } = f.claim.body
    return {
      id: paymentId,
      from,
      to,
      amountMinor,
      note,
      status: statusOf(f),
      uncounted: members === undefined || (members.has(from) && members.has(to)) ? undefined : 'unknown-member',
      reopen: f.requests.map(({ request, answers }) => ({ id: request.body.requestId, by: request.author, note: request.body.note, answer: answerOf(answers) })),
      history: historyOf(f),
    }
  })
}

// The barrier: the expense versions (event ids) in the claim's causal past. Everything else
// is after it. It moves no number. Asked for one payment at a time: listed on every payment
// in the view, it would grow with payments times versions.
export function barrierOf(records: readonly FoldRecord[], expenses: readonly ExpenseView[], paymentId: PaymentId): string[] | undefined {
  const claim = foldEach(records).find((f) => f.claim.body.paymentId === paymentId)?.claim
  if (claim === undefined) return undefined
  return expenses.flatMap((e) => e.history.map((event) => event.id)).filter((id) => inPast(keyDot(id), claim))
}

// ---------- drafts: what a person may write, refused here as the fold would ignore it ----------

export function draftClaim(paymentId: PaymentId, from: MemberId, to: MemberId, amountMinor: number, note: string): PaymentClaim {
  if (!isName(paymentId) || !isName(from) || !isName(to) || from === to || !isCount(amountMinor)) throw new PaymentError('values')
  return { type: 'payment.claim', paymentId, from, to, amountMinor, note }
}

const found = (records: readonly FoldRecord[], paymentId: PaymentId): PaymentView => {
  const p = foldPayments(records).find((x) => x.id === paymentId)
  if (p === undefined) throw new PaymentError('unknown-payment')
  return p
}

const inFlight = (p: PaymentView): void => {
  if (p.status !== 'in-flight') throw new PaymentError(p.status)
}

export function draftConfirm(records: readonly FoldRecord[], member: MemberId, paymentId: PaymentId): PaymentConfirm {
  const p = found(records, paymentId)
  if (member !== p.to) throw new PaymentError('not-yours')
  inFlight(p)
  return { type: 'payment.confirm', paymentId }
}

export function draftRetract(records: readonly FoldRecord[], member: MemberId, paymentId: PaymentId): PaymentRetract {
  const p = found(records, paymentId)
  if (member !== p.from) throw new PaymentError('not-yours')
  inFlight(p)
  return { type: 'payment.retract', paymentId }
}

export function draftRequestReopen(records: readonly FoldRecord[], member: MemberId, paymentId: PaymentId, requestId: RequestId, note: string): ReopenRequest {
  const p = found(records, paymentId)
  if (member !== p.from && member !== p.to) throw new PaymentError('not-yours')
  if (p.status === 'void') throw new PaymentError('void')
  if (p.status !== 'confirmed') throw new PaymentError('not-confirmed')
  if (p.reopen.some((q) => q.answer === 'pending')) throw new PaymentError('pending')
  if (!isName(requestId)) throw new PaymentError('values')
  return { type: 'reopen.request', paymentId, requestId, note }
}

export function draftAnswerReopen(records: readonly FoldRecord[], member: MemberId, requestId: RequestId, accept: boolean): ReopenAnswer {
  const p = foldPayments(records).find((x) => x.reopen.some((q) => q.id === requestId))
  const q = p?.reopen.find((x) => x.id === requestId)
  if (p === undefined || q === undefined) throw new PaymentError('unknown-request')
  if ((member !== p.from && member !== p.to) || member === q.by) throw new PaymentError('not-yours')
  if (p.status === 'void') throw new PaymentError('void')
  if (q.answer === (accept ? 'accepted' : 'declined')) throw new PaymentError('answered')
  return { type: 'reopen.answer', requestId, accept }
}
