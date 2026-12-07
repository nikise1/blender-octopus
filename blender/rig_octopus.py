"""Rig the octopus: armature, skin weights, shape keys, and tip/mouth markers.

Run after build_octopus.py, from Blender's Python Console:
    exec(open("/Users/sehminik/test/blender-octopus/blender/rig_octopus.py").read())

Safe to re-run: it only replaces the rig, markers, weights and shape keys it created.
"""
import math

import bpy
from mathutils import Matrix, Vector

COLL_NAME = "Octopus"
RIG_NAME = "Octopus_Rig"
BODY_NAME = "Octopus_Body"
EYE_NAMES = ("Eye_L", "Eye_R")
N_ARMS = 8
BONES_PER_ARM = 10
ARM_RADIUS = 0.19
HEAD_BONE = (Vector((0, 0, 0.45)), Vector((0, 0, 1.15)), 0.6)  # head, tail, body radius
MANTLE_BONE = (Vector((0, 0.05, 1.15)), Vector((0, 0.55, 2.75)), 0.75)
MOUTH_POS = Vector((0, -0.32, 0.52))
MARKERS = [f"Tip_{i}" for i in range(N_ARMS)] + ["Mouth"]


def arm_bone_name(arm, k):
    return f"T{arm}_{k:02d}"


def remove_object(name):
    obj = bpy.data.objects.get(name)
    if obj is None:
        return
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if isinstance(data, bpy.types.Armature) and data.users == 0:
        bpy.data.armatures.remove(data)


def unparent_keep_world(obj):
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_world = world


def clear_previous(body, eyes):
    for eye in eyes:
        unparent_keep_world(eye)
    for name in MARKERS + [RIG_NAME]:
        remove_object(name)
    body.parent = None
    body.modifiers.clear()
    body.vertex_groups.clear()
    if body.data.shape_keys:
        body.shape_key_clear()


def ensure_object_mode():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def arm_centreline(body, arm):
    flat = list(body[f"arm_{arm}"])
    return [Vector(flat[i:i + 3]) for i in range(0, len(flat), 3)]


def build_armature(coll, body):
    data = bpy.data.armatures.new(RIG_NAME)
    rig = bpy.data.objects.new(RIG_NAME, data)
    coll.objects.link(rig)
    rig.show_in_front = True
    data.display_type = "STICK"

    ensure_object_mode()
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = data.edit_bones
    root = bones.new("Root")
    root.head, root.tail = (0, 0, 0), (0, 0, 0.3)
    root.use_deform = False
    head = bones.new("Head")
    head.head, head.tail = HEAD_BONE[0], HEAD_BONE[1]
    head.parent = root
    mantle = bones.new("Mantle")
    mantle.head, mantle.tail = MANTLE_BONE[0], MANTLE_BONE[1]
    mantle.parent = head
    for arm in range(N_ARMS):
        pts = arm_centreline(body, arm)
        parent = head
        for k in range(BONES_PER_ARM):
            bone = bones.new(arm_bone_name(arm, k))
            bone.head, bone.tail = pts[k], pts[k + 1]
            bone.parent = parent
            bone.use_connect = k > 0
            parent = bone
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def bone_tail_world(rig, bone_name):
    bone = rig.data.bones[bone_name]
    return rig.matrix_world @ bone.matrix_local @ Matrix.Translation((0, bone.length, 0))


def parent_to_bone(obj, rig, bone_name, world_pos=None):
    """Parent obj to a bone. Keeps world_pos (or obj's current position) as its rest location."""
    world = Matrix.Translation(world_pos) if world_pos is not None else obj.matrix_world.copy()
    obj.parent = rig
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = bone_tail_world(rig, bone_name).inverted()
    obj.matrix_basis = world


def add_marker(coll, name, size):
    marker = bpy.data.objects.new(name, None)
    marker.empty_display_type = "SPHERE"
    marker.empty_display_size = size
    coll.objects.link(marker)
    return marker


def segment_distance(p, a, ab, len_sq):
    t = max(0.0, min(1.0, (p - a).dot(ab) / len_sq))
    return (p - (a + ab * t)).length, t


def skin_weights(body, rig):
    """Distance-based skinning: each vertex follows its nearest bone, blended across joints."""
    segments = {}
    for bone in rig.data.bones:
        if not bone.use_deform:
            continue
        a, b = bone.head_local.copy(), bone.tail_local.copy()
        if bone.name == "Head":
            radius = HEAD_BONE[2]
        elif bone.name == "Mantle":
            radius = MANTLE_BONE[2]
        else:
            k = int(bone.name.split("_")[1])
            radius = ARM_RADIUS * (1.0 - 0.8 * (k + 0.5) / BONES_PER_ARM)
        segments[bone.name] = (a, b - a, max((b - a).length_squared, 1e-8), radius)

    arm_angles = []
    for arm in range(N_ARMS):
        tip = segments[arm_bone_name(arm, BONES_PER_ARM - 1)][0]
        arm_angles.append(math.atan2(tip.y, tip.x))

    groups = {name: body.vertex_groups.new(name=name) for name in segments}
    for v in body.data.vertices:
        p = v.co
        radial = math.hypot(p.x, p.y)
        angle = math.atan2(p.y, p.x)
        candidates = ["Head", "Mantle"]
        for arm, arm_angle in enumerate(arm_angles):
            diff = abs((angle - arm_angle + math.pi) % (2 * math.pi) - math.pi)
            if radial < 0.45 or diff < math.radians(40):
                candidates += [arm_bone_name(arm, k) for k in range(BONES_PER_ARM)]

        best, best_n, best_t = None, float("inf"), 0.0
        scores = {}
        for name in candidates:
            a, ab, len_sq, radius = segments[name]
            d, t = segment_distance(p, a, ab, len_sq)
            n = d / radius
            scores[name] = n
            if n < best_n:
                best, best_n, best_t = name, n, t

        weights = {}
        if best in ("Head", "Mantle"):
            inv = {name: 1.0 / (scores[name] ** 4 + 1e-6) for name in ("Head", "Mantle")}
            total = sum(inv.values())
            weights = {name: w / total for name, w in inv.items()}
        else:
            arm, k = (int(x) for x in best[1:].split("_"))
            if best_t < 0.5:
                other = "Head" if k == 0 else arm_bone_name(arm, k - 1)
                w_other = 0.5 - best_t
            elif k < BONES_PER_ARM - 1:
                other = arm_bone_name(arm, k + 1)
                w_other = best_t - 0.5
            else:
                other, w_other = None, 0.0
            weights[best] = 1.0 - w_other
            if other:
                weights[other] = w_other
        for name, w in weights.items():
            if w > 0.001:
                groups[name].add([v.index], w, "REPLACE")

    modifier = body.modifiers.new("Armature", "ARMATURE")
    modifier.object = rig
    body.parent = rig
    body.matrix_parent_inverse = Matrix.Identity(4)


def smooth_falloff(distance, radius):
    x = max(0.0, 1.0 - distance / radius)
    return x * x * (3 - 2 * x)


def add_shape_keys(body):
    basis = body.shape_key_add(name="Basis", from_mix=False)
    gulp = body.shape_key_add(name="Gulp", from_mix=False)
    breathe = body.shape_key_add(name="Breathe", from_mix=False)
    throat = Vector((0, -0.1, 0.72))
    mantle_centre = Vector((0, 0.28, 1.78))
    for i, v in enumerate(basis.data):
        p = v.co
        out = Vector((p.x, p.y, 0.0))
        if out.length > 1e-6:
            gulp.data[i].co = p + out.normalized() * 0.18 * smooth_falloff((p - throat).length, 0.8)
        from_centre = p - mantle_centre
        if from_centre.length > 1e-6:
            breathe.data[i].co = p + from_centre.normalized() * 0.07 * smooth_falloff(from_centre.length, 1.3)


def main():
    coll = bpy.data.collections[COLL_NAME]
    body = bpy.data.objects[BODY_NAME]
    eyes = [bpy.data.objects[name] for name in EYE_NAMES]
    ensure_object_mode()
    bpy.context.view_layer.update()  # matrix_world is stale until the depsgraph has been evaluated
    clear_previous(body, eyes)
    bpy.context.view_layer.update()
    rig = build_armature(coll, body)
    skin_weights(body, rig)
    add_shape_keys(body)
    for eye in eyes:
        parent_to_bone(eye, rig, "Head")
    for arm in range(N_ARMS):
        tip = add_marker(coll, f"Tip_{arm}", 0.08)
        last = arm_bone_name(arm, BONES_PER_ARM - 1)
        parent_to_bone(tip, rig, last, world_pos=bone_tail_world(rig, last).to_translation())
    mouth = add_marker(coll, "Mouth", 0.12)
    parent_to_bone(mouth, rig, "Head", world_pos=MOUTH_POS)
    print(f"Octopus rigged: {len(rig.data.bones)} bones, shape keys Gulp/Breathe, markers Tip_0..7 + Mouth")


main()
