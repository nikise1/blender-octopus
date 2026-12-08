import { Loader } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Vector2 } from 'three'
import { data, isLang, resolvePath, t, type Lang, type MenuItem } from './lib/data'
import { useOrientationGaze } from './lib/gaze'
import { MAX_PITCH, MAX_YAW, MENU_ARMS, type Phase } from './scene/Octopus'
import { labelDelay } from './scene/intro'
import { Scene } from './scene/Scene'
import { TentacleLabel, type LabelState } from './scene/TentacleLabel'
import { ContentPanel } from './ui/ContentPanel'
import { RotateHint } from './ui/RotateHint'

function preferredLang(): Lang {
  const saved = document.cookie.match(/(?:^|; )lang=(\w+)/)?.[1]
  if (isLang(saved)) return saved
  return navigator.language.startsWith('es') ? 'es' : 'en'
}

function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const onChange = () => setReduced(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** Pointer position in normalised device coordinates, tracked on the window so labels and the panel don't block it. */
function usePointer() {
  const pointer = useRef({ ndc: new Vector2(), active: false })
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
      pointer.current.active = true
    }
    const onLeave = () => {
      pointer.current.active = false
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerdown', onMove)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onMove)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [])
  return pointer
}

export default function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const { lang, ids, chain } = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean)
    const lang = isLang(segments[0]) ? segments[0] : null
    const ids = lang ? segments.slice(1) : []
    return { lang, ids, chain: resolvePath(ids) }
  }, [location.pathname])

  const reducedMotion = usePrefersReducedMotion()
  const pointer = usePointer()
  const gaze = useOrientationGaze(MAX_YAW, MAX_PITCH)
  const hovered = useRef<number | null>(null)
  const [eating, setEating] = useState<number | null>(null)
  const [gulped, setGulped] = useState(false)
  // The panel keeps showing the last opened item while it slides out.
  const [shownChain, setShownChain] = useState<MenuItem[]>([])
  if (chain?.length && chain !== shownChain) setShownChain(chain)

  const phase: Phase = eating !== null ? 'eating' : chain?.length ? 'open' : 'idle'
  const go = useCallback((path: string[], to: Lang = lang ?? 'en') => navigate(`/${[to, ...path].join('/')}`), [lang, navigate])

  useEffect(() => {
    if (!lang) navigate(`/${preferredLang()}${location.pathname === '/' ? '' : location.pathname}`, { replace: true })
    else if (!chain) navigate(`/${lang}`, { replace: true })
  }, [lang, chain, location.pathname, navigate])

  useEffect(() => {
    if (!lang) return
    document.documentElement.lang = lang
    document.cookie = `lang=${lang}; path=/; max-age=31536000; samesite=lax`
  }, [lang])

  const back = useCallback(() => go(ids.slice(0, -1)), [go, ids])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase === 'open') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, back])

  const select = (arm: number) => {
    if (phase !== 'idle') return
    hovered.current = null
    if (reducedMotion) {
      go([data.menu[arm].id])
      return
    }
    setGulped(false)
    setEating(arm)
  }

  const onEaten = () => {
    if (eating === null) return
    go([data.menu[eating].id])
    setEating(null)
  }

  const labelState = (arm: number): LabelState => {
    if (phase === 'open') return 'hidden'
    if (phase === 'eating') return arm === eating ? (gulped ? 'eaten' : 'shown') : 'hidden'
    return 'shown'
  }

  if (!lang || !chain) return null

  return (
    <>
      <Canvas
        className="stage"
        dpr={[1, 2]}
        camera={{ fov: 35, near: 0.1, far: 100, position: [0, 2.9, 10] }}
        gl={{ alpha: true, antialias: true }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 1)}
        fallback={<FallbackNav lang={lang} />}
      >
        <Suspense fallback={null}>
          <Scene
            phase={phase}
            eating={eating}
            hovered={hovered}
            pointer={pointer}
            gaze={gaze}
            reducedMotion={reducedMotion}
            onGulp={() => setGulped(true)}
            onEaten={onEaten}
            renderLabel={(arm) =>
              arm < MENU_ARMS && (
                <TentacleLabel
                  text={t(data.menu[arm].title, lang)}
                  state={labelState(arm)}
                  introDelay={reducedMotion ? 0 : labelDelay(arm)}
                  onSelect={() => select(arm)}
                  onHover={(on) => {
                    if (on) hovered.current = arm
                    else if (hovered.current === arm) hovered.current = null
                  }}
                />
              )
            }
          />
        </Suspense>
      </Canvas>
      <Loader />
      <RotateHint lang={lang} />
      <ContentPanel
        chain={shownChain}
        lang={lang}
        open={phase === 'open'}
        onOpen={(path) => go(path)}
        onBack={back}
        onLang={(next) => go([], next)}
      />
    </>
  )
}

/** Shown instead of the 3D scene when WebGL isn't available. */
function FallbackNav({ lang }: { lang: Lang }) {
  return (
    <nav className="fallback-nav">
      <ul>
        {data.menu.map((item) => (
          <li key={item.id}>
            <Link to={`/${lang}/${item.id}`}>{t(item.title, lang)}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
