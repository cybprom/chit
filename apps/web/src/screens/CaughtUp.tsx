// Two edits that changed different things, both kept (08-merged-no-clash). The decision
// screen's geometry with no signal colour: nothing is contested, so no dark card (assertion
// 07), and nothing to choose, so no buttons.
import type { ExpenseId, GroupId } from 'chit-ledger'
import { useEffect, useState } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useView } from '../ledger/hooks.ts'
import { expensePath, groupPath, navigate } from '../route.ts'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { Check, GitMerge } from '../ui/icons.tsx'
import { OneItem, rowLabel } from '../ui/OneItem.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Sentence } from '../ui/Words.tsx'
import { isoDate } from '../when.ts'
import { Before, Version } from './Conflict.tsx'
import { mergeScreen } from './conflict-model.ts'

function CaughtUpOf({ ledger, expense }: { ledger: Ledger; expense: ExpenseId }) {
  const view = useView(ledger)
  const { replica } = ledger
  const [today] = useState(() => isoDate(new Date()))
  const e = view.expenses.find((x) => x.id === expense)
  const screen = e === undefined ? null : mergeScreen(view, replica.member, e, today)
  // Contested or removed since: the expense's own screen is what is true now.
  const gone = e !== undefined && screen === null
  useEffect(() => {
    if (gone) navigate(expensePath(replica.group, expense), { replace: true })
  }, [gone, replica.group, expense])
  if (screen === null) return null

  return (
    <Page trail={trails.expense(replica.group, screen.group, screen.expense)} detail bottom={<GroupFooter ledger={ledger} />}>
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      {/* Where the dark card heads the decision screen, a quiet card at the same size (DESIGN §2 card title, §3 Surface). */}
      <section className="flex flex-col gap-10 rounded-card bg-surface p-18">
        <h1 className="flex items-start gap-10 type-card-title-lg text-ink">
          <span className="text-ink-secondary">
            <GitMerge size={18} />
          </span>
          <span className="min-w-0">{screen.title}</span>
        </h1>
        <p className="type-secondary text-ink-secondary">{screen.body}</p>
      </section>
      {screen.before !== null && <Before before={screen.before} />}
      <ul aria-label="Versions" className="grid grid-cols-2 gap-10">
        {screen.versions.map((v) => (
          <Version key={v.event} card={v}>
            <p className="flex items-center gap-6 type-secondary text-ink-secondary">
              <Check size={14} />
              Kept
            </p>
          </Version>
        ))}
      </ul>
      <section aria-label="Now" className="flex flex-col gap-4 rounded-field bg-selected px-16 py-14">
        <p className="type-secondary text-ink-secondary">Now</p>
        <OneItem label={rowLabel(screen.now.title, null, screen.now.amount)} className="flex items-baseline justify-between gap-12 type-row-name-move text-ink">
          <span className="min-w-0 break-words">{screen.now.title}</span>
          <span className="shrink-0 type-figure-inline">{screen.now.amount}</span>
        </OneItem>
        <p className="type-secondary text-ink-secondary">
          <Sentence parts={screen.now.share} />
        </p>
      </section>
      <p className="text-center type-secondary text-ink-secondary">{screen.note}</p>
    </Page>
  )
}

export default function CaughtUp({ group, expense }: { group: GroupId; expense: ExpenseId }) {
  const ledger = useLedger(group)
  return ledger ? <CaughtUpOf ledger={ledger} expense={expense} /> : null
}
