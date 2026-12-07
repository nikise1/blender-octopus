"""Build the octopus meshes in the "Octopus" collection.

Run from Blender's Python Console:
    exec(open("/Users/sehminik/test/blender-octopus/blender/build_octopus.py").read())

Safe to re-run: it only removes and rebuilds objects inside the "Octopus" collection.
Blender is Z-up and the octopus faces -Y, which becomes +Z (towards the camera) in glTF/three.js.
"""
import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.geometry import interpolate_bezier

COLL_NAME = "Octopus"
BACK_ARM = 7
BONES_PER_ARM = 10
# Arms 0-6 run left to right across the front (they carry the 7 menu items); arm 7 sits at the back.
ARM_ANGLES = [135 + 45 * i for i in range(7)] + [90]
ARM_PROFILE = [  # (radial distance, height) from root to curled tip
    (0.30, 0.70), (0.70, 0.38), (1.20, 0.12), (1.75, 0.04),
    (2.20, 0.16), (2.50, 0.45), (2.48, 0.78), (2.28, 0.92),
]
ARM_TAPER = [1.0, 0.86, 0.68, 0.52, 0.40, 0.30, 0.22, 0.17]
ARM_RADIUS = 0.19
EYE_POS = Vector((0.34, -0.42, 1.04))
VOXEL_SIZE = 0.024
DECIMATE_RATIO = 0.28


def get_collection():
    coll = bpy.data.collections.get(COLL_NAME)
    if coll is None:
        coll = bpy.data.collections.new(COLL_NAME)
        bpy.context.scene.collection.children.link(coll)
    for obj in list(coll.objects):
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
            elif isinstance(data, bpy.types.Armature):
                bpy.data.armatures.remove(data)
    return coll


def set_input(node, name, value):
    if name in node.inputs:
        node.inputs[name].default_value = value


def get_material(name, color, roughness, emission=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if not mat.node_tree:
        mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    set_input(bsdf, "Base Color", (*color, 1.0))
    set_input(bsdf, "Roughness", roughness)
    set_input(bsdf, "Emission Color", (*color, 1.0))
    set_input(bsdf, "Emission Strength", emission)
    mat.diffuse_color = (*color, 1.0)
    return mat


def tentacle_mesh(index):
    rng = random.Random(index * 7 + 3)
    angle = math.radians(ARM_ANGLES[index])
    radial = Vector((math.cos(angle), math.sin(angle), 0.0))
    tangent = Vector((-math.sin(angle), math.cos(angle), 0.0))
    length = 0.85 if index == BACK_ARM else 1.0
    sway = rng.uniform(-0.3, 0.3)
    lift = rng.uniform(-0.12, 0.12)

    curve = bpy.data.curves.new(f"TentacleCurve_{index}", "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 10
    curve.bevel_depth = ARM_RADIUS
    curve.bevel_resolution = 4
    curve.use_fill_caps = True
    curve.twist_mode = "MINIMUM"
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(ARM_PROFILE) - 1)
    last = len(ARM_PROFILE) - 1
    for k, ((r, z), point) in enumerate(zip(ARM_PROFILE, spline.bezier_points)):
        f = k / last
        pos = radial * (r * length) + tangent * (sway * f * f) + Vector((0, 0, z + lift * f))
        point.co = pos
        point.handle_left_type = point.handle_right_type = "AUTO"
        point.radius = ARM_TAPER[k]

    centreline = resample(bezier_polyline(spline), BONES_PER_ARM + 1)
    obj = bpy.data.objects.new(f"_tmp_tentacle_{index}", curve)
    bpy.context.scene.collection.objects.link(obj)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)
    return mesh, centreline


def bezier_polyline(spline, resolution=24):
    pts = spline.bezier_points
    line = [pts[0].co.copy()]
    for a, b in zip(pts[:-1], pts[1:]):
        line += interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, resolution)[1:]
    return line


def resample(line, count):
    """Return `count` points spaced evenly along the polyline's length."""
    lengths = [0.0]
    for a, b in zip(line[:-1], line[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1]
    out, seg = [], 0
    for n in range(count):
        target = total * n / (count - 1)
        while seg < len(line) - 2 and lengths[seg + 1] < target:
            seg += 1
        span = lengths[seg + 1] - lengths[seg]
        t = 0.0 if span == 0 else (target - lengths[seg]) / span
        out.append(line[seg].lerp(line[seg + 1], min(max(t, 0.0), 1.0)))
    return out


def add_sphere(bm, radius, location, scale=(1, 1, 1), rotation=(0, 0, 0), segments=32, rings=16):
    matrix = (
        Matrix.Translation(location)
        @ Euler(rotation).to_matrix().to_4x4()
        @ Matrix.Diagonal((*scale, 1.0))
    )
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius, matrix=matrix)


def smooth_shade(mesh):
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def build_body(coll, skin):
    bm = bmesh.new()
    add_sphere(bm, 0.62, (0, 0.02, 0.86), scale=(1.0, 0.95, 0.8))  # head, where arms and eyes join
    add_sphere(bm, 0.82, (0, 0.28, 1.78), scale=(0.86, 0.96, 1.22), rotation=(math.radians(-20), 0, 0))  # mantle
    for side in (-1, 1):  # eye socket bumps
        add_sphere(bm, 0.22, (side * EYE_POS.x, EYE_POS.y + 0.08, EYE_POS.z), segments=24, rings=12)
    centrelines = []
    for i in range(len(ARM_ANGLES)):
        arm, centreline = tentacle_mesh(i)
        centrelines.append(centreline)
        bm.from_mesh(arm)
        bpy.data.meshes.remove(arm)

    raw = bpy.data.meshes.new("_tmp_body_raw")
    bm.to_mesh(raw)
    bm.free()

    # Voxel remesh fuses head, mantle and arms into one organic skin, then decimate keeps it web-sized.
    tmp_obj = bpy.data.objects.new("_tmp_body", raw)
    coll.objects.link(tmp_obj)
    remesh = tmp_obj.modifiers.new("Remesh", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = VOXEL_SIZE
    smooth = tmp_obj.modifiers.new("Smooth", "SMOOTH")
    smooth.factor = 0.5
    smooth.iterations = 4
    decimate = tmp_obj.modifiers.new("Decimate", "DECIMATE")
    decimate.ratio = DECIMATE_RATIO
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(tmp_obj.evaluated_get(depsgraph))
    mesh.name = "Octopus_Body"
    bpy.data.objects.remove(tmp_obj, do_unlink=True)
    bpy.data.meshes.remove(raw)

    mesh.materials.append(skin)
    smooth_shade(mesh)
    body = bpy.data.objects.new("Octopus_Body", mesh)
    coll.objects.link(body)
    # The rig script reads these to place one bone chain along each arm.
    for i, centreline in enumerate(centrelines):
        body[f"arm_{i}"] = [c for p in centreline for c in p]
    return body


def build_eye(coll, side, white, pupil):
    name = "Eye_L" if side > 0 else "Eye_R"  # Blender's +X is the octopus's left
    bm = bmesh.new()
    add_sphere(bm, 0.17, (0, 0, 0), segments=24, rings=12)
    pupil_start = len(bm.faces)
    add_sphere(bm, 0.1, (0, -0.15, 0), scale=(1.0, 0.5, 1.0), segments=20, rings=10)
    bm.faces.ensure_lookup_table()
    for face in list(bm.faces)[pupil_start:]:
        face.material_index = 1
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(white)
    mesh.materials.append(pupil)
    smooth_shade(mesh)
    eye = bpy.data.objects.new(name, mesh)
    eye.location = (side * EYE_POS.x, EYE_POS.y, EYE_POS.z)
    coll.objects.link(eye)
    return eye


def main():
    coll = get_collection()
    skin = get_material("Skin", (0.48, 0.16, 0.55), 0.45, emission=0.12)
    white = get_material("EyeWhite", (0.95, 0.93, 0.97), 0.2)
    pupil = get_material("Pupil", (0.05, 0.02, 0.12), 0.1)
    body = build_body(coll, skin)
    build_eye(coll, 1, white, pupil)
    build_eye(coll, -1, white, pupil)
    print(f"Octopus built: {len(body.data.polygons)} faces in Octopus_Body")


main()
