import { useState } from 'react'

const CACHE = 'sb-offline-v1'
const supported = () => 'serviceWorker' in navigator && 'caches' in window
/** Saves the app and every question file in this browser, so practice and bot matches work without a connection. */
async function download() {
  await navigator.serviceWorker.register('./sw.js')
  await navigator.serviceWorker.ready
  const list = await fetch('./banks-manifest.json', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
  const banks: string[] = list?.files || ['bank.json'],
    ver: Record<string, string> = list?.v || {}
  const abs = (u: string) => new URL(u, location.href).href
  const page = [
    ...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
      'script[src],link[rel="stylesheet"],link[rel="modulepreload"]'
    ),
  ].map(e => ('src' in e ? e.src : e.href))
  const own = (u: string) => u.startsWith(location.origin) && !u.includes('/api/')
  const need = [
    ...new Set(
      [
        './',
        './banks-manifest.json',
        ...banks.map(f => './' + f.split('/').map(encodeURIComponent).join('/') + (ver[f] ? '?v=' + ver[f] : '')),
        ...page,
      ].map(abs)
    ),
  ].filter(u => own(u) && (list || !u.endsWith('banks-manifest.json')))
  const extra = performance
    .getEntriesByType('resource')
    .map(e => e.name)
    .filter(u => own(u) && !need.includes(u)) // fonts and other files already used: nice to have
  const c = await caches.open(CACHE)
  await c.addAll(need)
  await Promise.allSettled(extra.map(u => c.add(u)))
}
const remove = async () => {
  await caches.delete(CACHE)
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
}

export function OfflinePack() {
  const [on, setOn] = useState(() => {
      try {
        return localStorage.getItem('bl-offline') === '1'
      } catch {
        return false
      }
    }),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const run = async (next: boolean) => {
    setBusy(true)
    setErr('')
    try {
      await (next ? download() : remove())
      try {
        localStorage.setItem('bl-offline', next ? '1' : '0')
      } catch {
        /* private window */
      }
      setOn(next)
    } catch {
      setErr('Couldn’t save the files. Check your connection and free storage, then try again.')
    }
    setBusy(false)
  }
  if (!supported()) return null
  return (
    <div className="sec">
      <span className="mu lbl">Offline practice</span>
      <div className="mu" style={{ marginBottom: 8 }}>
        {on
          ? 'Saved on this device. Practice and bot matches work without a connection; AI features and team games still need one.'
          : 'Save the app and questions on this device to practice without a connection.'}
      </div>
      <button disabled={busy} onClick={() => run(!on)}>
        {busy ? 'Working…' : on ? 'Remove offline copy' : 'Download for offline use'}
      </button>
      {err && (
        <div className="bad" style={{ marginTop: 6 }}>
          {err}
        </div>
      )}
    </div>
  )
}
