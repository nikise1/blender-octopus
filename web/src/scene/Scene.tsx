import { Sparkles } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { MathUtils, type Object3D, type PerspectiveCamera } from 'three'
import { IntroBlur } from './IntroBlur'
import { BACKGROUND_DURATION, BACKGROUND_START, progress } from './intro'
import { OceanSurface } from './OceanSurface'
import { Octopus, type OctopusProps } from './Octopus'

const LOOK_AT_Y = 0.9
const PANEL_MAX_PX = 560
const PANEL_VW = 0.48
const NARROW_PX = 760 // below this the panel covers the screen, so the octopus stays centred

function panelOpenShift(widthPx: number, visibleWorldWidth: number) {
  if (widthPx < NARROW_PX) return 0
  const panelPx = Math.min(PANEL_MAX_PX, widthPx * PANEL_VW)
  return -(panelPx / 2 / widthPx) * visibleWorldWidth
}

/**
 * Nudges tentacle labels apart on screen so neighbouring arms never hide each other's text, and keeps them inside
 * the viewport. The label under the pointer (or with keyboard focus) is never moved; the others make room for it.
 */
function LabelLayout() {
  const offsets = useRef(new WeakMap<HTMLElement, { x: number; y: number }>())
  useFrame((_, delta) => {
    const gap = 4
    const margin = 6
    const boxes = [...document.querySelectorAll<HTMLElement>('.tentacle-label[data-state="shown"]')].map((el) => {
      const r = el.getBoundingClientRect()
      const prev = offsets.current.get(el) ?? { x: 0, y: 0 }
      const fixed = el.matches(':hover') || el === document.activeElement
      const left = r.left - prev.x
      const dx = fixed ? prev.x : Math.max(margin - left, Math.min(0, window.innerWidth - margin - (left + r.width)))
      const dy = fixed ? prev.y : 0
      return { el, prev, fixed, left: left + dx, right: left + dx + r.width, top: r.top - prev.y, height: r.height, dx, dy }
    })
    for (let iteration = 0; iteration < 4; iteration++) {
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = boxes[i].top + boxes[i].dy <= boxes[j].top + boxes[j].dy ? [boxes[i], boxes[j]] : [boxes[j], boxes[i]]
          if (a.left >= b.right || b.left >= a.right || (a.fixed && b.fixed)) continue
          const overlap = a.top + a.dy + a.height + gap - (b.top + b.dy)
          if (overlap <= 0) continue
          if (a.fixed) b.dy += overlap
          else if (b.fixed) a.dy -= overlap
          else {
            a.dy -= overlap / 2
            b.dy += overlap / 2
          }
        }
      }
    }
    for (const box of boxes) {
      const next = box.fixed
        ? box.prev
        : { x: MathUtils.damp(box.prev.x, box.dx, 10, delta), y: MathUtils.damp(box.prev.y, box.dy, 10, delta) }
      offsets.current.set(box.el, next)
      box.el.style.translate = `${next.x.toFixed(1)}px ${next.y.toFixed(1)}px`
    }
  })
  return null
}

/**
 * The page background is CSS behind a transparent canvas. The intro starts with the canvas cleared to opaque
 * black and fades that out, so the gradient (and the sparkles) arrive after the octopus.
 */
function IntroBackground({ reducedMotion }: { reducedMotion: boolean }) {
  const sparkles = useRef<Object3D>(null)
  const time = useRef(0)
  useFrame(({ gl }, delta) => {
    time.current += delta
    const shown = reducedMotion ? 1 : progress(time.current, BACKGROUND_START, BACKGROUND_DURATION)
    gl.setClearColor(0x000000, 1 - shown * shown * (3 - 2 * shown))
    if (sparkles.current) sparkles.current.visible = shown > 0.3
  })
  return (
    <group ref={sparkles}>
      <Sparkles count={70} scale={[14, 8, 8]} position={[0, 2, -1]} size={2.2} speed={0.25} opacity={0.45} color="#c9ccff" />
    </group>
  )
}

export function Scene(props: Omit<OctopusProps, 'shiftLeft'>) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const { width, height } = useThree((s) => s.size)
  const aspect = width / height
  const portrait = aspect < 1
  const halfFov = MathUtils.degToRad(camera.fov / 2)
  // World units that must stay visible across: arm span plus labels (tighter on phones, where labels can stack).
  const fitWidth = portrait ? 6.4 : 8
  const distance = Math.max(9, fitWidth / 2 / (Math.tan(halfFov) * aspect))
  const visibleWidth = 2 * Math.tan(halfFov) * distance * aspect
  // Shallow on purpose: the water plane sits at the camera, and this pitch puts that waterline through the
  // view (about a third of the way down) so the top of the frame is above the surface and the octopus is under it.
  // NDC y of the line is tan(elevation) / tan(fov/2). A little higher on a tall screen, still on screen.
  const elevation = MathUtils.degToRad(portrait ? 9 : 7)

  useLayoutEffect(() => {
    camera.position.set(0, LOOK_AT_Y + Math.sin(elevation) * distance, Math.cos(elevation) * distance)
    camera.lookAt(0, LOOK_AT_Y, 0)
    camera.updateProjectionMatrix()
  }, [camera, distance, elevation])

  return (
    <>
      <hemisphereLight args={['#c8cbff', '#0a0820', 0.75]} />
      <directionalLight position={[3, 6, 6]} intensity={1.5} color="#eef0ff" />
      <pointLight position={[-3, 3, -3]} intensity={26} color="#9a5cff" />
      <pointLight position={[3, 1, -2]} intensity={18} color="#4f6bff" />
      <IntroBackground reducedMotion={props.reducedMotion} />
      <OceanSurface reducedMotion={props.reducedMotion} />
      <Octopus {...props} shiftLeft={props.phase === 'open' ? panelOpenShift(width, visibleWidth) : 0} />
      <LabelLayout />
      <IntroBlur enabled={!props.reducedMotion} />
    </>
  )
}
