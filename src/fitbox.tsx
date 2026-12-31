import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** On wide screens, scales its content down just enough to fit in the window without scrolling. */
export function FitBox({ children }: { children: ReactNode }) {
  const out = useRef<HTMLDivElement>(null),
    inn = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const o = out.current!,
      i = inn.current!
    const fit = () => {
      o.style.zoom = '1'
      if (innerWidth < 900) return
      const room = innerHeight - (o.getBoundingClientRect().top + scrollY) - 22
      for (let k = 0, z = 1; k < 4; k++) {
        const h = o.getBoundingClientRect().height
        if (h <= room || z <= 0.6) break
        z = Math.max(0.6, (z * room) / h)
        o.style.zoom = String(z)
      }
    }
    const ro = new ResizeObserver(fit)
    ro.observe(i)
    addEventListener('resize', fit)
    fit()
    return () => {
      ro.disconnect()
      removeEventListener('resize', fit)
    }
  }, [])
  return (
    <div ref={out} className="pfit">
      <div ref={inn}>{children}</div>
    </div>
  )
}
