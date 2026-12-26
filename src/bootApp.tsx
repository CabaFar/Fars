import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import AuthGate from './AuthGate'
import type { FarsPage } from './accessLogic'
import { applyBrand } from './brand'

export function bootApp(App: ComponentType, page: FarsPage = 'accounting'): void {
  applyBrand()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AuthGate page={page}>
        <App />
      </AuthGate>
    </StrictMode>,
  )
}
