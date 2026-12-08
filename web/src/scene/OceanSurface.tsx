import { useFrame, useThree } from '@react-three/fiber'
import { Fragment, useRef } from 'react'
import { Color, DoubleSide, MathUtils, Vector2, Vector3, type Mesh, type PerspectiveCamera, type ShaderMaterial } from 'three'
import { BACKGROUND_DURATION, BACKGROUND_START, progress } from './intro'

// The lens sits in the surface. A flat plane at eye height projects to the horizon; the ripple is what gives that
// line a little thickness. Keep the nearest edge just past the near plane so the waterline crosses the whole frame.
const NEAR = 0.32
const DEPTH = 36
const WIDTH = 64
const AMP = 0.012
/** Normal tilt stays small so the shimmer matches the low ripple. */
const SLOPE = 0.035
/** Screen-space height of the ripple on the blurred waterline, in NDC. */
const RIPPLE_NDC = 0.011

const forward = new Vector3()
const worldZ = new Vector3(0, 0, 1)
const bufferSize = new Vector2()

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
 * is in the air, below it the octopus is under the surface. A soft screen-space blur sits on that line so it
 * reads as water rather than a hard edge. It arrives with the page background.
 */
export function OceanSurface({ reducedMotion }: { reducedMotion: boolean }) {
  const gl = useThree((s) => s.gl)
  const meshRef = useRef<Mesh>(null)
  const materialRef = useRef<ShaderMaterial>(null)
  const blurRef = useRef<ShaderMaterial>(null)
  const time = useRef(0)

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current
    const material = materialRef.current
    const blur = blurRef.current
    if (!mesh || !material || !blur) return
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
    const opacity = shown * shown * (3 - 2 * shown)
    material.uniforms.uOpacity.value = opacity
    blur.uniforms.uOpacity.value = opacity
    if (!reducedMotion) {
      material.uniforms.uTime.value = time.current
      blur.uniforms.uTime.value = time.current
    }
    camera.getWorldDirection(forward)
    const pitch = Math.asin(MathUtils.clamp(-forward.y, -1, 1))
    const fov = (camera as PerspectiveCamera).fov
    blur.uniforms.uHorizon.value = Math.tan(pitch) / Math.tan(MathUtils.degToRad(fov / 2))
    gl.getDrawingBufferSize(bufferSize)
    blur.uniforms.uResolution.value.copy(bufferSize)
  })

  return (
    <Fragment>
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
            float reach = (1.0 - smoothstep(1.6, 5.5, dist)) * smoothstep(0.12, 0.4, dist);
            vec3 col = mix(uDeep, uLit, mix(0.15, 0.55, crest));
            col += uGlint * spec * 0.18;
            float alpha = reach * (0.12 + crest * 0.1) * uOpacity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.22));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `}
      />
    </mesh>
      <mesh frustumCulled={false} renderOrder={2} raycast={() => null} userData={{ skipIntroMask: true }}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial
          ref={blurRef}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped
          uniforms={{
            uTime: { value: 0 },
            uOpacity: { value: 0 },
            uHorizon: { value: 0.8 },
            uResolution: { value: new Vector2(1, 1) },
            uDeep: { value: new Color('#1a6884') },
            uLit: { value: new Color('#d7f1fa') },
            uGlint: { value: new Color('#f5fcff') },
          }}
          vertexShader={/* glsl */ `
            void main() {
              gl_Position = vec4(position.xy, 0.0, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uTime;
            uniform float uOpacity;
            uniform float uHorizon;
            uniform vec2 uResolution;
            uniform vec3 uDeep;
            uniform vec3 uLit;
            uniform vec3 uGlint;
            // A narrow core plus a wider gaussian, so the waterline has a soft edge instead of a cut.
            const float RIPPLE = ${RIPPLE_NDC.toFixed(4)};
            void main() {
              float x = gl_FragCoord.x / uResolution.x;
              float wave = sin(x * 11.0 + uTime * 0.4) * 0.55
                + sin(x * 23.0 - uTime * 0.27) * 0.3
                + sin(x * 5.5 + uTime * 0.16) * 0.2;
              float yNdc = gl_FragCoord.y / uResolution.y * 2.0 - 1.0;
              float d = yNdc - (uHorizon + wave * RIPPLE);
              float glow = exp(-d * d / (2.0 * 0.028 * 0.028));
              float core = exp(-d * d / (2.0 * 0.011 * 0.011));
              if (glow < 0.015) discard;
              vec3 col = mix(uDeep, uLit, clamp(0.22 + core * 0.38, 0.0, 1.0));
              col += uGlint * core * 0.08;
              float alpha = (glow * 0.34 + core * 0.1) * uOpacity;
              gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.38));
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }
          `}
        />
      </mesh>
    </Fragment>
  )
}
