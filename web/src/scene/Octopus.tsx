import { useGLTF } from '@react-three/drei'
import { createPortal, useFrame } from '@react-three/fiber'
import { Fragment, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import {
  BufferAttribute,
  Color,
  CubicBezierCurve3,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  Plane,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
  type Bone,
  type Material,
  type SkinnedMesh,
} from 'three'
import { solveCCD } from '../lib/ik'
import { ARM_DURATION, HEAD_DURATION, HEAD_START, INTRO_END, armStart, progress } from './intro'

export const MODEL_URL = '/models/octopus.glb'
export const MENU_ARMS = 7
const N_ARMS = 8
const BONES_PER_ARM = 10
const EAT_REACH = 0.9 // seconds for the tentacle to carry the item to the mouth
const EAT_GULP = 0.45 // seconds of gulping before the content opens
const HEAD_GROUP = 8 // fade group for the head and mantle; arms are groups 0-7
const MAX_YAW = 0.5 // radians the body turns towards a pointer at the screen edge
const MAX_PITCH = 0.2
// Arm roots undo most of the body's turn, so the tentacles (and the labels they hold) stay roughly in place.
const ROOT_COUNTER = 0.85

export type Phase = 'idle' | 'eating' | 'open'

export interface OctopusProps {
  phase: Phase
  eating: number | null
  hovered: RefObject<number | null>
  pointer: RefObject<{ ndc: Vector2; active: boolean }>
  reducedMotion: boolean
  shiftLeft: number
  onGulp: () => void
  onEaten: () => void
  renderLabel: (arm: number) => ReactNode
}

interface Arm {
  bones: Bone[]
  rest: Quaternion[]
  shown: Quaternion[]
  axes: [Vector3, Vector3][]
  tip: Object3D
  length: number
  phase: number
  /** Current offset of the tip towards the pointer, held still during a rollover. */
  pull: Vector3
  /** 0..1: how close the pointer is. Calms the idle sway so a nearby label settles instead of wandering off. */
  calm: number
}

interface Rig {
  arms: Arm[]
  head: Bone
  headRest: Quaternion
  eyes: { node: Object3D; rest: Quaternion; shown: Quaternion; scaleY: number }[]
  mouth: Object3D
  body: SkinnedMesh
  gulp: number
  breathe: number
  /** Intro progress per fade group (arms 0-7, then the head), read by the skin shader. */
  fade: { value: number[] }
  eyeFades: { value: number }[]
}

interface RestPose {
  quaternion: Quaternion
  scale: Vector3
}

/**
 * The glTF scene is cached and shared, and every frame mutates its nodes. Remounting (hot reload, StrictMode)
 * must not mistake an animated pose for the rest pose, so the original transform is recorded once on the node.
 */
function restPose(node: Object3D): RestPose {
  node.userData.restPose ??= { quaternion: node.quaternion.clone(), scale: node.scale.clone() }
  const rest = node.userData.restPose as RestPose
  node.quaternion.copy(rest.quaternion)
  node.scale.copy(rest.scale)
  return rest
}

/**
 * Tags every skin vertex with the arm it belongs to (from its strongest bone) and how far along that arm it is,
 * so the intro can brighten each tentacle from root to tip.
 */
function addFadeAttributes(body: SkinnedMesh) {
  const geometry = body.geometry
  if (geometry.getAttribute('fadeGroup')) return
  const joints = geometry.getAttribute('skinIndex')
  const weights = geometry.getAttribute('skinWeight')
  const bones = body.skeleton.bones.map((bone) => {
    const match = /^T(\d)_(\d\d)$/.exec(bone.name)
    return match ? { group: Number(match[1]), along: (Number(match[2]) + 0.5) / BONES_PER_ARM } : { group: HEAD_GROUP, along: 0 }
  })
  const group = new Float32Array(joints.count)
  const along = new Float32Array(joints.count)
  for (let v = 0; v < joints.count; v++) {
    let best = 0
    for (let c = 1; c < 4; c++) if (weights.getComponent(v, c) > weights.getComponent(v, best)) best = c
    const bone = bones[joints.getComponent(v, best)]
    group[v] = bone.group
    along[v] = bone.along
  }
  geometry.setAttribute('fadeGroup', new BufferAttribute(group, 1))
  geometry.setAttribute('fadeAlong', new BufferAttribute(along, 1))
}

/** Multiplies the final colour by a per-vertex intro fade, so parts emerge from the black start screen. */
function skinFadeShader(material: Material, fade: { value: number[] }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFade = fade
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float fadeGroup;
attribute float fadeAlong;
uniform float uFade[${HEAD_GROUP + 1}];
varying float vFade;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  int g = int(fadeGroup + 0.5);
  float p = uFade[g];
  // Arms brighten as a front that travels from root to tip; the head fades as a whole.
  vFade = g == ${HEAD_GROUP} ? p : clamp((p * 1.35 - fadeAlong) / 0.35, 0.0, 1.0);
}`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= vFade;')
  }
}

function createSkin() {
  const fade = { value: new Array<number>(HEAD_GROUP + 1).fill(0) }
  const material = new MeshPhysicalMaterial({
    color: new Color('#4c3790'),
    roughness: 0.5,
    sheen: 1,
    sheenColor: new Color('#a9a2ff'),
    sheenRoughness: 0.35,
    clearcoat: 0.25,
    clearcoatRoughness: 0.6,
    emissive: new Color('#0b0828'),
  })
  skinFadeShader(material, fade)
  return { material, fade }
}

function eyeFadeShader(material: Material) {
  // Eye materials belong to the cached glTF and are compiled once, so the uniform must outlive remounts.
  const fade = (material.userData.introFade ??= { value: 0 }) as { value: number }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeadFade = fade
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHeadFade;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= uHeadFade;')
  }
  return fade
}

function buildRig(scene: Object3D): Rig {
  const get = <T extends Object3D>(name: string) => {
    const node = scene.getObjectByName(name)
    if (!node) throw new Error(`${MODEL_URL} has no node called ${name}`)
    return node as T
  }
  const arms = Array.from({ length: N_ARMS }, (_, i): Arm => {
    const bones = Array.from({ length: BONES_PER_ARM }, (_, k) => get<Bone>(`T${i}_${String(k).padStart(2, '0')}`))
    const rest = bones.map((b) => restPose(b).quaternion)
    const tip = get(`Tip_${i}`)
    const children = [...bones.slice(1), tip]
    // Two bend axes per bone, both perpendicular to the bone, for the idle sway.
    const axes = children.map((child): [Vector3, Vector3] => {
      const dir = child.position.clone().normalize()
      const ref = Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
      const a = new Vector3().crossVectors(dir, ref).normalize()
      return [a, new Vector3().crossVectors(dir, a).normalize()]
    })
    return {
      bones,
      rest,
      shown: rest.map((q) => q.clone()),
      axes,
      tip,
      length: children.reduce((sum, child) => sum + child.position.length(), 0),
      phase: i * 1.7,
      pull: new Vector3(),
      calm: 0,
    }
  })

  const body = get<SkinnedMesh>('Octopus_Body')
  body.frustumCulled = false // skinned arms move well outside the rest-pose bounds
  addFadeAttributes(body)
  // Created once per cached glTF: React may build the rig twice (StrictMode), and both must drive the same material.
  body.userData.introSkin ??= createSkin()
  const { material, fade } = body.userData.introSkin as ReturnType<typeof createSkin>
  body.material = material
  const morphs = body.morphTargetDictionary ?? {}
  const head = get<Bone>('Head')
  const eyes = ['Eye_L', 'Eye_R'].map((name) => {
    const node = get(name)
    const rest = restPose(node)
    // Mesh quantization bakes a scale into the eye nodes, so blinking scales relative to it.
    return { node, rest: rest.quaternion, shown: rest.quaternion.clone(), scaleY: rest.scale.y }
  })
  const eyeMaterials = new Set<Material>()
  for (const eye of eyes) {
    eye.node.traverse((o) => {
      if (o instanceof Mesh) for (const m of [o.material].flat()) eyeMaterials.add(m)
    })
  }
  const eyeFades = [...eyeMaterials].map(eyeFadeShader)
  return {
    arms,
    head,
    headRest: restPose(head).quaternion,
    eyes,
    mouth: get('Mouth'),
    body,
    gulp: morphs.Gulp ?? -1,
    breathe: morphs.Breathe ?? -1,
    fade,
    eyeFades,
  }
}

const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)
const IDENTITY = new Quaternion()
const rootCounter = new Quaternion()
const toCam = new Vector3()
const pitchQ = new Quaternion()
const tmpQ = new Quaternion()
const tmpQ2 = new Quaternion()
const tmpV = new Vector3()
const restTip = new Vector3()
const target = new Vector3()
const mouse = new Vector3()
const camDir = new Vector3()
const headPos = new Vector3()
const mouthPos = new Vector3()
const rootPos = new Vector3()
const ndc = new Vector3()
const plane = new Plane()
const raycaster = new Raycaster()
const arc = new CubicBezierCurve3(new Vector3(), new Vector3(), new Vector3(), new Vector3())

const damp = (from: number, to: number, rate: number, dt: number) => MathUtils.lerp(from, to, 1 - Math.exp(-rate * dt))
const smooth = (x: number) => x * x * (3 - 2 * x)

export function Octopus(props: OctopusProps) {
  const { scene } = useGLTF(MODEL_URL)
  const rig = useMemo(() => buildRig(scene), [scene])
  const group = useRef<Object3D>(null)
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const anim = useRef({
    time: 0,
    eatT: 0,
    eatArm: -1,
    gulped: false,
    done: false,
    blinkAt: 3,
    heldArm: -1,
    heldTip: new Vector3(),
    yaw: 0,
    pitch: 0,
  })

  // Negative priority: the rig is posed before drei's <Html> labels read the tip positions this frame.
  useFrame((state, delta) => {
    const p = latest.current
    const a = anim.current
    const dt = Math.min(delta, 1 / 20)
    const { camera } = state
    a.time += dt
    const t = a.time
    const sway = p.reducedMotion ? 0 : 1
    const { ndc: pointerNdc, active } = p.pointer.current
    const aspect = state.size.width / state.size.height
    raycaster.setFromCamera(pointerNdc, camera)
    camera.getWorldDirection(camDir)

    // Intro: tentacles brighten one by one, then the head (see intro.ts). Reduced motion starts fully visible.
    const introTime = p.reducedMotion ? INTRO_END : t
    for (let g = 0; g < N_ARMS; g++) rig.fade.value[g] = progress(introTime, armStart(g), ARM_DURATION)
    const headFade = smooth(progress(introTime, HEAD_START, HEAD_DURATION))
    rig.fade.value[HEAD_GROUP] = headFade
    for (const f of rig.eyeFades) f.value = headFade

    if (group.current) group.current.position.x = damp(group.current.position.x, p.shiftLeft, 3.5, dt)

    // Eat sequence bookkeeping: capture where the chosen tip starts, then run the clock.
    if (p.eating !== null && a.eatArm !== p.eating) {
      a.eatArm = p.eating
      a.eatT = 0
      a.gulped = false
      a.done = false
      rig.arms[p.eating].tip.getWorldPosition(arc.v0)
    } else if (p.eating === null) {
      a.eatArm = -1
    }
    const eating = a.eatArm >= 0
    if (eating) a.eatT += dt
    if (eating && !a.gulped && a.eatT >= EAT_REACH) {
      a.gulped = true
      p.onGulp()
    }
    if (eating && !a.done && a.eatT >= EAT_REACH + EAT_GULP) {
      a.done = true
      p.onEaten()
    }
    const gulp = eating ? Math.max(0, Math.sin((Math.PI * (a.eatT - EAT_REACH)) / EAT_GULP)) : 0

    // During a rollover the hovered label stays exactly where it is, so it can't slip out from under the cursor.
    const rollover = eating ? -1 : (p.hovered.current ?? -1)
    if (rollover !== a.heldArm) {
      a.heldArm = rollover
      if (rollover >= 0) rig.arms[rollover].tip.getWorldPosition(a.heldTip)
    }

    // The body turns towards the pointer. The head bone carries the mantle and eyes; the arm roots counter-rotate
    // most of that turn, so the labels don't swing away from the pointer when the body follows it.
    const head = rig.head
    a.yaw = damp(a.yaw, active ? pointerNdc.x * MAX_YAW : 0, 3, dt)
    a.pitch = damp(a.pitch, active ? -pointerNdc.y * MAX_PITCH : 0, 3, dt)
    head.parent!.getWorldQuaternion(tmpQ2)
    tmpQ.setFromAxisAngle(UP, a.yaw).multiply(pitchQ.setFromAxisAngle(RIGHT, a.pitch + gulp * 0.12))
    tmpQ.premultiply(pitchQ.copy(tmpQ2).invert()).multiply(tmpQ2)
    head.quaternion.copy(rig.headRest).premultiply(tmpQ)
    rootCounter.copy(rig.headRest).invert().multiply(pitchQ.copy(tmpQ).invert()).multiply(rig.headRest)
    rootCounter.slerp(IDENTITY, 1 - ROOT_COUNTER)

    // Start every arm from its rest pose plus a travelling wave, then let IK pull it towards a target.
    for (const arm of rig.arms) {
      arm.bones.forEach((bone, k) => {
        if (k === 0) bone.quaternion.copy(rootCounter).multiply(arm.rest[0])
        else bone.quaternion.copy(arm.rest[k])
        const amp = sway * (1 - 0.8 * arm.calm) * (0.03 + 0.045 * (k / (BONES_PER_ARM - 1)))
        const [a1, a2] = arm.axes[k]
        bone.quaternion
          .multiply(tmpQ.setFromAxisAngle(a1, amp * Math.sin(t * 0.9 + arm.phase - k * 0.55)))
          .multiply(tmpQ.setFromAxisAngle(a2, amp * 0.7 * Math.sin(t * 0.65 + arm.phase * 1.3 - k * 0.45)))
      })
    }
    group.current?.updateMatrixWorld(true)
    rig.mouth.getWorldPosition(mouthPos)
    head.getWorldPosition(headPos)
    toCam.copy(camDir).negate()

    rig.arms.forEach((arm, i) => {
      arm.tip.getWorldPosition(restTip)
      let follow = 7
      let hasTarget = false
      if (eating && i === a.eatArm) {
        // The chosen tentacle carries its item along an arc up and over into the mouth.
        arc.v3.copy(mouthPos).addScaledVector(toCam, 0.12)
        arc.v1.copy(arc.v0).addScaledVector(UP, 1.3).addScaledVector(toCam, 0.8)
        arc.v2.copy(arc.v3).addScaledVector(UP, 0.9).addScaledVector(toCam, 1.1)
        arc.getPoint(smooth(Math.min(1, a.eatT / EAT_REACH)), target)
        follow = 14
        hasTarget = true
      } else if (eating && i < MENU_ARMS) {
        const curl = tmpV.copy(restTip).sub(headPos).multiplyScalar(0.55).add(headPos).addScaledVector(UP, 0.5)
        target.copy(restTip).lerp(curl, 0.7 * smooth(Math.min(1, a.eatT / 0.35)))
        hasTarget = true
      } else if (i === rollover) {
        target.copy(a.heldTip)
        hasTarget = true
      } else if (i < MENU_ARMS) {
        if (rollover < 0) {
          // A label near the pointer is drawn slightly towards it; labels further away stay put.
          arm.pull.set(0, 0, 0)
          let attraction = 0
          if (active) {
            ndc.copy(restTip).project(camera)
            const d = Math.hypot((ndc.x - pointerNdc.x) * aspect, ndc.y - pointerNdc.y)
            attraction = 0.35 * Math.exp(-((d / 0.32) ** 2))
            plane.setFromNormalAndCoplanarPoint(camDir, restTip)
            if (attraction > 0.005 && raycaster.ray.intersectPlane(plane, mouse)) {
              arm.pull.subVectors(mouse, restTip).multiplyScalar(attraction)
            }
          }
          arm.calm = damp(arm.calm, Math.min(1, attraction / 0.15), 4, dt)
        }
        if (arm.pull.lengthSq() > 1e-6) {
          target.copy(restTip).add(arm.pull)
          hasTarget = true
        }
      }
      if (hasTarget) {
        arm.bones[0].getWorldPosition(rootPos)
        const maxReach = arm.length * 0.92
        if (target.distanceTo(rootPos) > maxReach) target.sub(rootPos).setLength(maxReach).add(rootPos)
        solveCCD(arm.bones, arm.tip, target, eating && i === a.eatArm ? 10 : 5, 0.22)
      }
      const blend = 1 - Math.exp(-follow * dt)
      arm.bones.forEach((bone, k) => {
        arm.shown[k].slerp(bone.quaternion, blend)
        bone.quaternion.copy(arm.shown[k])
      })
    })

    // Eyes follow the pointer (or look at the viewer), blink now and then, and squint while gulping.
    if (t > a.blinkAt + 0.14) a.blinkAt = t + 2.5 + Math.random() * 4
    const blink = t > a.blinkAt ? Math.sin((Math.PI * (t - a.blinkAt)) / 0.14) : 0
    group.current?.updateMatrixWorld(true)
    for (const eye of rig.eyes) {
      eye.node.getWorldPosition(tmpV)
      const look = active ? raycaster.ray.at(Math.max(1, camera.position.distanceTo(tmpV) - 3), mouse) : camera.position
      eye.node.quaternion.copy(eye.rest)
      eye.node.lookAt(look)
      if (eye.rest.angleTo(eye.node.quaternion) > 0.5) {
        tmpQ.copy(eye.node.quaternion)
        eye.node.quaternion.copy(eye.rest).rotateTowards(tmpQ, 0.5)
      }
      eye.shown.slerp(eye.node.quaternion, 1 - Math.exp(-10 * dt))
      eye.node.quaternion.copy(eye.shown)
      eye.node.scale.y = eye.scaleY * (1 - 0.85 * Math.max(blink, gulp * 0.7))
    }

    const influences = rig.body.morphTargetInfluences
    if (influences) {
      if (rig.gulp >= 0) influences[rig.gulp] = gulp
      if (rig.breathe >= 0) influences[rig.breathe] = p.reducedMotion ? 0.3 : 0.5 + 0.5 * Math.sin(t * 1.3)
    }
  }, -1)

  return (
    <group ref={group}>
      <primitive object={scene} />
      {rig.arms.slice(0, MENU_ARMS).map((arm, i) => (
        <Fragment key={i}>{createPortal(props.renderLabel(i), arm.tip)}</Fragment>
      ))}
    </group>
  )
}

useGLTF.preload(MODEL_URL)
