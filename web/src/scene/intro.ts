import type { Material } from 'three'

/**
 * Intro timeline (seconds from when the octopus appears). The screen starts black and the octopus comes into focus
 * in four overlapping phases: (1) the tentacles, one by one from the centre outwards, each from its tip in to the
 * body; (2) the lower body; (3) the upper body (mantle); (4) the eyes and the menu labels. The background follows.
 * The 3D fades in Octopus.tsx and the CSS delays for labels and background share these.
 */
const ARM_ORDER = [3, 2, 4, 1, 5, 0, 6, 7]
const ARMS_START = 0.35
const ARM_STAGGER = 0.15
export const ARM_DURATION = 1.1
const ARMS_END = ARMS_START + (ARM_ORDER.length - 1) * ARM_STAGGER + ARM_DURATION

// Each phase starts before the previous one has finished.
export const LOWER_BODY_START = ARMS_END - 0.8
export const LOWER_BODY_DURATION = 1.0
export const UPPER_BODY_START = LOWER_BODY_START + 0.55
export const UPPER_BODY_DURATION = 1.1
export const EYES_START = UPPER_BODY_START + 0.6
export const EYES_DURATION = 0.9
const LABEL_STAGGER = 0.06
export const BACKGROUND_START = EYES_START + 0.2
export const BACKGROUND_DURATION = 1.8
export const INTRO_END = BACKGROUND_START + BACKGROUND_DURATION

export const armStart = (arm: number) => ARMS_START + ARM_ORDER.indexOf(arm) * ARM_STAGGER
/** Labels arrive with the eyes, in the same centre-outwards order as their tentacles. */
export const labelDelay = (arm: number) => EYES_START + ARM_ORDER.indexOf(arm) * LABEL_STAGGER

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
