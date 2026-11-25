// The group history as data (05-history-2): every expense under the day it says it happened.
// The day is a person's assertion and heads the section; sync state is on the row's own
// line, so the two never share one (DESIGN §4 DATE VS ORDER, assertion 16).
import { compareText, type MemberId, type View } from 'chit-ledger'
import { historyLine } from '../copy/history.ts'
import { shownValues } from '../expense.ts'
import { amount, currencyOf } from '../format.ts'
import type { Face } from '../people.ts'
import { dateWords } from '../when.ts'
import { historyContext, peopleOf, titleOf } from './expense-model.ts'

export type HistoryRow = { readonly id: string; readonly face: Face; readonly title: string; readonly line: string; readonly amount: string; readonly removed: boolean }
export type HistorySection = { readonly date: string; readonly label: string; readonly rows: readonly HistoryRow[] }
export type HistoryScreen = { readonly group: string; readonly sections: readonly HistorySection[] }

export function historyScreen(view: View, me: MemberId, today: string, unsent: (event: string) => boolean): HistoryScreen {
  const { short, face } = peopleOf(view, me)
  const ctx = historyContext(view, me, unsent)
  // Newest day first. Within a day, by when each reached this phone's set (`added`), which
  // orders and is never shown (DESIGN §4).
  const shown = view.expenses
    .flatMap((e) => {
      const values = shownValues(e)
      return values === null ? [] : [{ e, values }]
    })
    .sort((a, b) => compareText(b.values.words.date, a.values.words.date) || b.e.added - a.e.added || compareText(b.e.id, a.e.id))
  const sections: { date: string; label: string; rows: HistoryRow[] }[] = []
  for (const { e, values } of shown) {
    const { date } = values.words
    let section = sections.at(-1)
    if (section?.date !== date) {
      section = { date, label: dateWords(date, today), rows: [] }
      sections.push(section)
    }
    section.rows.push({
      id: e.id,
      face: face(values.money.payers[0]?.member ?? ''),
      title: titleOf(values, short),
      line: historyLine(e, ctx),
      amount: amount(values.money.amountMinor, currencyOf(values.money.currency).digits),
      removed: e.status === 'removed' && e.contested.length === 0,
    })
  }
  return { group: view.group?.name ?? '', sections }
}
