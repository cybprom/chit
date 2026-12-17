import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import { App } from './routes.tsx'
import { watchInstall } from './install.ts'
import { startOneTab, useTab } from './ledger/one-tab.ts'
import { watchReconnect } from './ledger/reconnect.ts'
import Elsewhere from './screens/Elsewhere.tsx'
import { watchStorage } from './storage.ts'
import { watchFinger } from './ui/at-rest.ts'
import { watchModality } from './ui/modality.ts'

// Arial and its clones kern 1 against 1 even with tabular-nums; in fallback, kerning goes (DESIGN §8).
const markFallback = () => document.documentElement.setAttribute('data-fonts', 'fallback')
document.fonts.addEventListener('loadingerror', markFallback)
for (const face of document.fonts) face.load().catch(markFallback)

if (import.meta.env.DEV || import.meta.env.VITE_DEV_HOOK === '1') {
  import('./ledger/dev-hook.ts').then(({ devHook }) => {
    window.chit = devHook
  })
}

// The worker precaches the shell and fonts, so a cold start needs no network (ADR-0011).
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined)

// Before anything asks for storage: only the tab holding the lock opens it (ADR-0023).
startOneTab()
// Chrome offers its install prompt once, early; hold it before anything renders.
watchInstall()
watchStorage()
watchModality()
watchFinger()
watchReconnect()

// Until the lock answers, --page and nothing else (DESIGN §10.10).
function Root() {
  const tab = useTab()
  if (tab === 'waiting') return null
  return tab === 'active' ? <App /> : <Elsewhere />
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  )
}
