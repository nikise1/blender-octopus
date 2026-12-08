import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import {
  Color,
  Euler,
  MathUtils,
  Quaternion,
  Vector2,
  Vector3,
  type Mesh,
  type PerspectiveCamera,
  type ShaderMaterial,
} from 'three'
import { BACKGROUND_DURATION, BACKGROUND_START, progress } from './intro'

// The camera looks down at the octopus, so a world-horizontal plane would cover the whole frame (or, above the
// camera, miss it). The mesh stays in the scene and is moved with the camera so it always sits across the top.
const DISTANCE = 8
const TILT = 0.65
/** NDC y of the mesh edges (1 is the top of the view). The shader fades the lower part away. */
const BOTTOM_NDC = 0.28
const TOP_NDC = 1.35
const DISPLACEMENT = 0.014
/** Normal tilt, stronger than the real displacement so a calm ripple still catches light. */
const SLOPE = 0.1

const WAVE = /* glsl */ `
float oceanWave(vec2 p, float t) {
  float a = sin(dot(p, vec2(2.05, 0.48)) + t * 0.48);
  float b = sin(dot(p, vec2(-0.62, 2.25)) - t * 0.34);
  float c = sin(dot(p, vec2(1.45, -1.55)) + t * 0.22);
  return a * 0.55 + b * 0.30 + c * 0.16;
}
float oceanWaveDx(vec2 p, float t) {
  float a = cos(dot(p, vec2(2.05, 0.48)) + t * 0.48) * 2.05;
  float b = cos(dot(p, vec2(-0.62, 2.25)) - t * 0.34) * -0.62;
  float c = cos(dot(p, vec2(1.45, -1.55)) + t * 0.22) * 1.45;
  return a * 0.55 + b * 0.30 + c * 0.16;
}
float oceanWaveDy(vec2 p, float t) {
  float a = cos(dot(p, vec2(2.05, 0.48)) + t * 0.48) * 0.48;
  float b = cos(dot(p, vec2(-0.62, 2.25)) - t * 0.34) * 2.25;
  float c = cos(dot(p, vec2(1.45, -1.55)) + t * 0.22) * -1.55;
  return a * 0.55 + b * 0.30 + c * 0.16;
}
`

/**
 * Height and vertical placement so the tilted plane covers BOTTOM_NDC..TOP_NDC.
 * A vertex at geometry y (before the mesh scale) lands at
 * Y = posY + y * height * cos(tilt), Z = -DISTANCE - y * height * sin(tilt).
 */
function placeSurface(fov: number, aspect: number) {
  const tanHalf = Math.tan(MathUtils.degToRad(fov / 2))
  const cos = Math.cos(TILT)
  const sin = Math.sin(TILT)
  const span = TOP_NDC - BOTTOM_NDC
  const sum = TOP_NDC + BOTTOM_NDC
  const height = (tanHalf * span * DISTANCE) / (cos - tanHalf * 0.5 * sum * sin)
  const far = DISTANCE + 0.5 * height * sin
  const posY = TOP_NDC * tanHalf * far - 0.5 * height * cos
  const width = 2 * tanHalf * aspect * far * 1.12
  return { width, height, posY }
}

/**
 * Gentle ocean surface across the top of the view: a few slow sine ripples, a soft underside sheen, and a fade
 * before it reaches the octopus. It arrives with the page background.
 */
export function OceanSurface({ reducedMotion }: { reducedMotion: boolean }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const meshRef = useRef<Mesh>(null)
  const materialRef = useRef<ShaderMaterial>(null)
  const time = useRef(0)
  const layout = useRef({ width: 1, height: 1, posY: 0 })
  const localPos = useRef(new Vector3())
  const localQuat = useRef(new Quaternion())
  const tilt = useRef(new Euler(-TILT, 0, 0))

  useLayoutEffect(() => {
    const material = materialRef.current
    if (!material || size.height === 0) return
    const placed = placeSurface(camera.fov, size.width / size.height)
    layout.current = placed
    material.uniforms.uSize.value.set(placed.width, placed.height)
    gl.getDrawingBufferSize(material.uniforms.uResolution.value)
  }, [camera, gl, size])

  // The viewing camera is not in the scene graph, so a child of it is never drawn. Follow it from the scene instead.
  useFrame(({ camera: cam }, delta) => {
    const mesh = meshRef.current
    const material = materialRef.current
    if (!mesh || !material) return
    const { width, height, posY } = layout.current
    localQuat.current.setFromEuler(tilt.current)
    mesh.quaternion.copy(cam.quaternion).multiply(localQuat.current)
    localPos.current.set(0, posY, -DISTANCE).applyQuaternion(cam.quaternion)
    mesh.position.copy(cam.position).add(localPos.current)
    mesh.scale.set(width, height, 1)
    time.current += delta
    const shown = reducedMotion ? 1 : progress(time.current, BACKGROUND_START, BACKGROUND_DURATION)
    material.uniforms.uOpacity.value = shown * shown * (3 - 2 * shown)
    if (!reducedMotion) material.uniforms.uTime.value = time.current
  })

  return (
    <mesh ref={meshRef} name="OceanSurface" userData={{ skipIntroMask: true }} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[1, 1, 64, 32]} />
      <shaderMaterial
        ref={materialRef}
        transparent
        depthWrite={false}
        toneMapped
        uniforms={{
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uSize: { value: new Vector2(1, 1) },
          uResolution: { value: new Vector2(1, 1) },
          uDeep: { value: new Color('#14556f') },
          uLit: { value: new Color('#9ed4ea') },
          uGlint: { value: new Color('#f4fbff') },
        }}
        vertexShader={/* glsl */ `
          uniform float uTime;
          uniform vec2 uSize;
          varying vec3 vNormal;
          varying vec3 vView;
          varying float vWave;
          ${WAVE}
          void main() {
            vec2 p = vec2(position.x * uSize.x, position.y * uSize.y);
            float wave = oceanWave(p, uTime);
            vec3 pos = position;
            pos.z += wave * ${DISPLACEMENT.toFixed(3)};
            vec3 tX = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
            vec3 tY = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
            vec3 baseN = normalize(cross(tX, tY));
            vec3 nW = normalize(baseN - tX * oceanWaveDx(p, uTime) * ${SLOPE.toFixed(3)} - tY * oceanWaveDy(p, uTime) * ${SLOPE.toFixed(3)});
            vec4 mv = modelViewMatrix * vec4(pos, 1.0);
            vNormal = normalize(mat3(viewMatrix) * nW);
            vView = -mv.xyz;
            vWave = wave;
            gl_Position = projectionMatrix * mv;
          }
        `}
        fragmentShader={/* glsl */ `
          uniform float uOpacity;
          uniform vec2 uResolution;
          uniform vec3 uDeep;
          uniform vec3 uLit;
          uniform vec3 uGlint;
          varying vec3 vNormal;
          varying vec3 vView;
          varying float vWave;
          void main() {
            vec3 n = normalize(vNormal);
            vec3 v = normalize(vView);
            vec3 l = normalize(vec3(0.16, 0.84, 0.50));
            vec3 halfV = normalize(l + v);
            float ndv = clamp(dot(n, v), 0.0, 1.0);
            float ndh = clamp(dot(n, halfV), 0.0, 1.0);
            float fres = pow(1.0 - ndv, 2.0);
            float spec = pow(ndh, 28.0);
            float sheen = pow(ndh, 5.0);
            float crest = clamp(vWave * 0.5 + 0.5, 0.0, 1.0);

            // Crests and troughs stay close in value: a visible ripple, not a wave.
            vec3 col = mix(uDeep, uLit, mix(0.26, 0.68, crest));
            col = mix(col, uGlint, fres * 0.2);
            col += uGlint * spec * 0.42;
            col += uLit * sheen * 0.08;

            // Screen y, so the surface stays at the top of the view on every aspect ratio.
            float y = gl_FragCoord.y / uResolution.y + vWave * 0.007;
            float fade = smoothstep(0.82, 0.915, y);
            float line = exp(-pow((y - 0.91) * 34.0, 2.0));
            col += uGlint * line * 0.1;

            float alpha = fade * (0.30 + crest * 0.12 + fres * 0.08) * uOpacity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.55));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `}
      />
    </mesh>
  )
}
