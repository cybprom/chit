// Two versions of one expense (08-conflict-2-decision). The dark card heads the screen: the
// expense is contested (assertion 07). The versions sit side by side at equal size, built
// from the same parts, each with a confirm button that names what it keeps; choosing is not
// a money move, so nothing is terracotta (DESIGN §4). Once decided, the expense's own screen
// tells what happened, with no dark card (08-conflict-3-resolved).
import type { ExpenseId, GroupId, ResolveChoice } from 'chit-ledger'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Ledger } from '../ledger/device.ts'
import { useLedger, useView } from '../ledger/hooks.ts'
import { ownWrite } from '../own-change.ts'
import { expensePath, groupPath, navigate } from '../route.ts'
import { AttendCard } from '../ui/AttendCard.tsx'
import { Command } from '../ui/Command.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { Initials } from '../ui/Initials.tsx'
import { growInto } from '../ui/motion.ts'
import { OneItem, rowLabel } from '../ui/OneItem.tsx'
import { Page } from '../ui/Page.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { Sentence } from '../ui/Words.tsx'
import { isoDate } from '../when.ts'
import { type Before as BeforeModel, conflictScreen, keptOf, type MergeCard } from './conflict-model.ts'

// What everyone had seen: the before card (DESIGN §3 Radius, --radius-field).
export function Before({ before }: { before: BeforeModel }) {
  return (
    <section data-before aria-label="Before" className="flex flex-col rounded-field bg-surface px-16 py-12">
      <p className="type-body text-ink-secondary">
        Before{' '}
        <span className="text-ink">
          <Sentence parts={before.value} />
        </span>
        {before.tail !== null && ` ${before.tail}`}
      </p>
      {before.split !== null && <p className="type-secondary text-ink-secondary">{before.split}</p>}
    </section>
  )
}

// One version: who, what they did, what it changed; the screen adds its own foot. A quiet
// card (DESIGN §3 Surface). Every version is this, so none is louder than another (§10.13).
export function Version({ card, children }: { card: MergeCard; children: ReactNode }) {
  return (
    <li data-version={card.event} className="flex min-w-0 flex-col gap-14 rounded-row bg-surface p-16">
      <div className="flex items-center gap-8">
        <Initials face={card.face} size="header" />
        <p className="flex min-w-0 flex-col">
          <span className="truncate type-row-name-move text-ink">{card.name}</span>
          <span className="type-secondary text-ink-secondary">{card.did}</span>
        </p>
      </div>
      {card.changes.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one fixed card
        <p key={i} className="break-words type-secondary text-ink">
          <Sentence parts={line} />
        </p>
      ))}
      <div className="mt-auto flex flex-col gap-14">{children}</div>
    </li>
  )
}

function ConflictOf({ ledger, expense }: { ledger: Ledger; expense: ExpenseId }) {
  const view = useView(ledger)
  const { replica } = ledger
  const [today] = useState(() => isoDate(new Date()))
  const writing = useRef(false)
  const e = view.expenses.find((x) => x.id === expense)
  const open = e !== undefined && e.contested.length > 0
  // The last view with a decision to make stays on screen until the route changes, so there is
  // no blank frame between the two.
  const [asked, setAsked] = useState(view)
  if (open && asked !== view) setAsked(view)
  const shown = open ? view : asked
  const was = shown.expenses.find((x) => x.id === expense)
  const screen = was === undefined ? null : conflictScreen(shown, replica.member, was, today)
  // Decided, here or on another phone: the expense's own screen says what happened, growing
  // out of the version that was kept (DESIGN §3 Motion 3).
  const decided = e !== undefined && !open
  const kept = decided && screen !== null ? keptOf(e, screen.versions) : null
  const list = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    if (!decided) return
    let here = true
    const leave = () => {
      if (here) navigate(expensePath(replica.group, expense), { replace: true })
      return here
    }
    const cards = [...(list.current?.children ?? [])]
    const chosen = cards.find((card) => card.getAttribute('data-version') === kept)
    if (kept === null || chosen === undefined) leave()
    else growInto({ chosen, others: cards.filter((card) => card !== chosen), before: list.current?.parentElement?.querySelector('[data-before]') ?? null }, () => flushSync(leave))
    return () => {
      here = false
    }
  }, [decided, kept, replica.group, expense])
  if (screen === null) return null

  const choose = async (choice: ResolveChoice) => {
    if (writing.current) return
    writing.current = true
    try {
      await ownWrite(replica, () => replica.resolveExpense(choice))
    } catch {
      // Stale: the versions changed under the tap. Nothing was written; the screen shows them.
    } finally {
      writing.current = false
    }
  }

  return (
    <Page
      trail={trails.choose(replica.group, screen.group, expense, screen.expense)}
      detail
      bottom={
        <>
          <div className="flex flex-col gap-12">
            {/* Stacked in the cards' order, not side by side as drawn: at phone width a half-width
                button cut the outcome itself ("Keep my remo…"), and the outcome must stay whole
                (DESIGN §3 Long content; a §10 local choice). */}
            <div className="flex flex-col gap-10">
              {screen.versions.map((v) => (
                <Command key={v.event} command={v.button} onClick={() => choose(v.choose)} />
              ))}
            </div>
            <p className="text-center type-secondary text-ink-secondary">{screen.note}</p>
          </div>
          <GroupFooter ledger={ledger} />
        </>
      }
    >
      <TopBar href={groupPath(replica.group)} label={screen.group} />
      <AttendCard heads title={screen.title} body={[screen.body]} />
      <Before before={screen.before} />
      <ul ref={list} aria-label="Versions" className="grid grid-cols-2 gap-10">
        {screen.versions.map((v) => (
          <Version key={v.event} card={v}>
            <hr className="border-line" />
            <OneItem label={rowLabel('Your share', null, v.share)} className="flex flex-col">
              <span className="type-secondary text-ink-secondary">Your share</span>
              <span className="type-share text-ink">{v.share}</span>
            </OneItem>
          </Version>
        ))}
      </ul>
    </Page>
  )
}

// Until storage is open, for a group this device is not in, or an expense it does not hold:
// --page only (DESIGN §10.10).
export default function Conflict({ group, expense }: { group: GroupId; expense: ExpenseId }) {
  const ledger = useLedger(group)
  return ledger ? <ConflictOf ledger={ledger} expense={expense} /> : null
}
