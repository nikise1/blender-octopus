import type { Material } from 'three'

/**
 * Intro timeline (seconds from when the octopus appears). The screen starts black, the tentacles brighten one by
 * one from the centre outwards (tip first, then in to the body), each label fades in with its tentacle's tip, then the head, and
 * finally the background. The 3D fades in Octopus.tsx and the CSS delays for labels and background share these.
 */
const START = 0.35
const ARM_STAGGER = 0.2
const ARM_ORDER = [3, 2, 4, 1, 5, 0, 6, 7]

export const ARM_DURATION = 1.1
export const HEAD_START = START + (ARM_ORDER.length - 1) * ARM_STAGGER + 0.5
export const HEAD_DURATION = 1.2
export const BACKGROUND_START = HEAD_START + 0.4
export const BACKGROUND_DURATION = 1.8
export const INTRO_END = Math.max(HEAD_START + HEAD_DURATION, BACKGROUND_START + BACKGROUND_DURATION)

export const armStart = (arm: number) => START + ARM_ORDER.indexOf(arm) * ARM_STAGGER
// Labels sit at the tips, which now appear first.
export const labelDelay = (arm: number) => armStart(arm) + ARM_DURATION * 0.1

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
  headFade: { value: 0 },
}

/** GLSL: declares the fade uniforms and the vFade varying for a vertex shader. */
const fadeVertexPars = (boneCount: number) => `
uniform float uBoneFade[${boneCount}];
uniform float uHeadFade;
varying float vFade;`

/** GLSL: per-vertex fade; skinned vertices blend their bones' fades, everything else (the eyes) uses the head's. */
const fadeVertexMain = `
#ifdef USE_SKINNING
  vFade = clamp(dot(skinWeight, vec4(
    uBoneFade[int(skinIndex.x)], uBoneFade[int(skinIndex.y)],
    uBoneFade[int(skinIndex.z)], uBoneFade[int(skinIndex.w)])), 0.0, 1.0);
#else
  vFade = uHeadFade;
#endif`

type Shader = Parameters<NonNullable<Material['onBeforeCompile']>>[0]

/** Adds the per-vertex intro fade (vFade) to a material's shaders. */
export function addFadeVarying(shader: Shader, boneCount: number) {
  shader.uniforms.uBoneFade = introUniforms.boneFade
  shader.uniforms.uHeadFade = introUniforms.headFade
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>${fadeVertexPars(boneCount)}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>${fadeVertexMain}`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
}
