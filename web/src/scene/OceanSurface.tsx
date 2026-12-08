import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Color, DoubleSide, Vector3, type Mesh, type ShaderMaterial } from 'three'
import { BACKGROUND_DURATION, BACKGROUND_START, progress } from './intro'

// The lens sits in the surface. A flat plane at eye height projects to the horizon; the ripple is what gives that
// line a little thickness. Keep the nearest edge just past the near plane so the waterline crosses the whole frame.
const NEAR = 0.32
const DEPTH = 36
const WIDTH = 64
const AMP = 0.035
/** Normal tilt, a bit stronger than the displacement, so the line shimmers without becoming a wave. */
const SLOPE = 0.08

const forward = new Vector3()
const worldZ = new Vector3(0, 0, 1)

const WAVE = /* glsl */ `
float oceanWave(vec2 p, float t) {
  float a = sin(p.x * 3.1 + t * 0.42);
  float b = sin(p.y * 1.7 - t * 0.3 + p.x * 0.45);
  float c = sin(p.x * 5.4 + p.y * 2.2 + t * 0.22);
  return a * 0.62 + b * 0.28 + c * 0.1;
}
float oceanWaveDx(vec2 p, float t) {
  float a = cos(p.x * 3.1 + t * 0.42) * 3.1;
  float b = cos(p.y * 1.7 - t * 0.3 + p.x * 0.45) * 0.45;
  float c = cos(p.x * 5.4 + p.y * 2.2 + t * 0.22) * 5.4;
  return a * 0.62 + b * 0.28 + c * 0.1;
}
float oceanWaveDz(vec2 p, float t) {
  float b = cos(p.y * 1.7 - t * 0.3 + p.x * 0.45) * 1.7;
  float c = cos(p.x * 5.4 + p.y * 2.2 + t * 0.22) * 2.2;
  return b * 0.28 + c * 0.1;
}
`

/**
 * The camera is half in the water. A horizontal plane at eye height is the surface: above its waterline the frame
 * is in the air, below it the octopus is under the surface. A few slow sine ripples break the line. It arrives
 * with the page background.
 */
export function OceanSurface({ reducedMotion }: { reducedMotion: boolean }) {
  const meshRef = useRef<Mesh>(null)
  const materialRef = useRef<ShaderMaterial>(null)
  const time = useRef(0)

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current
    const material = materialRef.current
    if (!mesh || !material) return
    camera.getWorldDirection(forward)
    forward.y = 0
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1)
    else forward.normalize()
    // When the camera looks toward -Z, a -90° X rotation sends the plane's +Y that way too. The centre sits so
    // the edge toward the lens is NEAR in front of it and the far edge runs out toward the horizon.
    const towardLens = forward.dot(worldZ) < 0
    mesh.rotation.set(towardLens ? -Math.PI / 2 : Math.PI / 2, 0, 0)
    mesh.scale.set(WIDTH, DEPTH, 1)
    mesh.position.copy(camera.position)
    mesh.position.addScaledVector(forward, NEAR + DEPTH / 2)
    time.current += delta
    const shown = reducedMotion ? 1 : progress(time.current, BACKGROUND_START, BACKGROUND_DURATION)
    material.uniforms.uOpacity.value = shown * shown * (3 - 2 * shown)
    if (!reducedMotion) material.uniforms.uTime.value = time.current
  })

  return (
    <mesh ref={meshRef} name="OceanSurface" userData={{ skipIntroMask: true }} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[1, 1, 180, 120]} />
      <shaderMaterial
        ref={materialRef}
        transparent
        depthWrite={false}
        side={DoubleSide}
        toneMapped
        uniforms={{
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uDeep: { value: new Color('#16607a') },
          uLit: { value: new Color('#c5e9f6') },
          uGlint: { value: new Color('#f7fdff') },
        }}
        vertexShader={/* glsl */ `
          uniform float uTime;
          varying vec3 vNormal;
          varying vec3 vView;
          varying float vWave;
          ${WAVE}
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            float wave = oceanWave(world.xz, uTime);
            world.y += wave * ${AMP.toFixed(4)};
            vec3 nW = normalize(vec3(-oceanWaveDx(world.xz, uTime) * ${SLOPE.toFixed(3)}, 1.0, -oceanWaveDz(world.xz, uTime) * ${SLOPE.toFixed(3)}));
            vec4 mv = viewMatrix * world;
            vNormal = normalize(mat3(viewMatrix) * nW);
            vView = -mv.xyz;
            vWave = wave;
            gl_Position = projectionMatrix * mv;
          }
        `}
        fragmentShader={/* glsl */ `
          uniform float uOpacity;
          uniform vec3 uDeep;
          uniform vec3 uLit;
          uniform vec3 uGlint;
          varying vec3 vNormal;
          varying vec3 vView;
          varying float vWave;
          void main() {
            vec3 n = normalize(vNormal);
            vec3 v = normalize(vView);
            float crest = clamp(vWave * 0.5 + 0.5, 0.0, 1.0);
            float spec = pow(clamp(dot(n, normalize(vec3(0.2, 0.85, 0.45) + v)), 0.0, 1.0), 18.0);
            // Drop the far horizon stack so the nearer ripples draw the line, and it stays a ripple rather than a bar.
            float dist = length(vView);
            float reach = (1.0 - smoothstep(3.5, 12.0, dist)) * smoothstep(0.12, 0.4, dist);
            vec3 col = mix(uDeep, uLit, mix(0.2, 0.9, crest));
            col += uGlint * spec * 0.4;
            float alpha = reach * (0.35 + crest * 0.4) * uOpacity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.75));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `}
      />
    </mesh>
  )
}
