import { Matrix4, Quaternion, Vector3, type Bone, type Object3D } from 'three'

const inverse = new Matrix4()
const toEffector = new Vector3()
const toTarget = new Vector3()
const axis = new Vector3()
const step = new Quaternion()
const effectorWorld = new Vector3()

/**
 * Cyclic coordinate descent: bends a bone chain so `effector` (a child of the last bone) moves towards `target`.
 * Each bone turns at most `maxStep` radians per iteration, which keeps the tentacle curving smoothly.
 * Bone world matrices must be up to date before calling.
 */
export function solveCCD(bones: Bone[], effector: Object3D, target: Vector3, iterations = 6, maxStep = 0.25) {
  for (let it = 0; it < iterations; it++) {
    for (let j = bones.length - 1; j >= 0; j--) {
      const bone = bones[j]
      effector.getWorldPosition(effectorWorld)
      if (effectorWorld.distanceToSquared(target) < 1e-4) return
      inverse.copy(bone.matrixWorld).invert()
      toEffector.copy(effectorWorld).applyMatrix4(inverse)
      toTarget.copy(target).applyMatrix4(inverse)
      if (toEffector.lengthSq() < 1e-8 || toTarget.lengthSq() < 1e-8) continue
      toEffector.normalize()
      toTarget.normalize()
      const angle = Math.acos(Math.min(1, Math.max(-1, toEffector.dot(toTarget))))
      if (angle < 1e-4) continue
      axis.crossVectors(toEffector, toTarget)
      if (axis.lengthSq() < 1e-10) continue
      step.setFromAxisAngle(axis.normalize(), Math.min(angle, maxStep))
      bone.quaternion.multiply(step)
      bone.updateMatrixWorld(true)
    }
  }
}
