import { useEffect, useState } from 'react'
import type { Lang } from '../lib/data'
import { isCoarseLook } from '../lib/gaze'

const LABEL: Record<Lang, string> = {
  en: 'Tilt or rotate your phone to look around',
  es: 'Inclina o gira el teléfono para mirar alrededor',
}

/** Same pointer test as orientation gaze, including live changes (a mouse plugged into a tablet). */
function useCoarseLook(): boolean {
  const [coarse, setCoarse] = useState(isCoarseLook)
  useEffect(() => {
    const queries = [
      window.matchMedia('(hover: hover) and (pointer: fine)'),
      window.matchMedia('(pointer: coarse)'),
      window.matchMedia('(hover: none)'),
    ]
    const apply = () => setCoarse(isCoarseLook())
    apply()
    for (const query of queries) query.addEventListener('change', apply)
    return () => {
      for (const query of queries) query.removeEventListener('change', apply)
    }
  }, [])
  return coarse
}

/** Small overlay on touch screens: tilt or rotate the phone to look around. Hidden on a fine pointer. */
export function RotateHint({ lang }: { lang: Lang }) {
  const coarse = useCoarseLook()
  if (!coarse) return null

  return (
    <div className="rotate-hint" role="img" aria-label={LABEL[lang]}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 22.5A15 15 0 0 1 33.2 9.2" />
          <path d="M28.4 8.2 34.2 8.6 31.2 14" />
          <g transform="translate(24 29) rotate(-24)">
            <rect x="-6" y="-11" width="12" height="22" rx="2.2" />
            <path d="M-2.3 6.6h4.6" />
          </g>
        </g>
      </svg>
    </div>
  )
}
