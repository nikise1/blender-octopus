"""Export the rigged octopus to web/public/models/octopus.glb (next to this .blend file).

Run after rig_octopus.py, from Blender's Python Console:
    exec(open("/Users/sehminik/test/blender-octopus/blender/export_glb.py").read())

No animations are exported: three.js drives the bones (IK, idle sway) and the Gulp/Breathe
shape keys at runtime. glTF is Y-up, so the octopus's front (-Y in Blender) becomes +Z.

Then compress (about 1.3 MB down to 260 KB). Use `meshopt` only: `optimize` prunes the Tip_*/Mouth
empties and merges the eyes, and the web app needs both.
    cd web/public/models && npx @gltf-transform/cli@4 meshopt octopus.glb octopus.glb
"""
import os

import bpy

RIG_NAME = "Octopus_Rig"
BODY_NAME = "Octopus_Body"
OUT_PATH = bpy.path.abspath("//web/public/models/octopus.glb")


def reset_pose():
    rig = bpy.data.objects[RIG_NAME]
    for bone in rig.pose.bones:
        bone.location = (0, 0, 0)
        bone.rotation_quaternion = (1, 0, 0, 0)
        bone.rotation_euler = (0, 0, 0)
        bone.scale = (1, 1, 1)
    for key in bpy.data.objects[BODY_NAME].data.shape_keys.key_blocks[1:]:
        key.value = 0.0


def main():
    if not bpy.data.filepath:
        raise RuntimeError("Save the .blend file first; the export path is relative to it.")
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    reset_pose()
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        use_selection=False,
        export_cameras=False,
        export_lights=False,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=False,
        export_extras=False,
    )
    print(f"Exported {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.0f} KB)")


main()
