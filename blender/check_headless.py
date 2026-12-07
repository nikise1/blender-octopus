"""Headless check for the Blender scripts. It never touches the working octopus.blend.

    cp octopus.blend /tmp/oct_check.blend
    /Applications/Blender.app/Contents/MacOS/Blender -b /tmp/oct_check.blend \
        --python blender/check_headless.py -- "$PWD" /tmp/oct_check

It runs build -> rig -> rig (re-run must be safe) -> export (to /tmp/web/...), prints counts,
then renders /tmp/oct_check_rest.png and /tmp/oct_check_posed.png (3 arms bent, Gulp on).
"""
import math
import sys

import bpy
from mathutils import Quaternion, Vector

repo, out = sys.argv[sys.argv.index("--") + 1:][:2]
for script in ("build_octopus", "rig_octopus", "rig_octopus", "export_glb"):
    exec(open(f"{repo}/blender/{script}.py").read())

rig = bpy.data.objects["Octopus_Rig"]
body = bpy.data.objects["Octopus_Body"]
print("CHECK vertex groups:", len(body.vertex_groups))
print("CHECK shape keys:", [k.name for k in body.data.shape_keys.key_blocks])
print("CHECK unweighted verts:", sum(1 for v in body.data.vertices if not v.groups))
print("CHECK objects:", sorted(o.name for o in bpy.data.collections["Octopus"].objects))

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.color_type = "MATERIAL"
scene.render.resolution_x, scene.render.resolution_y = 900, 600
cam = bpy.data.objects.new("_check_cam", bpy.data.cameras.new("_check_cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, -8.5, 3.6)
cam.rotation_euler = (Vector((0, 0, 0.9)) - cam.location).to_track_quat("-Z", "Y").to_euler()


def render(name):
    scene.render.filepath = f"{out}_{name}.png"
    bpy.ops.render.render(write_still=True)


render("rest")
for arm, axis, angle in ((0, (1, 0, 0), 14), (3, (1, 0, 0), -12), (5, (0, 0, 1), 12)):
    for k in range(10):
        bone = rig.pose.bones[f"T{arm}_{k:02d}"]
        bone.rotation_mode = "QUATERNION"
        bone.rotation_quaternion = Quaternion(axis, math.radians(angle))
body.data.shape_keys.key_blocks["Gulp"].value = 1.0
bpy.context.view_layer.update()
tip = bpy.data.objects["Tip_3"].matrix_world.to_translation()
tail = rig.matrix_world @ rig.pose.bones["T3_09"].tail
print("CHECK Tip_3 follows bone tail:", (tip - tail).length < 1e-4)
render("posed")
