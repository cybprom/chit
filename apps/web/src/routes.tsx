import { lazy, Suspense, useSyncExternalStore } from 'react'
import { setDeviceName } from './ledger/device.ts'
import { useDevice } from './ledger/hooks.ts'
import { onNavigate, routeOf } from './route.ts'
import AddExpense from './screens/AddExpense.tsx'
import Balance from './screens/Balance.tsx'
import FirstRun from './screens/FirstRun.tsx'
import Groups from './screens/Groups.tsx'
import NewGroup from './screens/NewGroup.tsx'

const Specimen = lazy(() => import('./specimen/Specimen.tsx'))

// The list and create group need the first-run name; asked once, wherever the app opens.
function Named({ screen }: { screen: 'groups' | 'new-group' }) {
  const device = useDevice()
  if (device === undefined) return null
  const { name } = device
  if (name === undefined) return <FirstRun onName={setDeviceName} />
  return screen === 'groups' ? <Groups device={{ ...device, name }} /> : <NewGroup me={name} />
}

export function App() {
  const route = routeOf(useSyncExternalStore(onNavigate, () => location.pathname))
  switch (route.screen) {
    case 'groups':
    case 'new-group':
      return <Named screen={route.screen} />
    case 'group':
      return <Balance key={route.group} group={route.group} />
    case 'add-expense':
      return <AddExpense key={route.group} group={route.group} />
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
