/**
 * Intro timeline (seconds from when the octopus appears). The screen starts black, the tentacles brighten one by
 * one from the centre outwards (root to tip), each label fades in as its tentacle reaches it, then the head, and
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
export const labelDelay = (arm: number) => armStart(arm) + ARM_DURATION * 0.75

/** 0..1 progress of a phase that starts at `start` and lasts `duration`. */
export const progress = (time: number, start: number, duration: number) =>
  Math.min(1, Math.max(0, (time - start) / duration))
