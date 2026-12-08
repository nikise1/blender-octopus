import { useEffect, useRef } from 'react'
import { Matrix4, Quaternion, Vector2, Vector3 } from 'three'

/**
 * Gaze for eyes and body.
 *
 * On a fine pointer this stays `followPointer`, and the rig keeps reading the mouse.
 * On a coarse pointer / touch screen with no real hover, `followPointer` is false and
 * `ndc` is the screen position of one direction fixed in the room. `active` is false
 * at rest — including on refresh, before any sensor data, and whenever the phone is
 * back near the pose it had when tracking started — so the rig uses its neutral forward look.
 */
export interface Gaze {
  followPointer: boolean
  ndc: Vector2
  active: boolean
}

/** Rotations smaller than this (radians) count as the rest pose and look forward. */
export const REST_DEADZONE = 0.04

const matrix = new Matrix4()
const delta = new Quaternion()
const forward = new Vector3()

/**
 * Device-to-earth rotation for a DeviceOrientation reading.
 * Intrinsic Tait-Bryan Z-X'-Y'' (alpha, beta, gamma), in degrees, per the Device Orientation spec.
 * Returns false when the sample is not a usable rotation.
 */
export function orientationQuaternion(alpha: number, beta: number, gamma: number, out: Quaternion): boolean {
  const deg = Math.PI / 180
  const x = beta * deg
  const y = gamma * deg
  const z = alpha * deg
  const cX = Math.cos(x)
  const cY = Math.cos(y)
  const cZ = Math.cos(z)
  const sX = Math.sin(x)
  const sY = Math.sin(y)
  const sZ = Math.sin(z)

  // Rows of R such that v_earth = R * v_device.
  const m11 = cZ * cY - sZ * sX * sY
  const m12 = -cX * sZ
  const m13 = cY * sZ * sX + cZ * sY
  const m21 = cY * sZ + cZ * sX * sY
  const m22 = cZ * cX
  const m23 = sY * sZ - cZ * cY * sX
  const m31 = -cX * sY
  const m32 = sX
  const m33 = cX * cY

  matrix.set(m11, m12, m13, 0, m21, m22, m23, 0, m31, m32, m33, 0, 0, 0, 0, 1)
  out.setFromRotationMatrix(matrix)
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z) && Number.isFinite(out.w)
}

/**
 * Screen-space look offset that keeps the eyes on one room direction.
 *
 * `reference` is the device attitude captured when tracking starts (the forward pose).
 * `current` is the attitude now. The tracked direction is the reference screen normal
 * (device +Z, out of the glass, towards the viewer). Its position on the screen now is
 * the opposite of how the phone has turned, so a tilt does not recenter the gaze on the
 * phone's new forward. Angles map into NDC by the rig's max yaw/pitch: a turn of `limits.yaw`
 * is the same deflection as the pointer at the screen edge. Within {@link REST_DEADZONE} the
 * result is inactive and the NDC is zero (the neutral pose).
 *
 * `screenRadians` is the clockwise angle of the viewport relative to the device's natural
 * orientation, so a landscape hold still maps tilt onto screen x/y.
 */
export function gazeFromOrientation(
  reference: Quaternion,
  current: Quaternion,
  screenRadians: number,
  limits: { yaw: number; pitch: number },
  out: Vector2,
): boolean {
  // d_device = current^-1 * reference * +Z
  delta.copy(current).invert().multiply(reference)
  forward.set(0, 0, 1).applyQuaternion(delta)
  if (screenRadians !== 0) {
    const cos = Math.cos(-screenRadians)
    const sin = Math.sin(-screenRadians)
    const x = forward.x * cos - forward.y * sin
    const y = forward.x * sin + forward.y * cos
    forward.x = x
    forward.y = y
  }
  const ax = Math.atan2(forward.x, forward.z)
  const ay = Math.atan2(forward.y, forward.z)
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) {
    out.set(0, 0)
    return false
  }
  const moved = Math.abs(ax) > REST_DEADZONE || Math.abs(ay) > REST_DEADZONE
  out.x = toNdc(ax, limits.yaw)
  out.y = toNdc(ay, limits.pitch)
  return moved
}

function toNdc(angle: number, limit: number): number {
  if (Math.abs(angle) <= REST_DEADZONE || !(limit > 0)) return 0
  return Math.min(1, Math.max(-1, angle / limit))
}

/** Coarse pointer, no real hover, or a touch screen that isn't also a mouse. Desktop stays on the mouse. */
export function isCoarseLook(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return false
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(hover: none)').matches ||
    navigator.maxTouchPoints > 0
  )
}

interface OrientationPermission {
  requestPermission?: (absolute?: boolean) => Promise<string>
}

function orientationPermission(): OrientationPermission['requestPermission'] | null {
  if (typeof DeviceOrientationEvent === 'undefined') return null
  const request = (DeviceOrientationEvent as unknown as OrientationPermission).requestPermission
  return typeof request === 'function' ? request : null
}

/** Clockwise radians from the device's natural orientation to the current viewport. */
function screenRadians(): number {
  const angle = window.screen?.orientation?.angle
  if (typeof angle === 'number' && Number.isFinite(angle)) return (angle * Math.PI) / 180
  const legacy = (window as Window & { orientation?: number }).orientation
  if (typeof legacy === 'number' && Number.isFinite(legacy)) return (-legacy * Math.PI) / 180
  return 0
}

/**
 * Keeps `gaze` on the forward pose until the phone turns away from the attitude captured
 * on the first good reading. The reference is not refreshed, so the locked direction stays
 * put in the room. Permission denial and missing sensors leave the gaze inactive.
 */
function trackOrientation(gaze: Gaze, maxYaw: number, maxPitch: number): () => void {
  const reference = new Quaternion()
  const current = new Quaternion()
  const limits = { yaw: maxYaw, pitch: maxPitch }
  let cancelled = false
  let hasReference = false
  let listening = false
  let gesture: ((event: Event) => void) | null = null

  const onOrientation = (event: DeviceOrientationEvent) => {
    const { alpha, beta, gamma } = event
    if (alpha === null || beta === null || gamma === null) return
    if (!orientationQuaternion(alpha, beta, gamma, current)) return
    if (!hasReference) {
      reference.copy(current)
      hasReference = true
      gaze.active = false
      gaze.ndc.set(0, 0)
      return
    }
    gaze.active = gazeFromOrientation(reference, current, screenRadians(), limits, gaze.ndc)
  }

  const listen = () => {
    if (cancelled || listening) return
    listening = true
    window.addEventListener('deviceorientation', onOrientation)
  }

  const disarm = () => {
    if (!gesture) return
    window.removeEventListener('pointerdown', gesture, true)
    gesture = null
  }

  // iOS rejects requestPermission unless it runs inside a user gesture, and only then delivers events.
  // Browsers that already allow it resolve without a tap, so the gesture is only the fallback.
  const ask = (fromGesture: boolean) => {
    const request = orientationPermission()
    if (!request) {
      if (typeof DeviceOrientationEvent !== 'undefined') listen()
      return
    }
    let pending: Promise<string>
    try {
      pending = request.call(DeviceOrientationEvent)
    } catch {
      if (!fromGesture) armGesture()
      return
    }
    pending.then(
      (state) => {
        if (cancelled) return
        if (state === 'granted') {
          disarm()
          listen()
          return
        }
        if (!fromGesture) armGesture()
      },
      () => {
        if (!cancelled && !fromGesture) armGesture()
      },
    )
  }

  const armGesture = () => {
    if (cancelled || listening || gesture) return
    gesture = () => {
      disarm()
      ask(true)
    }
    window.addEventListener('pointerdown', gesture, true)
  }

  ask(false)

  return () => {
    cancelled = true
    disarm()
    if (listening) window.removeEventListener('deviceorientation', onOrientation)
  }
}

/** Eyes and body: the pointer on desktop, device orientation on a phone. */
export function useOrientationGaze(maxYaw: number, maxPitch: number) {
  const gaze = useRef<Gaze>({
    followPointer: !isCoarseLook(),
    ndc: new Vector2(),
    active: false,
  })

  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
    const coarse = window.matchMedia('(pointer: coarse)')
    const noHover = window.matchMedia('(hover: none)')
    let stop = () => {}

    const apply = () => {
      stop()
      gaze.current.active = false
      gaze.current.ndc.set(0, 0)
      if (!isCoarseLook()) {
        gaze.current.followPointer = true
        stop = () => {}
        return
      }
      gaze.current.followPointer = false
      stop = trackOrientation(gaze.current, maxYaw, maxPitch)
    }

    apply()
    fine.addEventListener('change', apply)
    coarse.addEventListener('change', apply)
    noHover.addEventListener('change', apply)
    return () => {
      fine.removeEventListener('change', apply)
      coarse.removeEventListener('change', apply)
      noHover.removeEventListener('change', apply)
      stop()
    }
  }, [maxYaw, maxPitch])

  return gaze
}
