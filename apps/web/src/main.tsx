import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'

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
