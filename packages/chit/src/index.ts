export type { Dot, ReplicaId, Stamped, VersionVector } from './clock.ts'
export { compareDots, compareText, concurrent, covers, dominates, inPast, seqOf } from './clock.ts'
export type { MoneyErrorReason, Part, Share, Split } from './money.ts'
export { isSplitOf, MoneyError, splitByBasisPoints, splitEqually, splitExactly } from './money.ts'
export type {
  ExpenseErrorReason,
  ExpenseEvent,
  ExpenseEventKind,
  ExpenseId,
  ExpenseView,
  Group,
  Money,
  ResolveChoice,
  Side,
  Values,
  Words,
} from './fold/expenses.ts'
export { ExpenseError, foldExpenses } from './fold/expenses.ts'
export type { Body, FoldRecord, MemberId, Record } from './record.ts'
export { forFold, isRecord, sameContent } from './record.ts'
export type { IngestResult } from './set.ts'
export { RecordSet } from './set.ts'
