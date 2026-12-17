import { lazy, Suspense, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { setDeviceName } from './ledger/device.ts'
import { useDevice } from './ledger/hooks.ts'
import { onNavigate, openingOf, routeOf } from './route.ts'
import AddExpense, { EditExpense } from './screens/AddExpense.tsx'
import Balance from './screens/Balance.tsx'
import CaughtUp from './screens/CaughtUp.tsx'
import Conflict from './screens/Conflict.tsx'
import CreateGroup from './screens/CreateGroup.tsx'
import ExpenseDetail from './screens/ExpenseDetail.tsx'
import FirstRun from './screens/FirstRun.tsx'
import Groups from './screens/Groups.tsx'
import History from './screens/History.tsx'
import Join from './screens/Join.tsx'
import PasteLink from './screens/PasteLink.tsx'
import People from './screens/People.tsx'
import Plan from './screens/Plan.tsx'
import PlanAudit from './screens/PlanAudit.tsx'
import Duplicate from './screens/Duplicate.tsx'
import { growRow } from './ui/motion.ts'

const Specimen = lazy(() => import('./specimen/Specimen.tsx'))
// Preview builds only: the inline test folds away in production, chunk and all (check-preview).
const Diagnostics = import.meta.env.VITE_PREVIEW === '1' ? lazy(() => import('./preview/Diagnostics.tsx')) : null

// The list and create group need the first-run name; asked once, wherever the app opens.
function Named({ screen }: { screen: 'groups' | 'new-group' }) {
  const device = useDevice()
  if (device === undefined) return null
  const { name } = device
  if (name === undefined) return <FirstRun onName={setDeviceName} />
  return screen === 'groups' ? <Groups device={device} /> : <CreateGroup me={name} />
}

// The path on screen, which the address runs ahead of while a row is about to grow.
let drawn = location.pathname
// A row's name grows into its screen's title and back, unless the phone has drawn its own
// back-swipe (DESIGN §3 Motion 5); every other change of screen cuts.
const follow = (listener: () => void) =>
  onNavigate((event) => {
    const opening = event.hasUAVisualTransition ? null : openingOf(drawn, location.pathname)
    const draw = () => {
      drawn = location.pathname
      listener()
    }
    if (opening === null || !growRow(opening, () => flushSync(draw))) draw()
  })

export function App() {
  // The hash is part of the snapshot: the invite rides in it (ADR-0021).
  const at = useSyncExternalStore(follow, () => location.pathname + location.hash)
  const route = routeOf(at.split('#')[0] ?? '')
  if (import.meta.env.VITE_PREVIEW === '1' && Diagnostics !== null && at.split('#')[0] === '/diagnostics')
    return (
      <Suspense fallback={null}>
        <Diagnostics />
      </Suspense>
    )
  switch (route.screen) {
    case 'groups':
    case 'new-group':
      return <Named screen={route.screen} />
    case 'group':
      return <Balance key={route.group} group={route.group} />
    case 'add-expense':
      return <AddExpense key={route.group} group={route.group} />
    case 'history':
      return <History key={route.group} group={route.group} />
    case 'people':
      return <People key={route.group} group={route.group} />
    case 'plan':
      return <Plan key={route.group} group={route.group} />
    case 'audit':
      return <PlanAudit key={route.group} group={route.group} />
    case 'duplicate':
      return <Duplicate key={`${route.group}/${route.claim}/${route.record}`} group={route.group} claim={route.claim} record={route.record} />
    case 'join':
      return <Join key={at} />
    case 'paste-link':
      return <PasteLink />
    case 'expense':
      return <ExpenseDetail key={`${route.group}/${route.expense}`} group={route.group} expense={route.expense} />
    case 'edit-expense':
      return <EditExpense key={`${route.group}/${route.expense}`} group={route.group} expense={route.expense} />
    case 'choose':
      return <Conflict key={`${route.group}/${route.expense}`} group={route.group} expense={route.expense} />
    case 'merged':
      return <CaughtUp key={`${route.group}/${route.expense}`} group={route.group} expense={route.expense} />
    case 'specimen':
      return (
        <Suspense fallback={null}>
          <Specimen />
        </Suspense>
      )
    case 'none':
      return null
  }
}
