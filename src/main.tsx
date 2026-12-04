import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { migrateLocalStorage } from './utils/migrateLocalStorage'

migrateLocalStorage()

// Alle Styles der Extension sind per PostCSS auf .boards-app begrenzt
// (siehe vite.config.ts), damit ChurchTools selbst unberührt bleibt.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="boards-app">
      <App />
    </div>
  </StrictMode>,
)
