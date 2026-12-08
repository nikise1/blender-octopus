import { Sparkles, useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { MathUtils, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { IntroBlur } from './IntroBlur'
import { BACKGROUND_DURATION, BACKGROUND_START, CAMERA_END, CAMERA_START, CAMERA_TIP_ARM, progress } from './intro'
import { OceanSurface } from './OceanSurface'
import { MODEL_URL, Octopus, type OctopusProps } from './Octopus'

const LOOK_AT_Y = 0.9
const PANEL_MAX_PX = 560
const PANEL_VW = 0.48
const NARROW_PX = 760 // below this the panel covers the screen, so the octopus stays centred
// Intro close-up: how far the camera starts from the tentacle tip (centred in view) and how far round to its side.
const CAMERA_START_DISTANCE = 1.3
const CAMERA_START_YAW = MathUtils.degToRad(40)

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

/**
 * Places the camera on its resting view, looking at the octopus from `distance` and `elevation`. During the intro it
 * starts close on a tentacle tip, from off to the right, and once the tip appears pulls back to that view as the octopus comes in.
 */
function IntroCamera({ distance, elevation, reducedMotion }: { distance: number; elevation: number; reducedMotion: boolean }) {
  const camera = useThree((s) => s.camera)
  const { scene } = useGLTF(MODEL_URL)
  const restTarget = useMemo(() => new Vector3(0, LOOK_AT_Y, 0), [])
  const tip = useMemo(() => scene.getObjectByName(`Tip_${CAMERA_TIP_ARM}`), [scene])
  const startTarget = useMemo(() => new Vector3(), [])
  const time = useRef(reducedMotion ? CAMERA_END : 0)
  const target = useMemo(() => new Vector3(), [])
  const offset = useMemo(() => new Vector3(), [])

  const place = useCallback(() => {
    // Follow the posed tip (last frame's) while holding on it, then keep that point for the pull-back.
    if (time.current <= CAMERA_START) {
      if (tip) tip.getWorldPosition(startTarget)
      else startTarget.copy(restTarget)
    }
    const x = progress(time.current, CAMERA_START, CAMERA_END - CAMERA_START)
    const e = x * x * x * (x * (x * 6 - 15) + 10)
    target.lerpVectors(startTarget, restTarget, e)
    // Zoom out geometrically, so the pull-back feels even from close up to far away.
    const d = CAMERA_START_DISTANCE * (distance / CAMERA_START_DISTANCE) ** e
    offset.set(0, Math.sin(elevation) * d, Math.cos(elevation) * d).applyAxisAngle(camera.up, CAMERA_START_YAW * (1 - e))
    camera.position.copy(target).add(offset)
    camera.lookAt(target)
  }, [camera, distance, elevation, tip, startTarget, restTarget, target, offset])

  useLayoutEffect(() => {
    scene.updateWorldMatrix(true, true)
    place()
    camera.updateProjectionMatrix()
  }, [camera, scene, place])

  // Before the octopus poses its rig (priority -1), which aims the eyes and labels from the camera.
  useFrame((_, delta) => {
    if (time.current >= CAMERA_END) return
    time.current += Math.min(delta, 1 / 20)
    place()
  }, -2)
  return null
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
  // The water plane is at the camera, so this pitch is where the waterline lands. NDC y of that line is
  // tan(elevation) / tan(fov/2): 15.5° puts it just under the top of the frame, with a strip of air above it.
  const elevation = MathUtils.degToRad(portrait ? 16 : 15.5)

  return (
    <>
      <hemisphereLight args={['#c8cbff', '#0a0820', 0.75]} />
      <directionalLight position={[3, 6, 6]} intensity={1.5} color="#eef0ff" />
      <pointLight position={[-3, 3, -3]} intensity={26} color="#9a5cff" />
      <pointLight position={[3, 1, -2]} intensity={18} color="#4f6bff" />
      <IntroCamera distance={distance} elevation={elevation} reducedMotion={props.reducedMotion} />
      <IntroBackground reducedMotion={props.reducedMotion} />
      <OceanSurface reducedMotion={props.reducedMotion} />
      <Octopus {...props} shiftLeft={props.phase === 'open' ? panelOpenShift(width, visibleWidth) : 0} />
      <LabelLayout />
      <IntroBlur enabled={!props.reducedMotion} />
    </>
  )
}
