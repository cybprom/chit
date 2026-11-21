import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'

// Arial and its clones kern 1 against 1 even with tabular-nums; in fallback, kerning goes (DESIGN §8).
const markFallback = () => document.documentElement.setAttribute('data-fonts', 'fallback')
document.fonts.addEventListener('loadingerror', markFallback)
for (const face of document.fonts) face.load().catch(markFallback)

const Specimen = lazy(() => import('./specimen/Specimen.tsx'))

const root = document.getElementById('root')
if (root) {
  // Until the shell exists, only /specimen renders; everything else is --field (DESIGN §10.8).
  createRoot(root).render(
    <StrictMode>
      {location.pathname === '/specimen' ? (
        <Suspense fallback={null}>
          <Specimen />
        </Suspense>
      ) : null}
    </StrictMode>,
  )
}
