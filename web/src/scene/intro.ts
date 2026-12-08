import type { Material } from 'three'

/**
 * Intro timeline (seconds from when the octopus appears). The screen starts black and the octopus comes into focus
 * in four overlapping phases: (1) the front tentacles, then the back tentacles, each from its tip in to the body;
 * (2) the lower body; (3) the upper body (mantle); (4) the eyes, which arrived closed with the lower body, open and
 * the menu labels appear. The background comes in alongside the upper body. The rear tentacle sits behind the body,
 * so it only comes in once the body is solid; any earlier and it would show through the see-through body.
 * Meanwhile the camera pulls back from a close-up of a tentacle tip to reveal the whole octopus.
 * The 3D fades in Octopus.tsx and the CSS delays for labels and background share these.
 */
const REAR_ARM = 7
const ARM_ORDER = [3, 2, 4, 1, 5, 0, 6, REAR_ARM]
const ARMS_START = 0.35
const ARM_STAGGER = 0.15
export const ARM_DURATION = 1.1
const FRONT_ARM_COUNT = 5
const BACK_ARMS_START = ARMS_START + (FRONT_ARM_COUNT - 1) * ARM_STAGGER + ARM_DURATION + 0.15
const BACK_ARM_STAGGER = 0.25

// The lower body starts as the front arms finish, just before the back arms arrive.
export const LOWER_BODY_START = BACK_ARMS_START - 0.15
export const LOWER_BODY_DURATION = 1.0
export const UPPER_BODY_START = LOWER_BODY_START + 0.55
export const UPPER_BODY_DURATION = 1.1
const REAR_ARM_START = UPPER_BODY_START + UPPER_BODY_DURATION
// The eyes arrive closed with the lower body and only open once the whole octopus is visible.
export const EYES_OPEN_START = UPPER_BODY_START + UPPER_BODY_DURATION + 0.1
export const EYES_OPEN_DURATION = 0.45
const LABEL_STAGGER = 0.06
export const BACKGROUND_START = UPPER_BODY_START + 0.8
export const BACKGROUND_DURATION = 1.8
export const INTRO_END = Math.max(BACKGROUND_START + BACKGROUND_DURATION, EYES_OPEN_START + EYES_OPEN_DURATION)

export const armStart = (arm: number) => {
  if (arm === REAR_ARM) return REAR_ARM_START
  const order = ARM_ORDER.indexOf(arm)
  return order < FRONT_ARM_COUNT
    ? ARMS_START + order * ARM_STAGGER
    : BACK_ARMS_START + (order - FRONT_ARM_COUNT) * BACK_ARM_STAGGER
}
// The camera holds close on the rightmost tentacle tip until it appears, then pulls back to its resting view,
// arriving once the rear tentacle and the eyes are done.
export const CAMERA_TIP_ARM = 5
export const CAMERA_START = armStart(CAMERA_TIP_ARM)
export const CAMERA_END = Math.max(REAR_ARM_START + ARM_DURATION, EYES_OPEN_START + EYES_OPEN_DURATION)
/** Labels arrive as the eyes open, in the same centre-outwards order as their tentacles. */
export const labelDelay = (arm: number) => EYES_OPEN_START + 0.15 + ARM_ORDER.indexOf(arm) * LABEL_STAGGER

/** 0..1 progress of a phase that starts at `start` and lasts `duration`. */
export const progress = (time: number, start: number, duration: number) =>
  Math.min(1, Math.max(0, (time - start) / duration))

/**
 * Intro fade uniforms shared by the skin, eye, depth-prepass and blur-mask shaders. Module-level so the cached glTF
 * materials (compiled once) and every remount drive the same values.
 */
export const introUniforms = {
  /** 0..1 per skeleton bone (index = skinIndex), blended by skin weights in the vertex shader. */
  boneFade: { value: [] as number[] },
  /** Non-skinned parts: the eyes. */
  eyeFade: { value: 0 },
}

/** GLSL: declares the fade uniforms and the vFade varying for a vertex shader. */
const fadeVertexPars = (boneCount: number) => `
uniform float uBoneFade[${boneCount}];
uniform float uEyeFade;
varying float vFade;`

/** GLSL: per-vertex fade; skinned vertices blend their bones' fades, everything else (the eyes) uses uEyeFade. */
const fadeVertexMain = `
#ifdef USE_SKINNING
  vFade = clamp(dot(skinWeight, vec4(
    uBoneFade[int(skinIndex.x)], uBoneFade[int(skinIndex.y)],
    uBoneFade[int(skinIndex.z)], uBoneFade[int(skinIndex.w)])), 0.0, 1.0);
#else
  vFade = uEyeFade;
#endif`

type Shader = Parameters<NonNullable<Material['onBeforeCompile']>>[0]

/** Adds the per-vertex intro fade (vFade) to a material's shaders. */
export function addFadeVarying(shader: Shader, boneCount: number) {
  shader.uniforms.uBoneFade = introUniforms.boneFade
  shader.uniforms.uEyeFade = introUniforms.eyeFade
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>${fadeVertexPars(boneCount)}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>${fadeVertexMain}`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
}
