import { lazy, StrictMode, Suspense, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import Balance from './screens/Balance.tsx'

// Arial and its clones kern 1 against 1 even with tabular-nums; in fallback, kerning goes (DESIGN §8).
const markFallback = () => document.documentElement.setAttribute('data-fonts', 'fallback')
document.fonts.addEventListener('loadingerror', markFallback)
for (const face of document.fonts) face.load().catch(markFallback)

if (import.meta.env.DEV || import.meta.env.VITE_DEV_HOOK === '1') {
  import('./ledger/dev-hook.ts').then(({ devHook }) => {
    window.tally = devHook
  })
}

const Specimen = lazy(() => import('./specimen/Specimen.tsx'))

const onPath = (listener: () => void) => {
  addEventListener('popstate', listener)
  return () => removeEventListener('popstate', listener)
}

// Until the shell's router exists: /specimen and /g/<group>; anything else is --field (DESIGN §10.8).
function App() {
  const path = useSyncExternalStore(onPath, () => location.pathname)
  const group = /^\/g\/([^/]+)$/.exec(path)?.[1]
  if (group !== undefined) return <Balance key={group} group={group} />
  if (path === '/specimen') {
    return (
      <Suspense fallback={null}>
        <Specimen />
      </Suspense>
    )
  }
  return null
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
