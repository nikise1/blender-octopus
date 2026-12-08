import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  HalfFloatType,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Material,
  type Object3D,
} from 'three'
import { INTRO_END, addFadeVarying, introUniforms } from './intro'

const MAX_LOD = 5 // mip level used for a part that has only just started to appear (about 32 px of blur)

/** Writes how unfinished the surface is (1 - fade) into red, and coverage into alpha. */
function createMaskMaterial(boneCount: number) {
  const material = new MeshBasicMaterial()
  material.onBeforeCompile = (shader) => {
    addFadeVarying(shader, boneCount)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\ngl_FragColor = vec4(1.0 - vFade, 0.0, 0.0, 1.0);',
    )
  }
  return material
}

const compositeMaterial = new ShaderMaterial({
  uniforms: {
    tScene: { value: null },
    tMask: { value: null },
    uTexel: { value: new Vector2() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tMask;
    uniform vec2 uTexel;
    varying vec2 vUv;
    void main() {
      // The mask is read from a blurred mip so the blur also spreads past a fading part's silhouette.
      vec4 mask = textureLod(tMask, vUv, 3.0);
      float amount = mask.a > 0.001 ? mask.r / mask.a : 0.0;
      float lod = amount * ${MAX_LOD.toFixed(1)};
      // A few rotated taps at that mip level hide the blockiness of plain mip sampling.
      vec2 r = uTexel * exp2(lod) * 0.6;
      vec4 c = textureLod(tScene, vUv, lod) * 0.4
        + textureLod(tScene, vUv + vec2(r.x, r.y * 0.4), lod) * 0.15
        + textureLod(tScene, vUv + vec2(-r.x * 0.4, r.y), lod) * 0.15
        + textureLod(tScene, vUv - vec2(r.x, r.y * 0.4), lod) * 0.15
        + textureLod(tScene, vUv - vec2(-r.x * 0.4, r.y), lod) * 0.15;
      // The render target holds premultiplied, untonemapped linear colour; finish it like a normal screen render.
      vec3 rgb = c.a > 0.0001 ? c.rgb / c.a : vec3(0.0);
      gl_FragColor = vec4(rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a);
    }`,
  blending: NoBlending,
  depthTest: false,
  depthWrite: false,
  toneMapped: true,
})

/**
 * During the intro the scene is rendered off screen and composited with a blur whose strength follows each part's
 * fade, so tentacles and head come into focus as they appear. Afterwards the scene renders directly again.
 */
export function IntroBlur({ enabled }: { enabled: boolean }) {
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.viewport.dpr)
  const time = useRef(0)

  const targets = useMemo(() => {
    const options = { generateMipmaps: true, minFilter: LinearMipmapLinearFilter }
    return {
      scene: new WebGLRenderTarget(1, 1, { ...options, type: HalfFloatType, samples: 4 }),
      mask: new WebGLRenderTarget(1, 1, options),
    }
  }, [])
  const composite = useMemo(() => {
    const scene = new Scene()
    const quad = new Mesh(new PlaneGeometry(2, 2), compositeMaterial)
    quad.frustumCulled = false // drawn in clip space, not seen through the camera
    scene.add(quad)
    return { scene, camera: new OrthographicCamera() }
  }, [])
  const maskMaterial = useRef<Material | null>(null)

  useEffect(() => {
    const w = Math.max(1, Math.round(size.width * dpr))
    const h = Math.max(1, Math.round(size.height * dpr))
    targets.scene.setSize(w, h)
    targets.mask.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    compositeMaterial.uniforms.uTexel.value.set(1 / w, 1 / h)
  }, [size, dpr, targets])

  useEffect(
    () => () => {
      targets.scene.dispose()
      targets.mask.dispose()
    },
    [targets],
  )

  // Priority 1 takes over rendering from react-three-fiber for the whole app.
  useFrame(({ scene, camera }, delta) => {
    time.current += delta
    if (!enabled || time.current > INTRO_END || introUniforms.boneFade.value.length === 0) {
      gl.setRenderTarget(null)
      gl.render(scene, camera)
      return
    }

    gl.setRenderTarget(targets.scene)
    gl.render(scene, camera)

    // Mask pass: only the octopus, drawn with the mask material, on a transparent background.
    // Sparkles and the ocean surface are hidden so they don't blur the top of the frame.
    maskMaterial.current ??= createMaskMaterial(introUniforms.boneFade.value.length)
    const hidden: Object3D[] = []
    scene.traverse((o) => {
      if (o.visible && ((o as { isPoints?: boolean }).isPoints || o.userData.skipIntroMask)) {
        o.visible = false
        hidden.push(o)
      }
    })
    const clearAlpha = gl.getClearAlpha()
    const override = scene.overrideMaterial
    scene.overrideMaterial = maskMaterial.current
    gl.setClearAlpha(0)
    gl.setRenderTarget(targets.mask)
    gl.clear()
    gl.render(scene, camera)
    scene.overrideMaterial = override
    gl.setClearAlpha(clearAlpha)
    for (const o of hidden) o.visible = true

    compositeMaterial.uniforms.tScene.value = targets.scene.texture
    compositeMaterial.uniforms.tMask.value = targets.mask.texture
    gl.setRenderTarget(null)
    gl.render(composite.scene, composite.camera)
  }, 1)

  return null
}
