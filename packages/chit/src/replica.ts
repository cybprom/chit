// The public API. A write is durable before anyone is told about it (ARCHITECTURE §6, I15).
import type { GroupId, Runtime, Signer, StorageAdapter, TransportAdapter } from './adapters.ts'
import { answerInvite, deviceIdOf, fromBase64Url, groupIdOf, isToken, parseChallenge, parseJoined, TOKEN_BYTES, tokenHashOf, toBase64Url } from './auth.ts'
import { type ReplicaId, seqOf, type VersionVector } from './clock.ts'
import {
  draftAdd,
  draftEdit,
  draftRemove,
  draftResolve,
  draftRestore,
  type ExpenseId,
  type Money,
  type ResolveChoice,
  type Values,
} from './fold/expenses.ts'
import { fold, type View } from './fold/index.ts'
import {
  afterOf,
  barrierOf,
  remainderOf,
  draftAnswerReopen,
  draftWithdrawReopen,
  draftClaim,
  draftConfirm,
  draftDecideDuplicate,
  draftRecord,
  draftRequestReopen,
  draftNotYet,
  draftRetract,
  type DuplicateChoice,
  PaymentError,
  type PaymentId,
  type RequestId,
} from './fold/payments.ts'
import type { Metrics } from './metrics.ts'
import { exponentOf } from './currency.ts'
import { minorRate, type Part, type Payer, payersOf, type Rate, type Ratio, type Share, type Split, splitByBasisPoints, splitEqually, splitExactly } from './money.ts'
import { type Body, type FoldRecord, forFold, isName, isRecord, type MemberId, type Record, sameContent } from './record.ts'
import { RecordSet } from './set.ts'
import { FINAL, type Received, type Source } from './sync.ts'

export type SplitInput =
  | { readonly kind: 'equal'; readonly members: readonly MemberId[] }
  | { readonly kind: 'exact'; readonly shares: readonly Share[] }
  | { readonly kind: 'percent'; readonly parts: readonly Part[] }

// What a person entered. Shares are worked out here, once. `currency` defaults to the
// group's; any other needs `rate`: one unit of it is worth numerator / denominator units
// of the group's currency. It is frozen in minor units (ADR-0006).
export type ExpenseInput = {
  readonly amountMinor: number
  readonly currency?: string
  readonly rate?: Ratio
  // At least one; together exactly the amount.
  readonly payers: readonly Payer[]
  readonly split: SplitInput
  readonly description: string
  readonly date: string
  readonly note?: string
}

// "I've sent it": this device's member paid `to`. Counts once `to` confirms (ADR-0004).
export type PaymentInput = { readonly to: MemberId; readonly amountMinor: number; readonly note?: string }

// "They paid me": `from` paid this device's member. Counts at once (ADR-0004).
export type ReceivedInput = { readonly from: MemberId; readonly amountMinor: number; readonly note?: string }

export type ReplicaOptions = {
  readonly storage: StorageAdapter
  readonly runtime: Runtime
  // This device. Its key's device id is the replica id every record is written under.
  readonly signer: Signer
  readonly metrics?: Metrics
}

export type JoinOptions = ReplicaOptions & { readonly transport: TransportAdapter; readonly url: string }

// Waiting: try again later. 'not-known' means the server has not learned the invite
// yet (ADR-0007); 'offline', no answer or a close the driver would retry. `since`: when
// this device first tried the token. When to give up is the UI's call. Refused: final.
export type JoinWaiting = { readonly status: 'waiting'; readonly reason: 'offline' | 'not-known'; readonly since: number }
export type JoinRefused = { readonly status: 'refused'; readonly reason: 'expired' | 'cancelled' | 'unauthorized' | 'revoked' | 'malformed' }
export type JoinResult = { readonly status: 'joined'; readonly replica: Replica } | JoinWaiting | JoinRefused

// A saved copy brought back: how many records it added, or why it added none (ADR-0014).
export type Imported = { readonly status: 'added'; readonly count: number } | { readonly status: 'refused'; readonly reason: 'missing' | 'mismatch' | 'malformed' }
type JoinReason = JoinWaiting['reason'] | JoinRefused['reason']
type Redeemed = { readonly member: MemberId } | { readonly reason: JoinReason }

// The same wait as the sync driver's stall (ADR-0013); provisional until measured.
export const JOIN_TIMEOUT_MS = 15_000

// 'malformed': a record this device built would be refused by its peers (I18).
// 'invite': a token that is not one.
// 'currency': not in the ISO 4217 table. 'rate': another currency without one, or the group's with one.
// 'has-phone': renaming someone else who has a phone; only they may (DESIGN §10.6).
// 'not-yours', 'this-phone': removing a phone of someone else, or the calling one (ADR-0022).
export type ReplicaErrorReason = 'no-identity' | 'name' | 'unknown-member' | 'no-group' | 'storage' | 'malformed' | 'invite' | 'currency' | 'rate' | 'has-phone' | 'not-yours' | 'this-phone'

export class ReplicaError extends Error {
  readonly reason: ReplicaErrorReason

  constructor(reason: ReplicaErrorReason) {
    super(`replica: ${reason}`)
    this.name = 'ReplicaError'
    this.reason = reason
  }
}

// Which member this device writes as, in a group.
export const identityKey = (group: GroupId): string => `member:${group}`

// The salt of a group this device created; its id commits to this device's key (ADR-0018).
export const genesisKey = (group: GroupId): string => `genesis:${group}`

// So "held offline" is right straight after a reload (ADR-0009).
export const ackedKey = (group: GroupId): string => `acked:${group}`

// When this device first tried an invite token, by its own clock; display only.
export const joinKey = (token: string): string => `join:${tokenHashOf(token)}`

// What a joined device still has to write once it holds its member: its device.bind with
// the invite, and the name it chose (ADR-0021). Empty once written.
export const joiningKey = (group: GroupId): string => `joining:${group}`

type Joining = { readonly invite: string; readonly name?: string }

const readJoining = (text: string | undefined): Joining | undefined => {
  if (text === undefined || text === '') return undefined
  try {
    const x: unknown = JSON.parse(text)
    if (typeof x !== 'object' || x === null) return undefined
    const { invite, name } = x as { invite?: unknown; name?: unknown }
    if (typeof invite !== 'string') return undefined
    return typeof name === 'string' && isName(name) ? { invite, name } : { invite }
  } catch {
    return undefined
  }
}

// The rate to freeze, or none for the group's own currency.
const rateOf = (input: ExpenseInput, group: string): Rate | undefined => {
  const currency = input.currency ?? group
  if (currency === group) {
    if (input.rate !== undefined) throw new ReplicaError('rate')
    return undefined
  }
  const from = exponentOf(currency)
  const to = exponentOf(group)
  if (from === undefined || to === undefined) throw new ReplicaError('currency')
  if (input.rate === undefined) throw new ReplicaError('rate')
  return { to: group, ...minorRate(input.rate, from, to) }
}

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

const splitOf = (amountMinor: number, split: SplitInput, rotation: number): Split => {
  switch (split.kind) {
    case 'equal':
      return splitEqually(amountMinor, split.members, rotation)
    case 'exact':
      return splitExactly(amountMinor, split.shares)
    case 'percent':
      return splitByBasisPoints(amountMinor, split.parts, rotation)
  }
}

const membersOf = (split: SplitInput): readonly MemberId[] =>
  split.kind === 'equal' ? split.members : split.kind === 'exact' ? split.shares.map((s) => s.member) : split.parts.map((p) => p.member)

// Rotation only matters mod n. If some rotation reproduces the current shares, the input
// says what is already there, and moving the odd unit would be a change nobody asked for.
const reproduces = (input: ExpenseInput, current: Money, currency: string, rate: Rate | undefined): boolean => {
  if (current.amountMinor !== input.amountMinor || current.currency !== currency || !sameContent(current.rate, rate)) return false
  if (!sameContent(payersOf(input.amountMinor, input.payers), current.payers)) return false
  if (current.split.kind !== input.split.kind) return false
  const n = membersOf(input.split).length
  for (let rotation = 0; rotation < n; rotation += 1) {
    if (sameContent(splitOf(input.amountMinor, input.split, rotation).shares, current.split.shares)) return true
  }
  return false
}

// What a sync driver needs from a Replica. Not a method, so the public surface never
// takes or returns a version vector.
export interface SyncPort extends Source {
  readonly replica: ReplicaId
  readonly member: MemberId
  readonly signer: Signer
  // Present only on the device that created the group.
  readonly genesis: string | undefined
  // The highest own seq the server has acknowledged, as last stored.
  readonly acked: number
  saveAcked(seq: number): Promise<void>
  // An own record's wall clock, for display only (ADR-0014).
  wall(seq: number): number | undefined
  receive(records: readonly Record[]): Promise<Received>
  subscribe(listener: () => void): () => void
}

const ports = new WeakMap<Replica, SyncPort>()

// A close the driver would retry is 'offline'; any other final close is the server
// breaking the protocol (ADR-0019).
const closeResult = (reason: string): JoinReason => {
  if (reason === 'not-known' || reason === 'expired' || reason === 'cancelled' || reason === 'unauthorized' || reason === 'revoked' || reason === 'malformed') return reason
  return FINAL.some((final) => final === reason) ? 'malformed' : 'offline'
}

// One socket: answer the challenge with the invite, read `joined`, close (ADR-0019).
const redeem = ({ transport, runtime, url, signer }: JoinOptions, token: string): Promise<Redeemed> =>
  new Promise((resolve) => {
    let done = false
    let challenged = false
    let link: { send(text: string): void; close(): void } | undefined
    const finish = (result: Redeemed): void => {
      if (done) return
      done = true
      runtime.clearTimer(timer)
      link?.close()
      resolve(result)
    }
    const timer = runtime.setTimer(JOIN_TIMEOUT_MS, () => finish({ reason: 'offline' }))
    link = transport.connect(url, {
      open: () => undefined,
      message: (text) => {
        if (challenged) {
          const joined = parseJoined(text)
          return finish(joined === undefined ? { reason: 'malformed' } : { member: joined.member })
        }
        challenged = true
        const challenge = parseChallenge(text)
        if (challenge === undefined) return finish({ reason: 'malformed' })
        answerInvite(signer, challenge.nonce, token).then(
          (frame) => {
            if (!done) link?.send(frame)
          },
          () => finish({ reason: 'offline' }),
        )
      },
      close: (reason) => finish({ reason: closeResult(reason) }),
    })
    if (done) link.close()
  })

export const syncPort = (replica: Replica): SyncPort => {
  const port = ports.get(replica)
  if (port === undefined) throw new Error('replica: no sync port')
  return port
}

export class Replica {
  readonly group: GroupId
  readonly member: MemberId
  readonly #options: ReplicaOptions
  readonly #replica: ReplicaId
  readonly #genesis: string | undefined
  readonly #set: RecordSet
  readonly #listeners = new Set<() => void>()
  #view: View
  #queue: Promise<unknown> = Promise.resolve()
  #acked = 0
  #joining: Joining | undefined
  #finishing = false

  private constructor(options: ReplicaOptions, identity: { readonly replica: ReplicaId; readonly genesis: string | undefined }, group: GroupId, member: MemberId, set: RecordSet) {
    this.#options = options
    this.#replica = identity.replica
    this.#genesis = identity.genesis
    this.group = group
    this.member = member
    this.#set = set
    this.#view = timedFold(options, set)
    ports.set(this, this.#port())
  }

  #port(): SyncPort {
    const r = this
    return {
      replica: r.#replica,
      member: r.member,
      signer: r.#options.signer,
      genesis: r.#genesis,
      get acked() {
        return r.#acked
      },
      saveAcked: async (seq) => {
        if (seq <= r.#acked) return
        r.#acked = seq
        await r.#options.storage.setMeta(ackedKey(r.group), String(seq))
      },
      wall: (seq) => r.#set.get({ replica: r.#replica, seq })?.wall,
      vector: () => r.#set.vector(),
      delta: (vector) => r.#set.delta(vector),
      digest: (vector) => r.#set.digest(vector),
      receive: (records) => r.#receive(records),
      subscribe: (listener) => r.subscribe(listener),
    }
  }

  // Needs no server (ADR-0007). The group and its creator are written as one batch.
  static async createGroup(options: ReplicaOptions, group: { readonly name: string; readonly currency: string; readonly member: string }): Promise<Replica> {
    if (!isName(group.name) || !isName(group.currency) || !isName(group.member)) throw new ReplicaError('name')
    // Checked before the identity is written, so a refused group leaves nothing behind.
    if (!Number.isSafeInteger(Math.floor(options.runtime.now()))) throw new ReplicaError('malformed')
    const key = await options.signer.publicKey()
    const salt = options.runtime.randomBytes(16)
    const id = groupIdOf(key, salt)
    const member = hex(options.runtime.randomBytes(16))
    const genesis = toBase64Url(salt)
    await options.storage.setMeta(genesisKey(id), genesis)
    await options.storage.setMeta(identityKey(id), member)
    const replica = new Replica(options, { replica: deviceIdOf(key), genesis }, id, member, new RecordSet())
    await replica.#commit(() => [
      { type: 'group.meta', name: group.name, currency: group.currency },
      { type: 'member.add', memberId: member, name: group.member },
      { type: 'device.bind', memberId: member, devicePublicKey: toBase64Url(key) },
    ])
    return replica
  }

  // Needs signal, once. On 'joined' the device takes the invite's member as its own; its
  // device.bind and `name` are written once it holds that member (ADR-0007, ADR-0019,
  // ADR-0021). In a group it is already in, it redeems again, for a server that lost its
  // binding: the same member keeps everything; another member is refused, changing nothing.
  static async join(options: JoinOptions, invite: { readonly group: GroupId; readonly token: string; readonly name?: string }): Promise<JoinResult> {
    if (!isToken(invite.token)) throw new ReplicaError('invite')
    if (invite.name !== undefined && !isName(invite.name)) throw new ReplicaError('name')
    const known = await options.storage.getMeta(identityKey(invite.group))
    const tried = await options.storage.getMeta(joinKey(invite.token))
    const since = tried === undefined ? Math.floor(options.runtime.now()) : Number(tried)
    if (tried === undefined) await options.storage.setMeta(joinKey(invite.token), String(since))
    const redeemed = await redeem(options, invite.token)
    if ('reason' in redeemed) {
      const { reason } = redeemed
      return reason === 'offline' || reason === 'not-known' ? { status: 'waiting', reason, since } : { status: 'refused', reason }
    }
    if (known !== undefined) return redeemed.member === known ? { status: 'joined', replica: await Replica.open(options, invite.group) } : { status: 'refused', reason: 'unauthorized' }
    const joining: Joining = { invite: tokenHashOf(invite.token), ...(invite.name === undefined ? {} : { name: invite.name }) }
    await options.storage.setMeta(joiningKey(invite.group), JSON.stringify(joining))
    await options.storage.setMeta(identityKey(invite.group), redeemed.member)
    return { status: 'joined', replica: await Replica.open(options, invite.group) }
  }

  static async open(options: ReplicaOptions, group: GroupId): Promise<Replica> {
    const member = await options.storage.getMeta(identityKey(group))
    if (member === undefined) throw new ReplicaError('no-identity')
    const set = new RecordSet()
    // Append order is causal, so a load declines nothing (ADR-0010, amendment).
    for await (const batch of options.storage.load(group)) {
      for (const record of batch) {
        if (!isRecord(record) || set.ingest(record) !== 'added') throw new ReplicaError('storage')
      }
    }
    const identity = { replica: deviceIdOf(await options.signer.publicKey()), genesis: await options.storage.getMeta(genesisKey(group)) }
    const replica = new Replica(options, identity, group, member, set)
    const acked = Number(await options.storage.getMeta(ackedKey(group)))
    if (Number.isSafeInteger(acked) && acked > 0) replica.#acked = acked
    replica.#joining = readJoining(await options.storage.getMeta(joiningKey(group)))
    await replica.#finishJoining()
    return replica
  }

  getSnapshot(): View {
    return this.#view
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  async addMember(name: string): Promise<MemberId> {
    if (!isName(name)) throw new ReplicaError('name')
    const id = hex(this.#options.runtime.randomBytes(16))
    await this.#commit(() => [{ type: 'member.add', memberId: id, name }])
    return id
  }

  // Anyone may name a member with no phone yet; once they have one, only they may
  // (DESIGN §10.6). The same name again writes nothing.
  async renameMember(memberId: MemberId, name: string): Promise<void> {
    if (!isName(name)) throw new ReplicaError('name')
    await this.#commit(() => {
      const current = this.#view.members.find((m) => m.id === memberId)
      if (current === undefined) throw new ReplicaError('unknown-member')
      const phoned = this.#view.people.some((p) => p.member === memberId && p.phones.some((phone) => phone.removed === null))
      if (memberId !== this.member && phoned) throw new ReplicaError('has-phone')
      return current.name === name ? [] : [{ type: 'member.rename', memberId, name }]
    })
  }

  // Every record held, in causal order: "Save a copy" (ADR-0014). An export, so it carries
  // the records as they are, dependencies and all.
  records(): readonly Record[] {
    return this.#set.records()
  }

  // A saved copy brought back (ADR-0014): only this member's records, from phones already
  // seen bound to it and not removed, so the server takes every one (I13) and a copy of
  // someone else's cannot get this phone refused. All or nothing.
  importCopy(copy: readonly unknown[]): Promise<Imported> {
    const run = this.#queue.then(async (): Promise<Imported> => {
      if (!copy.every(isRecord)) return { status: 'refused', reason: 'malformed' }
      const phones = new Set([this.#replica])
      for (const phone of this.#view.people.find((p) => p.member === this.member)?.phones ?? []) {
        const key = fromBase64Url(phone.device)
        if (phone.removed === null && key !== undefined) phones.add(deviceIdOf(key))
      }
      const own = copy.filter((r) => r.author === this.member && phones.has(r.dot.replica))
      const results = this.#set.preview(own)
      if (results.includes('mismatch')) return { status: 'refused', reason: 'mismatch' }
      if (results.some((x) => x === 'gap' || x === 'missing-deps')) return { status: 'refused', reason: 'missing' }
      const added = own.filter((_, i) => results[i] === 'added')
      if (added.length > 0) {
        await this.#options.storage.append(this.group, added)
        for (const record of added) {
          if (this.#set.ingest(record) !== 'added') throw new ReplicaError('storage')
        }
        this.#refresh()
        for (const listener of [...this.#listeners]) listener()
      }
      return { status: 'added', count: added.length }
    })
    this.#queue = run.catch(() => undefined)
    return run
  }

  // When a held record was written, by its author's clock. Display only: nothing orders
  // or resolves by it (ADR-0002).
  written(event: string): number | undefined {
    const at = event.lastIndexOf(':')
    return at > 0 ? this.#set.get({ replica: event.slice(0, at), seq: Number(event.slice(at + 1)) })?.wall : undefined
  }

  // One of this member's other phones, by its key as `PhoneView.device` gives it, and the
  // invite it came through if still live, so the link cannot attach another (ADR-0022).
  async removePhone(device: string): Promise<void> {
    await this.#commit(() => {
      const bytes = fromBase64Url(device)
      const id = bytes === undefined ? undefined : deviceIdOf(bytes)
      if (id === this.#replica) throw new ReplicaError('this-phone')
      const phone = this.#view.people.find((p) => p.member === this.member)?.phones.find((p) => p.device === device)
      if (phone === undefined || id === undefined) throw new ReplicaError('not-yours')
      if (phone.removed !== null) return []
      const invite = phone.invite !== null && phone.invite.revoked === null ? [{ type: 'invite.revoke', tokenHash: phone.invite.hash }] : []
      return [{ type: 'device.revoke', deviceId: id }, ...invite]
    })
  }

  // Every live invite for the member that no phone came through (ADR-0022).
  async revokeInvites(memberId: MemberId): Promise<void> {
    await this.#commit(() => {
      const person = this.#view.people.find((p) => p.member === memberId)
      if (person === undefined) throw new ReplicaError('unknown-member')
      const used = new Set(person.phones.map((p) => p.invite?.hash))
      return person.invites.filter((i) => i.revoked === null && !used.has(i.hash)).map((i) => ({ type: 'invite.revoke', tokenHash: i.hash }))
    })
  }

  // The token goes in the link; only its hash is written (ADR-0019).
  async createInvite(memberId: MemberId): Promise<string> {
    const token = toBase64Url(this.#options.runtime.randomBytes(TOKEN_BYTES))
    await this.#commit(() => {
      if (!this.#view.members.some((m) => m.id === memberId)) throw new ReplicaError('unknown-member')
      return [{ type: 'invite.create', memberId, tokenHash: tokenHashOf(token) }]
    })
    return token
  }

  // The shares an expense added now would carry: the next seq is its rotation. Writes nothing.
  sharesOf(amountMinor: number, split: SplitInput): readonly Share[] {
    return splitOf(amountMinor, split, seqOf(this.#set.vector(), this.#replica) + 1).shares
  }

  async addExpense(input: ExpenseInput): Promise<ExpenseId> {
    const id = hex(this.#options.runtime.randomBytes(16))
    await this.#commit((seq) => [draftAdd(id, this.#values(input, seq))])
    return id
  }

  // Refused if contested or removed, or if it changes nothing (ADR-0016).
  async editExpense(id: ExpenseId, input: ExpenseInput): Promise<void> {
    await this.#commit((seq) => {
      const e = this.#view.expenses.find((x) => x.id === id)
      return [draftEdit(this.#records(), id, this.#values(input, seq, ...(e?.status === 'live' ? [e.money] : [])))]
    })
  }

  // Refused if already removed or contested.
  async removeExpense(id: ExpenseId, note = ''): Promise<void> {
    await this.#commit(() => [draftRemove(this.#records(), id, note)])
  }

  // Explicit values, like an edit: the core does not infer what was removed. Where they
  // reproduce what a removal's author saw, its shares are kept, so the odd unit stays put.
  async restoreExpense(id: ExpenseId, input: ExpenseInput): Promise<void> {
    await this.#commit((seq) => {
      const removed = this.#view.expenses.find((x) => x.id === id)?.history.filter((event) => event.kind === 'removed') ?? []
      return [draftRestore(this.#records(), id, this.#values(input, seq, ...removed.flatMap((event) => (event.was ? [event.was.money] : []))))]
    })
  }

  // An event (ExpenseEvent.id) this device wrote that the server has not acknowledged.
  held(event: string): boolean {
    const at = event.lastIndexOf(':')
    const seq = Number(event.slice(at + 1))
    return at > 0 && event.slice(0, at) === this.#replica && Number.isSafeInteger(seq) && seq > this.#acked
  }

  // Refused as stale, writing nothing, if the heads are no longer those the handle was shown with.
  async resolveExpense(choice: ResolveChoice): Promise<void> {
    await this.#commit(() => [draftResolve(this.#records(), choice)])
  }

  // Payments: each refused, writing nothing, where the fold would ignore it (ADR-0004).
  async claimPayment(input: PaymentInput): Promise<PaymentId> {
    const id = hex(this.#options.runtime.randomBytes(16))
    await this.#commit(() => {
      if (!this.#view.members.some((m) => m.id === input.to)) throw new ReplicaError('unknown-member')
      return [draftClaim(id, this.member, input.to, input.amountMinor, input.note ?? '')]
    })
    return id
  }

  async recordPayment(input: ReceivedInput): Promise<PaymentId> {
    const id = hex(this.#options.runtime.randomBytes(16))
    await this.#commit(() => {
      if (!this.#view.members.some((m) => m.id === input.from)) throw new ReplicaError('unknown-member')
      return [draftRecord(id, input.from, this.member, input.amountMinor, input.note ?? '')]
    })
    return id
  }

  // A claim and a record that may be one payment. Refused as stale, writing nothing, if
  // the question is no longer as it was shown.
  async decideDuplicate(choice: DuplicateChoice): Promise<void> {
    await this.#commit(() => [draftDecideDuplicate(this.#records(), choice)])
  }

  async confirmPayment(id: PaymentId): Promise<void> {
    await this.#commit(() => [draftConfirm(this.#records(), this.member, id)])
  }

  // The payee: it has not arrived yet. Moves nothing; the payer sees it (ADR-0004, 2026-12-08).
  async notYetPayment(id: PaymentId): Promise<void> {
    await this.#commit(() => [draftNotYet(this.#records(), this.member, id)])
  }

  async retractPayment(id: PaymentId): Promise<void> {
    await this.#commit(() => [draftRetract(this.#records(), this.member, id)])
  }

  // The payment stays confirmed until the other party answers.
  async requestReopen(id: PaymentId, note = ''): Promise<RequestId> {
    const requestId = hex(this.#options.runtime.randomBytes(16))
    await this.#commit(() => [draftRequestReopen(this.#records(), this.member, id, requestId, note)])
    return requestId
  }

  async answerReopen(requestId: RequestId, accept: boolean): Promise<void> {
    await this.#commit(() => [draftAnswerReopen(this.#records(), this.member, requestId, accept)])
  }

  // The asker takes the request back while it waits; it moves nothing (ADR-0004, 2026-12-10).
  async withdrawReopen(requestId: RequestId): Promise<void> {
    await this.#commit(() => [draftWithdrawReopen(this.#records(), this.member, requestId)])
  }

  // The expense versions and phone binds (event ids) inside a payment: those its payer had
  // seen when they claimed it. Every other one is after it (ADR-0004). Writes nothing.
  barrier(id: PaymentId): readonly string[] {
    const { expenses, people } = this.#view
    const events = [...expenses.flatMap((e) => e.history.map((event) => event.id)), ...people.flatMap((p) => p.phones.map((phone) => phone.event))]
    const inside = barrierOf(this.#records(), events, id)
    if (inside === undefined) throw new PaymentError('unknown-payment')
    return inside
  }

  // The expense versions written having seen a payment settled. One in neither this nor the
  // barrier is a late arrival (ADR-0004, 2026-12-08). Writes nothing.
  after(id: PaymentId): readonly string[] {
    const seen = afterOf(this.#records(), this.#view.expenses, id)
    if (seen === undefined) throw new PaymentError('unknown-payment')
    return seen
  }

  // What a payment left between its two people when it was made; zero if it cleared it
  // (ADR-0004, 2026-12-08). Writes nothing.
  remainder(id: PaymentId): number {
    const left = remainderOf(this.#records(), this.#view, id)
    if (left === undefined) throw new PaymentError('unknown-payment')
    return left
  }

  #records(): FoldRecord[] {
    return this.#set.records().map(forFold)
  }

  // The new record's seq is the rotation, so the odd unit moves round the group.
  #values(input: ExpenseInput, seq: number, ...current: Money[]): Values {
    const group = this.#view.group
    if (group === null) throw new ReplicaError('no-group')
    const members = new Set(this.#view.members.map((m) => m.id))
    if (!input.payers.every((p) => members.has(p.member)) || !membersOf(input.split).every((m) => members.has(m))) throw new ReplicaError('unknown-member')
    const currency = input.currency ?? group.currency
    const rate = rateOf(input, group.currency)
    const money: Money =
      current.find((money) => reproduces(input, money, currency, rate)) ?? {
            amountMinor: input.amountMinor,
            currency,
            payers: payersOf(input.amountMinor, input.payers),
            split: splitOf(input.amountMinor, input.split, seq),
            ...(rate && { rate }),
          }
    // An empty note and no note are different values to the fold; only one is written.
    const words = { description: input.description, date: input.date, ...(input.note ? { note: input.note } : {}) }
    return { money, words }
  }

  // One write at a time: each builds on everything the previous one left. A `make` that
  // throws writes nothing.
  #commit(make: (seq: number) => Body[]): Promise<void> {
    const run = this.#queue.then(async () => {
      const { storage, runtime, metrics } = this.#options
      const replica = this.#replica
      let deps: VersionVector = this.#set.vector()
      const first = seqOf(deps, replica) + 1
      const bodies = make(first)
      if (bodies.length === 0) return
      const records: Record[] = bodies.map((body, i) => {
        const record: Record = { dot: { replica, seq: first + i }, deps, author: this.member, wall: Math.floor(runtime.now()), body }
        deps = { ...deps, [replica]: first + i }
        return record
      })
      // The check every peer makes (I18). A record that fails it could never be synced.
      if (!records.every(isRecord)) throw new ReplicaError('malformed')
      await storage.append(this.group, records)
      for (const record of records) {
        if (this.#set.ingest(record) !== 'added') throw new ReplicaError('storage')
      }
      this.#refresh()
      for (const listener of [...this.#listeners]) listener()
      if (metrics?.storageBytes && storage.estimate) metrics.storageBytes((await storage.estimate()).bytes)
    })
    this.#queue = run.catch(() => undefined)
    return run
  }

  // Stored before the set takes it, so the set is never ahead of the disk (ADR-0010,
  // amendment). The records that fit are kept even when one is declined (ADR-0009).
  #receive(records: readonly Record[]): Promise<Received> {
    const run = this.#queue.then(async (): Promise<Received> => {
      if (!records.every(isRecord)) return 'malformed'
      const results = this.#set.preview(records)
      if (results.includes('mismatch')) return 'mismatch'
      const added = records.filter((_, i) => results[i] === 'added')
      if (added.length > 0) {
        await this.#options.storage.append(this.group, added)
        for (const record of added) {
          if (this.#set.ingest(record) !== 'added') throw new ReplicaError('storage')
        }
        this.#refresh()
        for (const listener of [...this.#listeners]) listener()
      }
      return added.length === records.filter((_, i) => results[i] !== 'held').length ? 'ok' : 'declined'
    })
    this.#queue = run.catch(() => undefined)
    // Queued behind the receive, never awaited inside it.
    void run.then(() => this.#finishJoining()).catch(() => undefined)
    return run
  }

  // Once the member is held, so the rename counts: the fold takes a rename only from an
  // author who had seen the member added (ADR-0021).
  async #finishJoining(): Promise<void> {
    const joining = this.#joining
    if (joining === undefined || this.#finishing || !this.#view.members.some((m) => m.id === this.member)) return
    this.#finishing = true
    try {
      const key = toBase64Url(await this.#options.signer.publicKey())
      await this.#commit(() => {
        const current = this.#view.members.find((m) => m.id === this.member)?.name
        const bind: Body = { type: 'device.bind', memberId: this.member, devicePublicKey: key, invite: joining.invite }
        return joining.name === undefined || joining.name === current ? [bind] : [bind, { type: 'member.rename', memberId: this.member, name: joining.name }]
      })
      this.#joining = undefined
      await this.#options.storage.setMeta(joiningKey(this.group), '')
    } finally {
      this.#finishing = false
    }
  }

  #refresh(): void {
    this.#view = timedFold(this.#options, this.#set)
  }
}

// An empty set has nothing to measure.
function timedFold({ runtime, metrics }: ReplicaOptions, set: RecordSet): View {
  const start = runtime.now()
  const view = fold(set)
  if (set.size > 0) metrics?.foldMs?.(set.size, runtime.now() - start)
  return view
}
