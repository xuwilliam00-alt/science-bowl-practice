import { useEffect, useState, type ReactNode } from 'react'
import { GATE } from './gateHash'
import { API, checkAccessCode, getCode, getGuestUntil, loseCode, setCode, setGuestUntil } from './platform'
import { recover, signIn, useUser } from './account'

const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
async function checkLocalHash(pw: string) {
  if (!GATE.hash) return false
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: b64(GATE.salt), iterations: GATE.iter, hash: 'SHA-256' },
    k,
    256
  )
  return btoa(String.fromCharCode(...new Uint8Array(bits))) === GATE.hash
}
const ss = {
  get: () => {
    try {
      return sessionStorage.getItem('bl-ok')
    } catch {
      return null
    }
  },
  set: () => {
    try {
      sessionStorage.setItem('bl-ok', '1')
    } catch {
      /* ignore */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem('bl-ok')
    } catch {
      /* ignore */
    }
  },
}

/** Is the code saved for this tab still good? A guest code stops working when its hours run out. */
function savedAccessOk() {
  if (ss.get() !== '1' || !getCode()) return false
  const until = getGuestUntil()
  if (until && until <= Date.now()) {
    setCode('')
    setGuestUntil(null)
    ss.clear()
    return false
  }
  return true
}

/** Two-step Gate:
 *  Step 1: Enter the site access code (validated against local GATE hash and/or Cloudflare Worker ACCESS_CODE).
 *  Step 2: Sign in or create an account (or continue without an account).
 */
export default function Gate({ children }: { children: ReactNode }) {
  const user = useUser()
  // with no password set and no server there is nothing to check against, so there is no password screen
  const [siteOk, setSiteOk] = useState(() => (!GATE.hash && !API) || savedAccessOk())
  const [guest, setGuest] = useState(false)
  const [sitePw, setSitePw] = useState('')
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login')
  const [rc, setRc] = useState('')
  const [u, setU] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [fails, setFails] = useState(0)
  const [wait, setWait] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  // Back to the access screen when a guest code's time runs out, or when the server stops accepting the saved code (revoked, changed).
  useEffect(() => {
    if (!siteOk) return
    const lock = (msg: string) => {
      setCode('')
      setGuestUntil(null)
      ss.clear()
      setGuest(false)
      setSitePw('')
      setSiteOk(false)
      setErr(msg)
    }
    let t: ReturnType<typeof setTimeout> | undefined,
      dead = false
    // Guests check in every minute, and once more when time is up, so time a moderator adds takes effect without signing in again.
    const check = async () => {
      let until = getGuestUntil()
      if (!until || dead) return
      try {
        const r = await checkAccessCode(getCode() || '')
        if (dead) return
        if (r.ok && r.until) {
          until = r.until
          setGuestUntil(until)
        }
      } catch {
        /* offline: keep the time we have */
      }
      const ms = until - Date.now()
      if (ms <= 0) return lock('Your guest access has ended. Enter an access code to continue.')
      t = setTimeout(check, Math.min(ms, 60000))
    }
    void check()
    const lost = () => lock('That access code no longer works. Enter an access code to continue.')
    window.addEventListener('bl-code-lost', lost)
    return () => {
      dead = true
      if (t) clearTimeout(t)
      window.removeEventListener('bl-code-lost', lost)
    }
  }, [siteOk])

  // A copy with no password and no server has nothing to check against, so it opens straight away.
  if (!GATE.hash && !API) return <>{children}</>

  // Step 1: Always require the access code first before showing the sign-in screen
  if (!siteOk) {
    const submitSite = async (e: React.FormEvent) => {
      e.preventDefault()
      if (busy || wait > 0 || !sitePw.trim()) return
      setBusy(true)
      setErr('')
      let good = false,
        until: number | undefined
      try {
        if (GATE.hash) {
          good = await checkLocalHash(sitePw)
        }
        if (!good && API) {
          const r = await checkAccessCode(sitePw) // the main code, or a guest code a moderator made
          good = r.ok
          until = r.until
        }
      } catch (x: any) {
        setErr(
          /^This server/.test(x?.message)
            ? x.message
            : 'Could not verify access code. Check your connection or HTTPS address.'
        )
        setBusy(false)
        return
      }
      setBusy(false)
      if (good) {
        setCode(sitePw)
        setGuestUntil(until ?? null)
        ss.set()
        setSiteOk(true)
        setErr('')
      } else {
        const f = fails + 1
        setFails(f)
        setSitePw('')
        setErr('Incorrect access code. Please try again.')
        if (f >= 3) setWait(Math.min(60, 5 * 2 ** (f - 3)))
      }
    }

    return (
      <div className="gate">
        <form className="gate-card" onSubmit={submitSite}>
          <svg
            width="40"
            height="40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="10.5" width="16" height="10" rx="2" />
            <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
          </svg>
          <h1>Science Bowl Practice</h1>
          <div className="mu">buzzer trainer</div>
          <div className="mu">Private access. Enter the access code (or a guest code) to reach the sign-in screen.</div>
          <input
            type="password"
            autoFocus
            autoComplete="off"
            placeholder="Access code"
            value={sitePw}
            onChange={e => {
              setSitePw(e.target.value)
              setErr('')
            }}
            aria-label="Access code"
          />
          <button className="p" type="submit" disabled={busy || wait > 0 || !sitePw.trim()}>
            {busy ? 'Checking…' : wait > 0 ? `Try again in ${wait}s` : 'Continue'}
          </button>
          <div className="gate-err" role="alert">
            {err}
          </div>
          <div className="mu gate-foot">Need an access code? Contact the site administrator.</div>
        </form>
      </div>
    )
  }

  // Step 2: Once access code is verified, show the app if signed in or guest; otherwise show Sign In / Create Account
  if (user || guest) return <>{children}</>

  const submitAcct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !u.trim() || !pw) return
    if (mode !== 'login' && pw !== pw2) return setErr('The two passwords don’t match.')
    setBusy(true)
    setErr('')
    try {
      if (mode === 'recover') await recover(u, rc, pw)
      else await signIn(mode, u, pw)
    } catch (x: any) {
      if (/wrong site password/i.test(x.message || '')) {
        loseCode()
        ss.clear()
        setSiteOk(false)
        setSitePw('')
      }
      setErr(x.message || 'Authentication failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={submitAcct}>
        <svg
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c1.8-4 14.2-4 16 0" />
        </svg>
        <h1>Science Bowl Practice</h1>
        <div className="mu">
          {mode === 'login'
            ? 'Sign in to load your ratings and progress.'
            : mode === 'register'
              ? 'Create an account to save your ratings and stats.'
              : 'Enter your recovery code and choose a new password.'}
        </div>
        <div className="row">
          <button
            type="button"
            className={mode === 'login' ? 'p' : ''}
            onClick={() => {
              setMode('login')
              setErr('')
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'p' : ''}
            onClick={() => {
              setMode('register')
              setErr('')
            }}
          >
            Create account
          </button>
        </div>
        <input
          type="text"
          autoFocus
          autoComplete="username"
          autoCapitalize="none"
          maxLength={20}
          placeholder="Username"
          value={u}
          onChange={e => {
            setU(e.target.value)
            setErr('')
          }}
          aria-label="Username"
        />
        {mode === 'recover' && (
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            placeholder="Recovery code"
            value={rc}
            onChange={e => {
              setRc(e.target.value)
              setErr('')
            }}
            aria-label="Recovery code"
          />
        )}
        <input
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder={mode === 'recover' ? 'New password' : 'Password'}
          value={pw}
          onChange={e => {
            setPw(e.target.value)
            setErr('')
          }}
          aria-label="Password"
        />
        {mode !== 'login' && (
          <input
            type="password"
            autoComplete="new-password"
            placeholder="Repeat password"
            value={pw2}
            onChange={e => {
              setPw2(e.target.value)
              setErr('')
            }}
            aria-label="Repeat password"
          />
        )}
        <button className="p" type="submit" disabled={busy || !u.trim() || !pw}>
          {busy
            ? 'Please wait…'
            : mode === 'login'
              ? 'Sign in'
              : mode === 'register'
                ? 'Create account'
                : 'Set new password'}
        </button>
        <div className="gate-err" role="alert">
          {err}
        </div>
        <div className="gate-foot" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="mu">
            {mode === 'login'
              ? `Usernames are 3–20 letters, numbers, or underscores.`
              : mode === 'register'
                ? 'Choose a password you will remember.'
                : 'No code? A moderator can reset your password.'}
          </div>
          {API && mode === 'login' && (
            <button
              type="button"
              onClick={() => {
                setMode('recover')
                setPw('')
                setPw2('')
                setErr('')
              }}
              style={{ fontSize: 13 }}
            >
              Forgot your password?
            </button>
          )}
          <button type="button" onClick={() => setGuest(true)} style={{ fontSize: 13 }}>
            Continue without an account{API ? ' (no AI features)' : ''}
          </button>
        </div>
      </form>
    </div>
  )
}
