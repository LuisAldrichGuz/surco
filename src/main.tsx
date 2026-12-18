import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/space-mono'
import './styles.css'

// userAgentData solo existe en Chromium
if ('userAgentData' in navigator) document.documentElement.classList.add('refract')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
