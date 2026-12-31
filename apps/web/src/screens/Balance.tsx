// The balance screen (05-balance-*), the reference implementation: later screens copy its
// pieces. The obligation is derived once, here; everything signal-coloured receives it as
// data (ADR-0015, DESIGN §10.1).
import type { GroupId, View } from 'chit-ledger'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { forgetJoined, justJoined, type Ledger, takeMerges, takePutBack, takeReopened } from '../ledger/device.ts'
import { useLedger, useThisDevice } from '../ledger/hooks.ts'
import { screenObligation } from '../obligation.ts'
import { forgetOwnChange, ownChange, showingScreen } from '../own-change.ts'
import { addPath, choosePath, duplicatePath, expensePath, historyPath, mergedPath, navigate, peoplePath, planPath } from '../route.ts'
import { Actions } from '../ui/Actions.tsx'
import { useViewAtRest } from '../ui/at-rest.ts'
import { AttendCard } from '../ui/AttendCard.tsx'
import { EmptyState } from '../ui/EmptyState.tsx'
import { GroupHeader } from '../ui/GroupHeader.tsx'
import { Hero } from '../ui/Hero.tsx'
import { Check, GitMerge, Receipt } from '../ui/icons.tsx'
import { Link } from '../ui/Link.tsx'
import { ListSection, ListSheet, SectionLink } from '../ui/ListSection.tsx'
import { arrive } from '../ui/motion.ts'
import { EVERY, ShiftArea, useShift, useShiftArea } from '../ui/in-place.ts'
import { CompactRow, Disclosure, Expand, PersonRow, SummaryRow } from '../ui/MoneyRow.tsx'
import { Page } from '../ui/Page.tsx'
import { SettledLine } from '../ui/SettledLine.tsx'
import { GroupFooter } from '../ui/GroupFooter.tsx'
import { TopBar, trails } from '../ui/TopBar.tsx'
import { balanceScreen, balanceTotal, moneyIn, type OweSection, type OwedSection, type RecentRow } from './balance-model.ts'
import { ClaimCards } from './Claim.tsx'
import { claimCards } from './claim-model.ts'
import { ReopenCards } from './Reopen.tsx'
import { reopenCards } from './reopen-model.ts'
import { mergeScreen } from './conflict-model.ts'
import { duplicateCards } from './duplicate-model.ts'
import { joinedNote } from './join-model.ts'
import { Joined, NotThem } from './History.tsx'
import { type JoinLine, joinLines } from './history-model.ts'
import { dayOfIn, thisPhoneIn } from './People.tsx'
import { isoDate } from '../when.ts'
import { InstallCard } from './Install.tsx'
import { useRisk } from '../storage.ts'

const EMPTY_TITLE = 'No expenses yet'
const EMPTY_BODY = 'Add the first one. Everyone sees it on their own phone once they’re online.'

function Owe({ owe, plan }: { owe: OweSection; plan: string }) {
  const [open, setOpen] = useState(false)
  const { summary } = owe
  return (
    <ListSection label={owe.label} aside={owe.aside}>
      <ListSheet move>
        {summary === null ? (
          <ul className="flex flex-col gap-6">
            {owe.rows.map((row) => (
              <PersonRow key={row.member} face={row.face} name={row.name} line={row.line} amount={row.amount} signal={row.signal} />
            ))}
          </ul>
        ) : (
          <>
            <ul>
              <SummaryRow title={summary.title} line={summary.line} amount={summary.amount} signal={summary.signal} href={plan} />
            </ul>
            <div>
              {/* Expanded, only the summary row keeps the wash (assertion 03); the rows are
                  the plan's payments, plain (ADR-0005, DESIGN §10.34). */}
              <Expand open={open}>
                <ul>
                  {owe.rows.map((row) => (
                    <PersonRow key={row.member} face={row.face} name={row.name} line={row.line} amount={row.amount} />
                  ))}
                </ul>
              </Expand>
              <Disclosure open={open} onToggle={() => setOpen(!open)} closed={owe.showAll ?? ''} opened={owe.fold ?? ''} />
            </div>
          </>
        )}
      </ListSheet>
    </ListSection>
  )
}

// The five largest, then "N more" expanding in place, as create group folds its people
// (DESIGN §3 Lists, owner 2026-11-26).
const OWED_SHOWN = 5

function Owed({ owed }: { owed: OwedSection }) {
  const [open, setOpen] = useState(false)
  const row = (r: OwedSection['rows'][number], i: number) => {
    const last = i === owed.rows.length - 1
    return owed.compact ? (
      <CompactRow key={r.member} face={r.face} name={r.name} line={r.line} amount={r.amount} last={last} />
    ) : (
      <PersonRow key={r.member} face={r.face} name={r.name} line={r.line} amount={r.amount} last={last} />
    )
  }
  const rest = owed.rows.length - OWED_SHOWN
  return (
    <ListSection label="Owe you" aside={owed.aside}>
      <ListSheet>
        <ul>{owed.rows.slice(0, OWED_SHOWN).map(row)}</ul>
        {rest > 0 && (
          <div>
            <Expand open={open}>
              <ul>{owed.rows.slice(OWED_SHOWN).map((r, i) => row(r, i + OWED_SHOWN))}</ul>
            </Expand>
            <Disclosure open={open} onToggle={() => setOpen(!open)} closed={`${rest} more`} opened={`${rest} more`} />
          </div>
        )}
      </ListSheet>
    </ListSection>
  )
}

// With no Recent list, "See all" would be the only way to History: its join lines show here
// instead, so a phone that joined as someone is not hidden (DESIGN §10.41).
function Joins({ ledger }: { ledger: Ledger }) {
  const view = useViewAtRest(ledger.replica)
  const device = useThisDevice()
  const [today] = useState(() => isoDate(new Date()))
  const [not, setNot] = useState<JoinLine | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  if (device === undefined) return null
  const lines = joinLines(view, ledger.replica.member, today, { dayOf: dayOfIn(ledger), thisPhone: thisPhoneIn(device) })
  if (lines.length === 0) return null
  return (
    <ListSection label="History" action={<SectionLink href={historyPath(ledger.replica.group)}>See all</SectionLink>}>
      {lines.map((line) => (
        <Joined
          key={line.event}
          line={line}
          onNot={(event) => {
            opener.current = event.currentTarget
            setNot(line)
          }}
        />
      ))}
      {not !== null && <NotThem ledger={ledger} line={not} onClose={() => setNot(null)} returnTo={opener} />}
    </ListSection>
  )
}

// Edits that merged with nothing to choose, told once, on the balance this phone is on when it
// learns of them (owner, 2026-12-07). A quiet card that opens the receipt; no signal colour.
function Merged({ ledger }: { ledger: Ledger }) {
  const view = useViewAtRest(ledger.replica)
  const { group } = ledger.replica
  const [today] = useState(() => isoDate(new Date()))
  const [told, setTold] = useState<readonly string[]>([])
  // The device's own listener runs first, so what arrives is waiting here to be taken.
  useEffect(() => {
    const take = () => {
      const taken = takeMerges(group)
      if (taken.length > 0) setTold((before) => [...before, ...taken.filter((id) => !before.includes(id))])
    }
    take()
    return ledger.replica.subscribe(take)
  }, [ledger, group])
  // Told while the balance shows, a note fades in and what is under it makes room (DESIGN §3 Motion 16).
  useShiftArea(told.join(' '))
  return told.flatMap((id) => {
    const e = view.expenses.find((x) => x.id === id)
    const screen = e === undefined ? null : mergeScreen(view, ledger.replica.member, e, today)
    if (screen === null) return []
    return [
      <div key={id} data-shift={`merged-${id}`} data-shift-appear>
      <Link
        href={mergedPath(group, id)}
        className="focus-ring flex flex-col gap-10 rounded-row bg-surface p-16 transition-colors duration-(--duration-release) ease-release hover:bg-field active:bg-selected"
      >
        <span className="flex items-start gap-10 type-card-title text-ink">
          <span className="text-ink-secondary">
            <GitMerge size={18} />
          </span>
          <span className="min-w-0">{screen.title}</span>
        </span>
        <span className="type-secondary text-ink-secondary">{screen.body}</span>
      </Link>
      </div>,
    ]
  })
}

// What is new in Recent since it was last drawn (DESIGN §3 Motion 6). On opening only what this
// person just added is. An older row that moves up into a gap is not new.
function useArrivals(view: View, rows: readonly RecentRow[], added: ReadonlySet<string> = new Set()) {
  const list = useRef<HTMLUListElement>(null)
  const height = useRef(0)
  const [first] = useState(() => new Set([...moneyIn(view).keys()].filter((id) => !added.has(id))))
  const known = useRef<ReadonlySet<string>>(first)
  const mine = thisPhoneIn(useThisDevice())
  const arrived = useEffectEvent(() => {
    const now = moneyIn(view)
    const items = rows.flatMap((row, i) => {
      const element = list.current?.children[i]
      return known.current.has(row.id) || element === undefined ? [] : [{ element, own: added.has(row.id) || mine(now.get(row.id) ?? '') }]
    })
    known.current = new Set(now.keys())
    const was = height.current
    height.current = [...(list.current?.children ?? [])].reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
    if (list.current !== null && items.length > 0) arrive(list.current, was, { own: items.filter((x) => x.own).map((x) => x.element), others: items.filter((x) => !x.own).map((x) => x.element) })
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is what can bring a row
  useLayoutEffect(() => arrived(), [view])
  return list
}

function BalanceOf({ ledger }: { ledger: Ledger }) {
  const risk = useRisk(ledger)
  const view = useViewAtRest(ledger.replica)
  const me = ledger.replica.member
  const obligation = screenObligation(view, me)
  const screen = balanceScreen(view, me, obligation.pay)
  // What the total and its words change from (DESIGN §3 Motion 1): on opening, the total before a change made
  // on the way here, or this one, which plays nothing; then whatever was last on screen.
  const { group } = ledger.replica
  const { label, figure } = balanceTotal(view, me)
  const [made] = useState(() => ownChange(group, 'balance'))
  const from = useRef(made?.total ?? { label, figure })
  useLayoutEffect(() => {
    from.current = { label, figure }
  }, [label, figure])
  useEffect(() => {
    forgetOwnChange(group, 'balance')
    return showingScreen(group, 'balance')
  }, [group])
  const recent = useArrivals(view, screen.recent, made?.added)
  // Put back here or elsewhere, told once on the balance (owner, 2026-12-08), as merges are.
  const [putBack, setPutBack] = useState<readonly string[]>([])
  useEffect(() => {
    const take = () => {
      const taken = takePutBack(ledger.replica.group)
      if (taken.length > 0) setPutBack((before) => [...before, ...taken.filter((id) => !before.includes(id))])
    }
    take()
    return ledger.replica.subscribe(take)
  }, [ledger])
  const claims = claimCards(view, me, obligation.confirm, putBack)
  // A request of mine accepted on the other phone, told once (09-reopen-6a), as merges are.
  const [reopened, setReopened] = useState<readonly string[]>([])
  useEffect(() => {
    const take = () => {
      const taken = takeReopened(ledger.replica.group)
      if (taken.length > 0) setReopened((before) => [...before, ...taken.filter((id) => !before.includes(id))])
    }
    take()
    return ledger.replica.subscribe(take)
  }, [ledger])
  const add = () => navigate(addPath(ledger.replica.group))
  // Said once, on the balance this phone lands on after joining (04-join-4).
  const [joinedAs] = useState(() => justJoined(ledger.replica.group))
  useEffect(() => forgetJoined(ledger.replica.group), [ledger.replica.group])
  const expenses = view.expenses.filter((e) => e.status === 'live').length
  // A card that comes, goes or changes, by your tap or from another phone while this shows: it
  // fades in and what is under it slides to its new place (DESIGN §3 Motion 16). The dark card
  // never moves.
  const content = useRef<HTMLDivElement>(null)
  useShift(content, EVERY)

  return (
    <ShiftArea value={content}>
    <Page
      content={content}
      trail={trails.group(screen.title)}
      bottom={
        <>
          <Actions add={screen.add} onAdd={add} move={screen.move} onMove={() => navigate(planPath(ledger.replica.group))} />
          <GroupFooter ledger={ledger} />
        </>
      }
    >
      <TopBar href="/" label="Groups" />
      <GroupHeader title={screen.title} members={screen.members} people={peoplePath(ledger.replica.group)} />
      {joinedAs !== undefined && (
        // A quiet card: not contested, nothing to lose (DESIGN §3 Surface, assertion 07).
        <p data-shift="joined" className="flex items-start gap-10 rounded-row border border-line bg-surface p-16 type-secondary text-ink-secondary">
          <Check size={16} />
          <span className="min-w-0">{joinedNote(joinedAs, expenses)}</span>
        </p>
      )}
      {screen.contested.map((card) => (
        <AttendCard key={card.id} title={card.title} body={card.body} action={card.action} onAction={() => navigate(choosePath(ledger.replica.group, card.id))} />
      ))}
      {duplicateCards(view, me).map((card) => (
        <AttendCard key={card.id} title={card.title} body={card.body} action={card.action} onAction={() => navigate(duplicatePath(ledger.replica.group, card.claim, card.record))} />
      ))}
      <Merged ledger={ledger} />
      {screen.state === 'empty' && (
        <div data-shift="empty" data-shift-appear className="flex flex-1 flex-col">
          <EmptyState icon={<Receipt size={24} />} title={EMPTY_TITLE} body={EMPTY_BODY} />
        </div>
      )}
      {screen.hero && (
        <div data-shift="hero" data-shift-appear>
          <Hero hero={screen.hero} from={from.current} />
        </div>
      )}
      <ClaimCards
        cards={claims}
        replica={ledger.replica}
        onPutBack={() => {
          // Taken outside the updater: React may run an updater twice.
          const taken = takePutBack(ledger.replica.group)
          setPutBack((ids) => [...ids, ...taken.filter((id) => !ids.includes(id))])
        }}
      />
      <ReopenCards cards={reopenCards(view, me, reopened)} replica={ledger.replica} />
      {screen.owe && (
        <div data-shift="owe" data-shift-appear>
          <Owe owe={screen.owe} plan={planPath(ledger.replica.group)} />
        </div>
      )}
      {screen.owed && (
        <div data-shift="owed" data-shift-appear>
          <Owed owed={screen.owed} />
        </div>
      )}
      {screen.settled && (
        <div data-shift="settled" data-shift-appear>
          <SettledLine faces={screen.settled.faces} more={screen.settled.more} words={screen.settled.words} />
        </div>
      )}
      {screen.recent.length > 0 && (
        <div data-shift="recent">
        <ListSection label="Recent" action={<SectionLink href={historyPath(ledger.replica.group)}>See all</SectionLink>}>
          <ListSheet>
            <ul ref={recent}>
              {screen.recent.map((row) => (
                <PersonRow key={row.id} face={row.face} name={row.title} line={row.line} amount={row.amount} size="dense" href={row.payment ? undefined : expensePath(ledger.replica.group, row.id)} />
              ))}
            </ul>
          </ListSheet>
        </ListSection>
        </div>
      )}
      {/* The joined note already says this phone joined, once. */}
      {screen.recent.length === 0 && joinedAs === undefined && (
        <div data-shift="joins" data-shift-appear className="empty:hidden">
          <Joins ledger={ledger} />
        </div>
      )}
      {/* Last, just above Add / Settle (14-install-android-1). */}
      {/* While the storage-risk card shows, it carries the install line instead (DESIGN §10.45). */}
      {risk === null && (
        <div data-shift="install" data-shift-appear className="empty:hidden">
          <InstallCard />
        </div>
      )}
    </Page>
    </ShiftArea>
  )
}

// Until storage is open, or for a group this device is not in: --page only (DESIGN §10.10).
export default function Balance({ group }: { group: GroupId }) {
  const ledger = useLedger(group)
  return ledger ? <BalanceOf ledger={ledger} /> : null
}
