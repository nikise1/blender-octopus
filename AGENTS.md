# AGENTS.md

## Git

- Don't work on the `main` branch. Before making changes, create or switch to a feature branch (for example `feature/<topic>`), and commit there. `main` should stay identical to `origin/main`.
- Pull requests also get merged on GitHub, so `origin/main` can move ahead. To merge a branch, run `git fetch`, rebase the branch onto `origin/main`, rebuild, then fast-forward `main` and push it.

## Blender

- Blender 5.3.0 runs on macOS. Control it through its UI with Computer Use. No direct scripting or socket bridge is set up.
- Blender draws its own UI, so the accessibility tree only shows the window frame. Take a screenshot to find what to click.
- The most reliable way to make changes is the Python Console in the **Scripting** workspace. Click the `>>>` prompt, type a `bpy` command, then press Return.
  - Add object: `bpy.ops.mesh.primitive_cone_add(vertices=4)` makes a square pyramid.
  - Rename: `bpy.data.objects["Old"].name = "New"`
  - Move: `bpy.data.objects["Name"].location = (0, 0, 0)`
  - Delete: `bpy.data.objects.remove(bpy.data.objects["Name"], do_unlink=True)`
  - Check: `print("Name" in bpy.data.objects)`
- After each change, take a screenshot and check the Outliner (top right) or the console output.
- Useful shortcuts in the 3D viewport: `F3` opens operator search and `F9` reopens the last operator's settings.
- Blender often blocks automated input with "user input detected" or "focus guard" errors. Read the UI state again, wait, or ask the user to stop using Blender, then retry once.
- Ask the user before deleting objects.
- Computer Use input often reports success without reaching Blender, which sends keys to the area under the real mouse pointer. If a typed command doesn't show in the console, apply the `blender/*.py` scripts headless to `octopus.blend` instead (see "How Blender changes are applied" in `PLAN.md`), then ask the user to use File > Revert in Blender.

## Web

- The site lives in `web/` (Vite, React, React Three Fiber). Run `npm run dev` to develop and `npm run build` to type-check and build. Run npm commands from `web/`; the repo root has no `package.json`.
- The intro timeline in `web/src/scene/intro.ts` has a test with no npm script. From `web/`, run `node --experimental-strip-types --test test/intro.test.mjs`.
- To check the intro in the browser, reload the page fully, because hot reload doesn't replay it and can leave the scene blank. Then take screenshots at set times after the load.
- Vite allows only one dev server per project. If `npm run dev` reports another dev process, use the URL it prints (usually http://localhost:5179/) instead of starting a second one.
- `npm run lint` runs oxlint. The project doesn't use Prettier, so don't reformat files with it.
- The intro timeline (tentacles, body, eyes, labels, background, camera) is in `web/src/scene/intro.ts`. The camera move is `IntroCamera` in `web/src/scene/Scene.tsx`, which also sets the resting camera distance and angle.
- To check the intro, reload the page and take screenshots about 0.25 s apart, since a single screenshot misses most of it. The menu labels only finish fading in after about 5 s.
- After exporting `web/public/models/octopus.glb`, compress it with `npx @gltf-transform/cli@4 meshopt`, not `optimize`, which drops the `Tip_*` and `Mouth` empties the app needs.

## Saving

- The working file is `octopus.blend` in this folder. If the window title starts with `*`, there are unsaved changes.
- Save after each completed change, and before any risky step such as deleting objects: `bpy.ops.wm.save_mainfile()`
- Each save keeps the previous version as `octopus.blend1`, so the last save can be undone. These backups are ignored by git.
- Commit `octopus.blend` at milestones, not after every save. The file is binary, so git stores a full copy each time.
