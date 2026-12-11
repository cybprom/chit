// A bare protocol client for the benches: the core's client Session over a RecordSet and a
// WebSocket. The same frames, chunks and acks as a SyncDriver, without a Replica's fold.
import type { Signer } from '../packages/chit/src/adapters.ts'
import { answerChallenge, parseChallenge } from '../packages/chit/src/auth.ts'
import { seqOf } from '../packages/chit/src/clock.ts'
import type { Record } from '../packages/chit/src/record.ts'
import { RecordSet } from '../packages/chit/src/set.ts'
import { type Output, Session } from '../packages/chit/src/sync.ts'

export type Counts = { framesIn: number; framesOut: number; bytesIn: number; bytesOut: number; recordsIn: number; recordsOut: number; foldMs: number; folds: number; connects: number }

export const zero = (): Counts => ({ framesIn: 0, framesOut: 0, bytesIn: 0, bytesOut: 0, recordsIn: 0, recordsOut: 0, foldMs: 0, folds: 0, connects: 0 })

// Reconnects after 100 ms.
export class Light {
  readonly set = new RecordSet()
  readonly #url: string
  readonly #signer: Signer
  readonly #member: string
  readonly #id: string
  readonly #counts: Counts
  #session: Session | undefined
  #socket: WebSocket | undefined
  #running = false

  constructor(url: string, signer: Signer, member: string, id: string, records: readonly Record[], counts: Counts) {
    this.#url = url
    this.#signer = signer
    this.#member = member
    this.#id = id
    this.#counts = counts
    for (const record of records) this.set.ingest(record)
  }

  start(): void {
    this.#running = true
    this.#counts.connects += 1
    const socket = new WebSocket(this.#url)
    this.#socket = socket
    let first = true
    socket.onopen = () => {
      this.#session = new Session('client', this.set)
    }
    socket.onmessage = async (event) => {
      const text = String(event.data)
      this.#counts.framesIn += 1
      this.#counts.bytesIn += text.length
      const challenge = first ? parseChallenge(text) : undefined
      first = false
      if (challenge !== undefined) return this.#send(await answerChallenge(this.#signer, challenge.nonce, this.#member, undefined))
      this.#run(this.#session?.frame(text) ?? [])
    }
    socket.onclose = () => {
      if (this.#socket === socket && this.#running) setTimeout(() => this.start(), 100)
    }
  }

  stop(): void {
    this.#running = false
    this.#socket?.close()
  }

  // A record nobody folds (I11): the server stores it and relays it like any other.
  write(body: Record['body'] = { type: 'bench.ping' }): number {
    const seq = seqOf(this.set.vector(), this.#id) + 1
    this.set.ingest({ dot: { replica: this.#id, seq }, deps: this.set.vector(), author: this.#member, wall: Math.floor(Date.now()), body })
    this.#run(this.#session?.grew() ?? [])
    return seq
  }

  connected(): boolean {
    return this.#socket?.readyState === WebSocket.OPEN
  }

  live(): boolean {
    return this.#session?.phase === 'live'
  }

  acked(seq: number): boolean {
    return seqOf(this.#session?.peer() ?? {}, this.#id) >= seq
  }

  #send(text: string): void {
    this.#counts.framesOut += 1
    this.#counts.bytesOut += text.length
    this.#socket?.send(text)
  }

  #run(out: readonly Output[]): void {
    for (const o of out) {
      if (o.kind === 'send') this.#send(o.text)
      else if (o.kind === 'receive') {
        const results = o.records.map((record) => this.set.ingest(record))
        this.#counts.recordsIn += o.records.length
        this.#run(this.#session?.received(results.some((r) => r === 'gap' || r === 'missing-deps') ? 'declined' : 'ok') ?? [])
      } else this.#socket?.close()
    }
  }
}

