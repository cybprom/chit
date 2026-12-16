import { expensePath, groupPath, planPath } from '../route.ts'
import { ChevronLeft } from './icons.tsx'
import { Link } from './Link.tsx'

// "‹ Groups": back to the list, a full 44px target (assertion 20). Above the wide breakpoint
// the breadcrumb is the way back instead (DESIGN §10.22).
export function TopBar({ href, label }: { href: string; label: string }) {
  return (
    <nav className="wide:hidden">
      <Link href={href} className="focus-ring inline-flex min-h-tap items-center gap-6 type-body text-ink-secondary">
        <ChevronLeft size={20} />
        {label}
      </Link>
    </nav>
  )
}

export type Crumb = { readonly label: string; readonly href?: string }

const TALLY: Crumb = { label: 'Tally', href: '/' }
const GROUPS: Crumb = { label: 'Groups', href: '/' }

// Every screen's trail, in one place (owner, 2026-11-25, -12-16; DESIGN §3 Width). Only the
// balance's is drawn. First run and "open somewhere else" have none; sheets have none of their own.
export const trails = {
  groups: [TALLY, { label: 'Groups' }],
  join: [TALLY, { label: 'Join' }],
  newGroup: [TALLY, GROUPS, { label: 'New group' }],
  group: (name: string): Crumb[] => [TALLY, GROUPS, { label: name }],
  addExpense: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'Add expense' }],
  history: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'History' }],
  people: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'People' }],
  pasteLink: [TALLY, GROUPS, { label: 'Invite link' }],
  duplicate: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'One payment or two?' }],
  plan: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'Settle up' }],
  audit: (group: string, name: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: 'Settle up', href: planPath(group) }, { label: 'Every position' }],
  expense: (group: string, name: string, title: string): Crumb[] => [TALLY, GROUPS, { label: name, href: groupPath(group) }, { label: title }],
  choose: (group: string, name: string, expense: string, title: string): Crumb[] => [
    TALLY,
    GROUPS,
    { label: name, href: groupPath(group) },
    { label: title, href: expensePath(group, expense) },
    { label: 'Choose a version' },
  ],
  editExpense: (group: string, name: string, expense: string, title: string): Crumb[] => [
    TALLY,
    GROUPS,
    { label: name, href: groupPath(group) },
    { label: title, href: expensePath(group, expense) },
    { label: 'Edit' },
  ],
} satisfies Record<string, Crumb[] | ((...args: string[]) => Crumb[])>

// The top bar above the wide breakpoint (12-wide-balance-laptop): the trail on --page with a
// --line rule under it, across the window. Its 17/600 wordmark and 15/600 last crumb are not
// roles; the card title (16/600) is the nearest, the links take the back link's body role.
// Height is a 44px target plus 10 above and below; the edge is the screen edge (DESIGN §3).
export function Breadcrumb({ trail }: { trail: readonly Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="hidden shrink-0 border-b border-line px-20 py-10 wide:block">
      <ol className="flex min-h-tap min-w-0 items-center gap-10">
        {trail.map((crumb, i) => {
          const last = i === trail.length - 1
          const look = i === 0 || last ? 'type-card-title text-ink' : 'type-body text-ink-secondary'
          return (
            <li key={crumb.label + String(i)} className="flex min-w-0 items-center gap-10">
              {i > 0 && (
                <span aria-hidden="true" className="type-body text-placeholder">
                  /
                </span>
              )}
              {last || crumb.href === undefined ? (
                <span aria-current={last ? 'page' : undefined} className={`truncate ${look}`}>
                  {crumb.label}
                </span>
              ) : (
                <Link href={crumb.href} className={`focus-ring inline-flex min-h-tap min-w-tap items-center justify-center ${look}`}>
                  <span className="min-w-0 truncate">{crumb.label}</span>
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

// A form's top bar (03-create-group-*): Cancel on the left, the title centred. The frame's
// second "Cancel" is an invisible spacer and is not built (DESIGN §9); the empty third
// column keeps the title centred. The frame's 16/600 title is the card title role. Forms
// keep it above the wide breakpoint too.
export function CancelBar({ title, onCancel }: { title: string; onCancel: () => void }) {
  return (
    <header className="grid grid-cols-3 items-center">
      <button type="button" onClick={onCancel} className="focus-ring min-h-tap min-w-tap justify-self-start text-left type-body text-ink-secondary">
        Cancel
      </button>
      <h1 className="justify-self-center whitespace-nowrap type-card-title text-ink">{title}</h1>
    </header>
  )
}
