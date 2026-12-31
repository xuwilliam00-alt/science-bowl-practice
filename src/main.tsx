import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import Gate from './Gate'
import { DialogHost } from './dialog'
import { Boundary } from './boundary'
import { MemeHost } from './memes'
import { loadShared, startTheme } from './platform'
import './styles.css'
import './design.css'
import './v10.css'
startTheme()
// The sign-in screen shows straight away; the question bank downloads behind it and the app waits for it only if needed.
const bank = loadShared().catch(() => {
  /* each file's failure is already listed in the load report */
})
function Bank({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    void bank.then(() => setReady(true))
  }, [])
  return ready ? (
    <>{children}</>
  ) : (
    <div className="gate">
      <div className="gate-card" role="status">
        Loading questions…
      </div>
    </div>
  )
}
// No StrictMode: match timers/rooms start in effects and must run once.
createRoot(document.getElementById('root')!).render(
  <Gate>
    <Bank>
      <Boundary>
        <App />
      </Boundary>
    </Bank>
    <DialogHost />
    <MemeHost />
  </Gate>
)
