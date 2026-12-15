# Octopus menu — plan

A 3D octopus for the portfolio site. It shows the same data as the old Flash chameleon site (`data/data.json`). The model is made in Blender and exported to three.js (React Three Fiber). Seven of its eight tentacles each hold one top-level menu item and reach towards the mouse. Clicking one makes the octopus eat it, and then that menu or content is shown.

## Status (2026-12-07)

**Done (milestones 1–8):**

- Studied both references (notes below) and the data and asset URL conventions.
- Decisions: **Vite + React + TypeScript + @react-three/fiber + drei**, **HTML text labels** at the tentacle tips, and after eating the **octopus moves left while a panel slides in on the right**.
- Blender scripts in [`blender/`](blender/), applied to `octopus.blend` (previous version kept as `octopus.blend1`):
  - [`build_octopus.py`](blender/build_octopus.py): one fused, voxel-remeshed body (mantle, head, eye bumps, 8 curling arms), 2 eyes with pupils, materials `Skin`, `EyeWhite`, `Pupil`.
  - [`rig_octopus.py`](blender/rig_octopus.py): `Octopus_Rig`, 83 bones (`Root`, `Head`, `Mantle`, `T0_00…T7_09`), distance-based weights, shape keys `Gulp` and `Breathe`, empties `Tip_0…Tip_7` and `Mouth`.
  - [`export_glb.py`](blender/export_glb.py): writes `web/public/models/octopus.glb`. It is then compressed with `gltf-transform meshopt` (1.3 MB → 261 KB). Don't use `optimize`: it prunes the `Tip_*`/`Mouth` empties and merges the eyes.
  - [`check_headless.py`](blender/check_headless.py): runs build → rig → rig → export on a scratch copy and renders rest and posed previews.
- Web app in [`web/`](web/) (`npm install`, `npm run dev`, `npm run build`):
  - [`scene/Octopus.tsx`](web/src/scene/Octopus.tsx): idle travelling-wave sway, labels gently attracted to a nearby pointer with CCD IK ([`lib/ik.ts`](web/src/lib/ik.ts)) and held still during a rollover, eyes that follow the pointer and blink, `Breathe` morph, and the eat sequence (the arm curls down and under to the mouth at the bottom centre, other arms curl down, `Gulp` morph plus squint).
  - [`scene/TentacleLabel.tsx`](web/src/scene/TentacleLabel.tsx): drei `<Html>` buttons portalled into `Tip_0…6`. [`scene/Scene.tsx`](web/src/scene/Scene.tsx) fits the camera (higher on portrait screens), adds lights and sparkles, shifts the octopus left when the panel is open, and runs a screen-space pass that keeps labels from overlapping and inside the viewport.
  - [`ui/ContentPanel.tsx`](web/src/ui/ContentPanel.tsx): Back, breadcrumbs, submenu lists with thumbnails, video (`<video>` with mp4/webm), gallery, description, launch (popup, `_self/../x` links, `_self/es` language switch).
  - [`App.tsx`](web/src/App.tsx): routes `/:lang/:menu/...` (cookie remembers the language, unknown paths go to `/:lang`), Esc for Back, reduced motion opens items without the eat animation, and a plain nav fallback without WebGL.
- Verified with headless Chromium (Playwright, 1400×850 and 390×844): mouse at 3 positions gives different poses; hover → click Games → eat → `/en/games` → Whiplash detail → Esc ×2 back to idle with all labels; deep link `/en/art/install/spark` plays the video; Tab/Enter with reduced motion; language switch and cookie; unknown path redirect; no console errors; ~120 fps.

## How Blender changes are applied

Computer Use actions report success but don't reach Blender's Python Console: Blender sends keys to the area under the real mouse pointer. So scripts are applied headless to the working file, and Blender is then reloaded with **File > Revert**:

```sh
cp octopus.blend octopus.blend1   # backup, ignored by git
/Applications/Blender.app/Contents/MacOS/Blender -b octopus.blend --python-expr "
import bpy
R='$PWD/blender/'
for s in ('build_octopus', 'rig_octopus'): exec(open(R + s + '.py').read())
bpy.ops.wm.save_mainfile()
exec(open(R + 'export_glb.py').read())"
cd web/public/models && npx @gltf-transform/cli@4 meshopt octopus.glb octopus.glb
```

Make sure Blender has no unsaved changes first (no `*` in its title), or they'd be lost on revert.

## Next steps (ideas)

- Bubbles from the mouth on the gulp, and suckers on the underside of arms 0–6.
- Imogen-style polish: fresnel rim shader, depth of field, and a camera move per menu.
- Code-split three/drei (the JS bundle is about 360 KB gzipped) and add an SPA fallback on the host so deep links work in production.

To check script changes without touching the working file:

```sh
cp octopus.blend /tmp/oct_check.blend
/Applications/Blender.app/Contents/MacOS/Blender -b /tmp/oct_check.blend \
  --python blender/check_headless.py -- "$PWD" /tmp/oct_check
# then look at /tmp/oct_check_rest.png and /tmp/oct_check_posed.png
```

## What the references do

**imogen.imagino.com** (after "Enter"): a soft, glowing purple octopus with large eyes fills the page. Scrolling moves the camera to a new framing for each section (full body, close-up of the suckers through a water line, head in profile). It has gentle idle movement, floating particles, and a purple-to-magenta gradient.

**nikart.co.uk/fl** (Ruffle/Flash, 750×500, loads `/content/json/data.json`): a chameleon sits on a branch, and its head and curling red tongue follow the cursor. Seven dragonflies each carry one top-level menu label. Clicking a label makes the chameleon shoot out its tongue and eat that dragonfly. The other dragonflies fly away, and the submenu slides in on the right: a list of titles with thumbnails, plus "< Back". The head and tongue keep tracking the mouse the whole time.

## Data (`data/data.json`)

- Root `menu` has **7 items**: Featured Projects, Websites, Games, 3D, Design & Motion, Art, Contact & Español. They go on tentacles 0–6, left to right across the front. Tentacle 7 (back-centre, mostly hidden behind the body) has no label.
- `type`: `men` is a submenu (Art is nested 3 levels: art → install/vidart → videos). `vid` is a video, `web` is a site with a launch link and optional `pop` window spec, `tex` is text plus a gallery, and `ima` is a gallery only.
- `title`, `desc`, `url` and `launch` are either a plain string or `{en, es}`. Use one `t(value, lang)` helper for all of them. `other.*` holds UI strings (Back, video quality).
- Asset conventions (checked against the live site):
  - Thumbnail: `https://www.nikart.co.uk/content/img/<id>.jpg` (CORS `*`, so it works as a WebGL texture).
  - Gallery: `…/content/img/<id>_<n>.jpg`, with `n = 1..imgs`.
  - Video: `https://static.nikart.co.uk/video_h264/<id>.mp4` and `…/video_webm/<id>.webm`. There's no CORS header, so play videos in an HTML `<video>` only, never as a texture.
  - Special case: the language item's `url` is `_self/es` / `_self/en`. Treat it as a language switch, not a link.
- Routes mirror the current site (`/en/art/install/spark`). Each route deep-links to the content with the octopus "already fed".

## Part 1 — Blender model (`octopus.blend`)

Follow AGENTS.md: drive Blender's UI with Computer Use through the Python Console in the Scripting workspace. The scripts live in the repo, and each one runs with a single `exec(open(...).read())` line. All of them are safe to re-run and only replace objects in the `Octopus` collection that they own.

- **Orientation:** Blender is Z-up and the octopus faces **-Y**. In glTF this becomes Y-up with the octopus facing **+Z**, towards a default three.js camera.
- **Arms:** angles `135° + 45°·i` for arms 0–6 (back-left, around the front, to back-right), and arm 7 at 90° (back). Each arm is a Bezier curve with bevel and taper, falling out and down with the tip curling up.
- **Body:** head, mantle (tilted back), eye bumps and arms are merged and then voxel-remeshed (0.024) into one organic skin. It is smoothed, then decimated (0.28).
- **Rig:** each vertex follows its nearest bone. Distances are normalised by the arm/body radius and only arms within ±40° are considered, so neighbouring arms don't drag each other. Weights blend linearly across joints.
- **Not exported:** animations. All movement is procedural in three.js.
- **Possible later improvements:** suckers on the underside of arms 0–6, a squint/blink (eyelids or eye scale in three.js), and a lower triangle count if performance needs it.

Save after each step (`bpy.ops.wm.save_mainfile()`). Commit `octopus.blend` at the milestones.

## Part 2 — Web (React Three Fiber)

Stack: **Vite + React + TypeScript + @react-three/fiber + @react-three/drei** (`useGLTF`, `<Html>` for labels). Per-frame bone work stays imperative inside `useFrame` (mutate bones directly, no React state per frame).

```
web/
  index.html
  public/models/octopus.glb
  src/
    main.tsx                 React root, router
    App.tsx                  <Canvas> + overlay panel; state: lang, path (menu stack), phase (idle|eating|open)
    scene/Scene.tsx          camera rig (eases octopus to left third when open), lights, gradient bg, particles
    scene/Octopus.tsx        useGLTF, find bones/tips/Mouth; useFrame: idle wave + CCD IK + eye lookAt + gulp morph
    scene/TentacleLabel.tsx  drei <Html> button anchored to Tip_i; hover/click -> eat(i)
    lib/ik.ts                CCD solver for a bone chain
    lib/eat.ts               eat sequence timeline (arc to Mouth, recoil others, gulp)
    ui/ContentPanel.tsx      men list | vid | web/tex | ima views, breadcrumbs, Back
    lib/router.ts            /:lang/:menu/:sub/:item <-> state (react-router)
    lib/i18n.ts              t(value, lang), language cookie
  (data: import ../data/data.json at build time so there is one source of truth)
```

glTF node names from Blender: `Octopus_Body` (skinned mesh, morphs `Gulp` and `Breathe`), bones `Root`, `Head`, `Mantle` and `T{arm}_{00..09}`, plus `Eye_L`, `Eye_R`, `Tip_0…Tip_7` and `Mouth`.

### Movement (the "chameleon tongue" equivalent)

- **Intro** ([`scene/intro.ts`](web/src/scene/intro.ts), [`scene/IntroBlur.tsx`](web/src/scene/IntroBlur.tsx)): the screen starts black. Four overlapping phases, each as see-through, out-of-focus shapes that sharpen as they settle: (1) front tentacles, then staggered back tentacles, tip first then in to the body (the rear tentacle 7 waits until the body is solid, so it never shows through it); (2) lower body (`Head` bone); (3) upper body (`Mantle` bone); (4) the eyes, which arrived closed with the lower body, open once the octopus is fully visible, and the menu labels follow (CSS blur). Blinking starts only after the intro. Per-vertex fade = skin-weighted blend of per-bone fades (smooth at joints). The skin is transparent, and a depth-only prepass copy of the body writes depth only for finished parts. During the intro the scene renders to a mipmapped target plus a fade mask, and a composite samples a mip level per pixel from the (blurred) mask; afterwards it renders directly. Reduced motion skips it.
- **Idle:** each tentacle chain gets a travelling sine wave (`angle_k = A·sin(t·ω − k·κ + phase_arm)`), with smaller amplitude near the root. The mantle breathes with the `Breathe` morph.
- **Attraction:** labels are centred on their tips. A tip near the pointer on screen is pulled towards it by up to 35% of the gap (Gaussian falloff, ~130 px radius), and its idle sway calms so it settles. Distant labels don't move. Solve with CCD over the 10 bones on top of the idle wave.
- **Body turn:** the `Head` bone (mantle and eyes) turns up to ~0.5 rad towards the pointer, smoothed. The arm roots counter-rotate 85% of that turn, so the tentacles and their labels stay roughly in place and attraction still works. The eyes also `lookAt` the pointer with clamped angles.
- **Rollover:** while a label is hovered or focused, nothing reaches for the pointer. The hovered tip is held where it was and the others keep their current pull, so the label can't slip out from under the cursor. The overlap pass never moves the hovered label. Its CSS glow brightens.

### Labels on the tentacles

- drei `<Html>` labels, one `<button>` per menu item, positioned each frame at `Tip_i`. The text stays sharp, can be translated, and works with the keyboard and screen readers.
- Hidden from view, also render a plain `<nav>` with the same 7 links. It works without WebGL and helps SEO.

### Eat sequence (on click or Enter)

1. Lock input. The chosen tentacle's IK target follows a Bezier arc from its tip downwards, then under the body to the mouth at the bottom centre (just below the `Head` bone's root), and the label rides along with it.
2. The other 6 tentacles recoil and curl in and down. This replaces the dragonflies flying away.
3. At the mouth, the label scales to 0. `Gulp` goes 0→1→0 over about 400 ms, the eyes squint (scale), and there are a few bubbles.
4. The camera eases so the octopus moves to the left third, like the chameleon on its branch. The content panel slides in from the right.
5. **Content panel:**
   - `men`: list of child items with thumbnails, plus a breadcrumb.
   - `vid`: `<video>` with mp4 and webm sources and the poster image.
   - `web`/`tex`: description, gallery (`<id>_1..n.jpg`), and the launch button (`pop` becomes `window.open` features).
   - `ima`: gallery only.
   - Language item: switch the language and rebuild the labels.
6. **Back (`other.back`):** the panel closes, the camera returns, the tentacles uncurl and the labels grow back in. Inside nested menus, Back goes up one level and the octopus stays fed.

### Polish

- `prefers-reduced-motion` disables idle sway and the eat arc, so clicks open content straight away.
- Touch: tap a tentacle label to select it. There's no hover follow, but the eyes follow the last touch.
- Device pixel ratio capped at 2, one key light plus a rim light, and a skin material with fresnel rim plus emissive to get close to Imogen's glow.

## Milestones and checks

| # | Milestone | Check | State |
|---|-----------|-------|-------|
| 1 | Mesh built in Blender | Viewport screenshot, 8 tentacles, saved | Done |
| 2 | Rig, weights, shape keys, tips | Pose test, reset, saved, commit `.blend` | Done |
| 3 | GLB exported and compressed | Loads in three.js, bones and morphs present, under 1 MB | Done (261 KB) |
| 4 | Web scaffold and scene | `npm run dev`, browser screenshot | Done |
| 5 | Idle, mouse follow, eyes | Mouse at 3 positions gives different poses | Done |
| 6 | 7 labels from data.json | Labels follow the tips, 8th tentacle bare | Done |
| 7 | Eat, panel, Back, i18n, routes | Every top-level item works; `/en/art/install/spark` plays the video | Done |
| 8 | Reduced motion, keyboard, touch, perf | Tab/Enter works, GLB under 1 MB, steady 60fps | Done |
