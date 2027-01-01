import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Latin only: Outfit has no Cyrillic (Russian text uses the system face;
// Outfit sets the digits and Latin), and DynaPuff sets only the «Petzy»
// wordmark, at 700.
import '@fontsource/outfit/latin-400.css'
import '@fontsource/outfit/latin-500.css'
import '@fontsource/outfit/latin-600.css'
import '@fontsource/outfit/latin-700.css'
import '@fontsource/dynapuff/latin-700.css'
import './styles/globals.css'
import App from './App.tsx'
import { installAntdA11y } from './utils/antdA11y'
import { installKeyboardWatch } from './utils/keyboard'
import { installEnterKey } from './utils/enterKey'
import { watchForUpdates } from './utils/swUpdate'
import { initSentry } from './utils/observability'

installAntdA11y()
installKeyboardWatch()
installEnterKey()

initSentry()
watchForUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
