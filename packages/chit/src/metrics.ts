// Optional measurement hooks (ARCHITECTURE §11). Absent hooks cost nothing.
export type Direction = 'in' | 'out'

export interface Metrics {
  syncBytes?(direction: Direction, n: number): void
  syncRecords?(direction: Direction, n: number): void
  sessionMs?(phase: string, ms: number): void
  foldMs?(records: number, ms: number): void
  storageBytes?(n: number): void
}
