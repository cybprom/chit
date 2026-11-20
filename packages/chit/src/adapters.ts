// The four ways the core reaches its environment (ADR-0010, ARCHITECTURE §8).
import type { Record } from './record.ts'

export type GroupId = string

export interface StorageAdapter {
  groups(): Promise<GroupId[]>
  // Append order, batch by batch (ADR-0010, amendment).
  load(group: GroupId): AsyncIterable<Record[]>
  // Atomic. A dot already stored keeps its first position and content.
  append(group: GroupId, records: Record[]): Promise<void>
  getMeta(key: string): Promise<string | undefined>
  setMeta(key: string, value: string): Promise<void>
  estimate?(): Promise<{ bytes: number }>
}

export interface TransportAdapter {
  connect(
    url: string,
    on: {
      open(): void
      message(text: string): void
      close(reason: string): void
    },
  ): { send(text: string): void; close(): void }
}

export interface Signer {
  publicKey(): Promise<Uint8Array>
  sign(bytes: Uint8Array): Promise<Uint8Array>
}

export interface Runtime {
  now(): number
  randomBytes(n: number): Uint8Array
  setTimer(ms: number, fn: () => void): unknown
  clearTimer(handle: unknown): void
}
