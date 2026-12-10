// Payments and the barrier. Every rule here is ADR-0004; validity is the reversal rule
// (DESIGN §4) read from `author`, so every device ignores the same records.
import { compareDots, compareText, concurrent, type Dot, inPast } from '../clock.ts'
import { type FoldRecord, hasExactly, isCount, isName, type MemberId } from '../record.ts'
import { foldBalances } from './balances.ts'
import type { ExpenseView } from './expenses.ts'
import type { View } from './index.ts'

export type PaymentId = string
export type RequestId = string

export type PaymentClaim = { readonly type: 'payment.claim'; readonly paymentId: PaymentId; readonly from: MemberId; readonly to: MemberId; readonly amountMinor: number; readonly note: string }
// Written by the payee; counts at once (ADR-0004, second amendment).
export type PaymentRecord = Omit<PaymentClaim, 'type'> & { readonly type: 'payment.record' }
export type DuplicateDecision = { readonly type: 'payment.duplicate'; readonly claim: PaymentId; readonly record: PaymentId; readonly same: boolean }
export type PaymentConfirm = { readonly type: 'payment.confirm'; readonly paymentId: PaymentId }
export type PaymentRetract = { readonly type: 'payment.retract'; readonly paymentId: PaymentId }
// The payee: it has not arrived yet. Moves nothing (ADR-0004, 2026-12-08 amendment).
export type PaymentNotYet = { readonly type: 'payment.notyet'; readonly paymentId: PaymentId }
export type ReopenRequest = { readonly type: 'reopen.request'; readonly paymentId: PaymentId; readonly requestId: RequestId; readonly note: string }
export type ReopenAnswer = { readonly type: 'reopen.answer'; readonly requestId: RequestId; readonly accept: boolean }
export type ReopenWithdraw = { readonly type: 'reopen.withdraw'; readonly requestId: RequestId }

export type PaymentStatus = 'in-flight' | 'confirmed' | 'void'
export type PaymentKind = 'claim' | 'record'
export type PaymentEventKind = 'claimed' | 'recorded' | 'not-yet' | 'confirmed' | 'retracted' | 'reopen-requested' | 'reopen-accepted' | 'reopen-declined' | 'reopen-withdrawn' | 'same-payment' | 'two-payments'

// One per counted record, each after everything its author had seen. `unseen`: events of
// this payment its author had not seen and whose authors had not seen it.
export type PaymentEvent = { readonly id: string; readonly kind: PaymentEventKind; readonly author: MemberId; readonly unseen: readonly string[] }

// 'declined' while any current answer declines: undoing an agreement needs a clear yes.
// 'withdrawn': the asker took it back before any accept they had seen (2026-12-10).
export type ReopenView = { readonly id: RequestId; readonly by: MemberId; readonly note: string; readonly answer: 'pending' | 'accepted' | 'declined' | 'withdrawn' }

declare const duplicateBrand: unique symbol
// Names the question and the decisions it was shown with. Opaque: nothing may be read out of it.
export type DuplicateChoice = string & { readonly [duplicateBrand]: true }

// A claim and a record that may be one payment. Handles only while contested.
export type DuplicateView = {
  readonly claim: PaymentId
  readonly record: PaymentId
  readonly decision: 'contested' | 'same' | 'two'
  readonly same: DuplicateChoice | null
  readonly two: DuplicateChoice | null
}

// `held`: a claim that may duplicate a record counts for nothing, whatever its status,
// until every such question is decided "two payments".
export type PaymentView = {
  readonly id: PaymentId
  readonly kind: PaymentKind
  readonly from: MemberId
  readonly to: MemberId
  readonly amountMinor: number
  readonly note: string
  readonly status: PaymentStatus
  // In flight, and the payee said it has not arrived yet.
  readonly notArrived: boolean
  readonly held: boolean
  readonly duplicates: readonly DuplicateView[]
  readonly uncounted: 'unknown-member' | undefined
  readonly reopen: readonly ReopenView[]
  readonly history: readonly PaymentEvent[]
}

export type PaymentErrorReason = 'values' | 'unknown-payment' | 'not-yours' | 'confirmed' | 'void' | 'not-confirmed' | 'pending' | 'unknown-request' | 'answered' | 'withdrawn' | 'duplicate' | 'stale-view'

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

type Opening = PaymentClaim | PaymentRecord

const readOpening = <T extends Opening['type']>(r: FoldRecord, type: T): Read<Omit<PaymentClaim, 'type'> & { readonly type: T }> | undefined => {
  const { body } = r
  if (body.type !== type || !hasExactly(body, ['type', 'paymentId', 'from', 'to', 'amountMinor', 'note'])) return undefined
  const { paymentId, from, to, amountMinor, note } = body
  if (!isName(paymentId) || !isName(from) || !isName(to) || from === to || !isCount(amountMinor) || typeof note !== 'string') return undefined
  return { ...r, body: { type, paymentId, from, to, amountMinor, note } }
}

const readDecision = (r: FoldRecord): Read<DuplicateDecision> | undefined => {
  const { body } = r
  if (body.type !== 'payment.duplicate' || !hasExactly(body, ['type', 'claim', 'record', 'same'])) return undefined
  const { claim, record, same } = body
  if (!isName(claim) || !isName(record) || typeof same !== 'boolean') return undefined
  return { ...r, body: { type: 'payment.duplicate', claim, record, same } }
}

const readById = <T extends 'payment.confirm' | 'payment.retract' | 'payment.notyet'>(r: FoldRecord, type: T): Read<{ readonly type: T; readonly paymentId: PaymentId }> | undefined => {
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

const readWithdraw = (r: FoldRecord): Read<ReopenWithdraw> | undefined => {
  const { body } = r
  if (body.type !== 'reopen.withdraw' || !hasExactly(body, ['type', 'requestId']) || !isName(body.requestId)) return undefined
  return { ...r, body: { type: 'reopen.withdraw', requestId: body.requestId } }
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
  readonly opening: Read<Opening>
  readonly confirms: readonly Read<PaymentConfirm>[]
  readonly retracts: readonly Read<PaymentRetract>[]
  readonly notYets: readonly Read<PaymentNotYet>[]
  readonly requests: readonly { readonly request: Read<ReopenRequest>; readonly answers: readonly Read<ReopenAnswer>[]; readonly withdraws: readonly Read<ReopenWithdraw>[] }[]
}

function foldEach(records: readonly FoldRecord[]): Folded[] {
  // A claim is valid only from the payer it names, a record only from the payee. One id space.
  const claims = records.map((r) => readOpening(r, 'payment.claim')).filter(defined).filter((c) => c.author === c.body.from)
  const recorded = records.map((r) => readOpening(r, 'payment.record')).filter(defined).filter((c) => c.author === c.body.to)
  const openings = firstById<Read<Opening>>([...claims, ...recorded], (c) => c.body.paymentId)
  const confirms = groupBy(records.map((r) => readById(r, 'payment.confirm')).filter(defined), (c) => c.body.paymentId)
  const retracts = groupBy(records.map((r) => readById(r, 'payment.retract')).filter(defined), (r) => r.body.paymentId)
  const notYets = groupBy(records.map((r) => readById(r, 'payment.notyet')).filter(defined), (n) => n.body.paymentId)
  const requests = groupBy(records.map(readRequest).filter(defined), (q) => q.body.paymentId)
  const answers = groupBy(records.map(readAnswer).filter(defined), (a) => a.body.requestId)
  const withdraws = groupBy(records.map(readWithdraw).filter(defined), (w) => w.body.requestId)

  const each = [...openings.values()].sort(causalOrder).map((opening) => {
    const { paymentId, from, to } = opening.body
    const isClaim = opening.body.type === 'payment.claim'
    const seenClaim = (r: Envelope): boolean => inPast(opening.dot, r)
    // Confirm: the payee, having seen the claim. A record needs none.
    const confirmed = isClaim ? (confirms.get(paymentId) ?? []).filter((c) => c.author === to && seenClaim(c)) : []
    // Retract: the payer, having seen the claim and no confirm. Concurrent with one, it stands.
    const retracted = isClaim ? (retracts.get(paymentId) ?? []).filter((r) => r.author === from && seenClaim(r) && !confirmed.some((c) => inPast(c.dot, r))) : []
    // Reopen: either party, having seen a confirm, or the record, which stands in for one.
    const agreed: readonly Envelope[] = isClaim ? confirmed : [opening]
    const asked = (requests.get(paymentId) ?? []).filter((q) => (q.author === from || q.author === to) && agreed.some((c) => inPast(c.dot, q)))
    // Not yet: the payee, having seen the claim. A record says the money arrived.
    const waiting = isClaim ? (notYets.get(paymentId) ?? []).filter((n) => n.author === to && seenClaim(n)) : []
    return { opening, confirms: confirmed, retracts: retracted, notYets: waiting, asked }
  })
  // Among valid requests only, so nobody can take a request's id by writing first.
  const firstRequests = new Set(firstById(each.flatMap((f) => f.asked), (q) => q.body.requestId).values())
  return each.map(({ opening, confirms: confirmed, retracts: retracted, notYets: waiting, asked }) => {
    const { from, to } = opening.body
    return {
      opening,
      confirms: confirmed,
      retracts: retracted,
      notYets: waiting,
      requests: asked
        .filter((q) => firstRequests.has(q))
        .sort(causalOrder)
        .map((request) => {
          const { requestId } = request.body
          // Taken back by the asker, having seen the request.
          const takenBack = (withdraws.get(requestId) ?? []).filter((w) => w.author === request.author && inPast(request.dot, w))
          // Answered by the other party, having seen the request and not its withdrawal.
          const answered = (answers.get(requestId) ?? []).filter(
            (a) => a.author !== request.author && (a.author === from || a.author === to) && inPast(request.dot, a) && !takenBack.some((w) => inPast(w.dot, a)),
          )
          // A withdraw stands unless it had seen the request accepted; concurrent with an accept,
          // it wins, so nothing moves (owner, 2026-12-10).
          const stands = takenBack.filter((w) => answerOf(answered.filter((a) => inPast(a.dot, w)), []) !== 'accepted')
          return { request, answers: answered, withdraws: stands }
        }),
    }
  })
}

function answerOf(answers: readonly Read<ReopenAnswer>[], withdrawn: readonly Read<ReopenWithdraw>[]): ReopenView['answer'] {
  if (withdrawn.length > 0) return 'withdrawn'
  const current = currentOf(answers)
  if (current.length === 0) return 'pending'
  return current.every((a) => a.body.accept) ? 'accepted' : 'declined'
}

const statusOf = (f: Folded): PaymentStatus => {
  if (f.retracts.length > 0 || f.requests.some((q) => answerOf(q.answers, q.withdraws) === 'accepted')) return 'void'
  return f.opening.body.type === 'payment.record' || f.confirms.length > 0 ? 'confirmed' : 'in-flight'
}

// ---------- duplicates: a claim and a record that may be one payment ----------

type Question = { readonly claim: Folded; readonly record: Folded; readonly decisions: readonly Read<DuplicateDecision>[] }

// Agreeing current decisions decide; none, or differing, leave it contested.
const decisionOf = (decisions: readonly Read<DuplicateDecision>[]): DuplicateView['decision'] => {
  const current = decisions.filter((d) => !decisions.some((o) => inPast(d.dot, o)))
  if (current.length === 0) return 'contested'
  if (current.every((d) => d.body.same)) return 'same'
  return current.every((d) => !d.body.same) ? 'two' : 'contested'
}

// Same people, same amount, neither had seen the other. One question per pair, so a
// record arriving late never changes which pair a decision named.
function questionsOf(each: readonly Folded[], records: readonly FoldRecord[]): Question[] {
  const same = (f: Folded): string => `${f.opening.body.from}\u0000${f.opening.body.to}\u0000${f.opening.body.amountMinor}`
  const claims = groupBy(
    each.filter((f) => f.opening.body.type === 'payment.claim'),
    same,
  )
  const decisions = groupBy(records.map(readDecision).filter(defined), (d) => `${d.body.claim}\u0000${d.body.record}`)
  return each
    .filter((f) => f.opening.body.type === 'payment.record')
    .flatMap((record) => (claims.get(same(record)) ?? []).filter((claim) => concurrent(claim.opening, record.opening)).map((claim) => ({ claim, record })))
    .map(({ claim, record }) => {
      // Having seen both, and the question open: re-deciding could drop a counted payment.
      const valid: Read<DuplicateDecision>[] = []
      const written = (decisions.get(`${claim.opening.body.paymentId}\u0000${record.opening.body.paymentId}`) ?? []).filter((d) => inPast(claim.opening.dot, d) && inPast(record.opening.dot, d))
      for (const d of written.sort(causalOrder)) if (decisionOf(valid.filter((v) => inPast(v.dot, d))) === 'contested') valid.push(d)
      return { claim, record, decisions: valid }
    })
}

const viewOfQuestion = (q: Question): DuplicateView => {
  const claim = q.claim.opening.body.paymentId
  const record = q.record.opening.body.paymentId
  const decision = decisionOf(q.decisions)
  const shown = q.decisions
    .filter((d) => !q.decisions.some((o) => inPast(d.dot, o)))
    .map((d) => key(d.dot))
    .sort(compareText)
  const choice = (same: boolean): DuplicateChoice | null => (decision === 'contested' ? (JSON.stringify([claim, record, shown, same]) as DuplicateChoice) : null)
  return { claim, record, decision, same: choice(true), two: choice(false) }
}

const historyOf = (f: Folded, decisions: readonly Read<DuplicateDecision>[]): PaymentEvent[] => {
  const events: (Envelope & { readonly kind: PaymentEventKind })[] = [
    { ...f.opening, kind: f.opening.body.type === 'payment.claim' ? 'claimed' : 'recorded' },
    ...decisions.map((d) => ({ ...d, kind: d.body.same ? ('same-payment' as const) : ('two-payments' as const) })),
    ...f.notYets.map((n) => ({ ...n, kind: 'not-yet' as const })),
    ...f.confirms.map((c) => ({ ...c, kind: 'confirmed' as const })),
    ...f.retracts.map((r) => ({ ...r, kind: 'retracted' as const })),
    ...f.requests.flatMap(({ request, answers, withdraws }) => [
      { ...request, kind: 'reopen-requested' as const },
      ...answers.map((a) => ({ ...a, kind: a.body.accept ? ('reopen-accepted' as const) : ('reopen-declined' as const) })),
      ...withdraws.map((w) => ({ ...w, kind: 'reopen-withdrawn' as const })),
    ]),
  ]
  return events
    .sort(causalOrder)
    .map((e) => ({ id: key(e.dot), kind: e.kind, author: e.author, unseen: events.filter((o) => o !== e && concurrent(o, e)).map((o) => key(o.dot)).sort(compareText) }))
}

// `members`: who exists; a payment naming anyone else counts for nothing until they do.
export function foldPayments(records: readonly FoldRecord[], members?: ReadonlySet<MemberId>): PaymentView[] {
  const each = foldEach(records)
  const questions = questionsOf(each, records)
  return each.map((f) => {
    const { paymentId, from, to, amountMinor, note } = f.opening.body
    const mine = questions.filter((q) => q.claim === f || q.record === f)
    const duplicates = mine.map(viewOfQuestion).sort((a, b) => compareText(a.claim, b.claim) || compareText(a.record, b.record))
    const kind = f.opening.body.type === 'payment.claim' ? 'claim' : 'record'
    const status = statusOf(f)
    return {
      id: paymentId,
      kind,
      from,
      to,
      amountMinor,
      note,
      status,
      notArrived: status === 'in-flight' && f.notYets.length > 0,
      held: kind === 'claim' && duplicates.some((d) => d.decision !== 'two'),
      duplicates,
      uncounted: members === undefined || (members.has(from) && members.has(to)) ? undefined : 'unknown-member',
      reopen: f.requests.map(({ request, answers, withdraws }) => ({ id: request.body.requestId, by: request.author, note: request.body.note, answer: answerOf(answers, withdraws) })),
      history: historyOf(
        f,
        mine.flatMap((q) => q.decisions),
      ),
    }
  })
}

// The barrier: of the events asked about (expense versions, phone binds), those in the claim's
// or record's causal past. Everything else is after it. It moves no number. Asked for one
// payment at a time: listed on every payment in the view, it would grow with payments times versions.
export function barrierOf(records: readonly FoldRecord[], events: readonly string[], paymentId: PaymentId): string[] | undefined {
  const opening = foldEach(records).find((f) => f.opening.body.paymentId === paymentId)?.opening
  if (opening === undefined) return undefined
  return events.filter((id) => inPast(keyDot(id), opening))
}

// After a payment: the expense versions whose authors had seen it settled, by its confirm, or
// by the record itself. A version neither inside nor after was written without seeing it
// settle: a late arrival, which lands after the barrier all the same (ADR-0004, 2026-12-08).
export function afterOf(records: readonly FoldRecord[], expenses: readonly ExpenseView[], paymentId: PaymentId): string[] | undefined {
  const f = foldEach(records).find((x) => x.opening.body.paymentId === paymentId)
  if (f === undefined) return undefined
  const settling: readonly Envelope[] = f.opening.body.type === 'payment.record' ? [f.opening] : f.confirms
  const byKey = new Map(records.map((r) => [key(r.dot), r]))
  return expenses
    .flatMap((e) => e.history.map((event) => event.id))
    .filter((id) => {
      const version = byKey.get(id)
      return version !== undefined && settling.some((s) => inPast(s.dot, version))
    })
}

// What a payment left between its two people, as it stood when it was made: each expense at
// its latest version inside the barrier, and the payments in its causal past and itself, all
// counted as they count now. Zero means it cleared the balance between them. A screen reads
// it to say "settled" or what is still between them (ADR-0004, 2026-12-08). Undefined for an
// unknown payment.
export function remainderOf(records: readonly FoldRecord[], view: Pick<View, 'expenses' | 'members' | 'group' | 'payments'>, paymentId: PaymentId): number | undefined {
  const f = foldEach(records).find((x) => x.opening.body.paymentId === paymentId)
  if (f === undefined) return undefined
  const opening = f.opening
  const expenses = view.expenses.flatMap((e): ExpenseView[] => {
    const version = e.history.filter((event) => inPast(keyDot(event.id), opening)).at(-1)
    if (version === undefined || version.money === null || version.words === null) return []
    return [{ ...e, status: 'live', money: version.money, words: version.words }]
  })
  const before = view.payments.filter((p) => {
    const first = p.history[0]
    return p.id === paymentId || (first !== undefined && inPast(keyDot(first.id), opening))
  })
  const { from, to } = opening.body
  const between = foldBalances(expenses, view.members, view.group, before).pairwise.find((d) => (d.from === from && d.to === to) || (d.from === to && d.to === from))
  return between?.amountMinor ?? 0
}

// ---------- drafts: what a person may write, refused here as the fold would ignore it ----------

export function draftClaim(paymentId: PaymentId, from: MemberId, to: MemberId, amountMinor: number, note: string): PaymentClaim {
  if (!isName(paymentId) || !isName(from) || !isName(to) || from === to || !isCount(amountMinor)) throw new PaymentError('values')
  return { type: 'payment.claim', paymentId, from, to, amountMinor, note }
}

export function draftRecord(paymentId: PaymentId, from: MemberId, to: MemberId, amountMinor: number, note: string): PaymentRecord {
  if (!isName(paymentId) || !isName(from) || !isName(to) || from === to || !isCount(amountMinor)) throw new PaymentError('values')
  return { type: 'payment.record', paymentId, from, to, amountMinor, note }
}

const found = (records: readonly FoldRecord[], paymentId: PaymentId): PaymentView => {
  const p = foldPayments(records).find((x) => x.id === paymentId)
  if (p === undefined) throw new PaymentError('unknown-payment')
  return p
}

const inFlight = (p: PaymentView): void => {
  if (p.held) throw new PaymentError('duplicate')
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

export function draftNotYet(records: readonly FoldRecord[], member: MemberId, paymentId: PaymentId): PaymentNotYet {
  const p = found(records, paymentId)
  if (member !== p.to) throw new PaymentError('not-yours')
  inFlight(p)
  if (p.notArrived) throw new PaymentError('answered')
  return { type: 'payment.notyet', paymentId }
}

export function draftRequestReopen(records: readonly FoldRecord[], member: MemberId, paymentId: PaymentId, requestId: RequestId, note: string): ReopenRequest {
  const p = found(records, paymentId)
  if (member !== p.from && member !== p.to) throw new PaymentError('not-yours')
  if (p.held) throw new PaymentError('duplicate')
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
  if (q.answer === 'withdrawn') throw new PaymentError('withdrawn')
  if (q.answer === (accept ? 'accepted' : 'declined')) throw new PaymentError('answered')
  return { type: 'reopen.answer', requestId, accept }
}

// Only the asker, only while it waits for an answer: it moves nothing (2026-12-10).
export function draftWithdrawReopen(records: readonly FoldRecord[], member: MemberId, requestId: RequestId): ReopenWithdraw {
  const q = foldPayments(records)
    .flatMap((p) => p.reopen)
    .find((x) => x.id === requestId)
  if (q === undefined) throw new PaymentError('unknown-request')
  if (member !== q.by) throw new PaymentError('not-yours')
  if (q.answer !== 'pending') throw new PaymentError('answered')
  return { type: 'reopen.withdraw', requestId }
}

const readChoice = (choice: string): { claim: PaymentId; record: PaymentId; same: boolean } | undefined => {
  let parsed: unknown
  try {
    parsed = JSON.parse(choice)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed) || parsed.length !== 4) return undefined
  const [claim, record, , same]: readonly unknown[] = parsed
  return typeof claim === 'string' && typeof record === 'string' && typeof same === 'boolean' ? { claim, record, same } : undefined
}

// Anyone may decide. Stale unless the question is still contested at the decisions shown.
export function draftDecideDuplicate(records: readonly FoldRecord[], choice: DuplicateChoice): DuplicateDecision {
  const read = readChoice(choice)
  const q = read && foldPayments(records).find((p) => p.id === read.claim)?.duplicates.find((d) => d.record === read.record)
  if (read === undefined || q === undefined || (choice !== q.same && choice !== q.two)) throw new PaymentError('stale-view')
  return { type: 'payment.duplicate', claim: read.claim, record: read.record, same: read.same }
}
