"""Builds the room's authored props in Blender, bakes their materials, and
writes one GLB each.

    blender -b --factory-startup --python scripts/blender/props.py -- \
        --only trophy --out /tmp/props [--samples 32]

`pnpm generate:blender-props` runs this and then compresses the result into
public/models (scripts/generate/blender-props.mjs).

Every prop is a drop-in for the CC0 model it replaces: same bounding box, same
bottom-at-origin seat, same front. The room's scales, physics hulls, insect
perches and boot silhouettes were all measured against those boxes.

Blender is Z up with the front at -Y; the glTF exporter turns that into the
room's Y up with the front at +Z. So a room size (w, h, d) is (x, z, y) here.

Materials are procedural Principled shaders. Each prop's shaders are baked into
one base colour, one normal and one occlusion/roughness/metalness texture, and
the shipped GLB carries a single material that reads them.
"""

import argparse
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- scene helpers


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = device.type == "METAL"
        scene.cycles.device = "GPU"
    except TypeError:
        scene.cycles.device = "CPU"
    return scene


def link(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def from_bmesh(name, bm, material, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    for polygon in mesh.polygons:
        polygon.use_smooth = smooth
    return link(name, mesh)


def modify(obj, kind, **settings):
    modifier = obj.modifiers.new(kind, kind)
    for key, value in settings.items():
        setattr(modifier, key, value)
    return modifier


def bevel(obj, width, segments=2, angle=30):
    modify(
        obj,
        "BEVEL",
        width=width,
        segments=segments,
        limit_method="ANGLE",
        angle_limit=math.radians(angle),
        harden_normals=True,
    )


def box(name, size, center, material, bevel_width=0.0, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    obj = from_bmesh(name, bm, material)
    if bevel_width:
        bevel(obj, bevel_width, segments)
    return obj


def lathe(name, profile, material, steps=48, axis="Z", cap=False):
    """Revolve (radius, height) points. A repeated point keeps a hard edge."""
    bm = bmesh.new()
    rings = []
    for radius, height in profile:
        if radius < 1e-6:
            rings.append([bm.verts.new((0, 0, height))])
            continue
        rings.append(
            [
                bm.verts.new(
                    (
                        radius * math.cos(2 * math.pi * i / steps),
                        radius * math.sin(2 * math.pi * i / steps),
                        height,
                    )
                )
                for i in range(steps)
            ]
        )
    for lower, upper in zip(rings, rings[1:]):
        if len(lower) == 1 and len(upper) == 1:
            continue
        for i in range(steps):
            j = (i + 1) % steps
            if len(lower) == 1:
                bm.faces.new((lower[0], upper[j], upper[i]))
            elif len(upper) == 1:
                bm.faces.new((lower[i], lower[j], upper[0]))
            else:
                bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    if cap:
        for ring in (rings[0], rings[-1]):
            if len(ring) > 1:
                bm.faces.new(ring)
    if axis == "X":
        bmesh.ops.rotate(
            bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, "Y")
        )
    return from_bmesh(name, bm, material)


def sweep(name, points, radii, material, sides=10, flatten=1.0):
    """A tube through points, with a radius at each, for handles and wires."""
    bm = bmesh.new()
    rings = []
    side = Vector((0, 1, 0))
    for index, point in enumerate(points):
        before = points[max(0, index - 1)]
        after = points[min(len(points) - 1, index + 1)]
        tangent = (Vector(after) - Vector(before)).normalized()
        across = tangent.cross(side).normalized()
        rings.append(
            [
                bm.verts.new(
                    Vector(point)
                    + across * math.cos(2 * math.pi * i / sides) * radii[index]
                    + side
                    * math.sin(2 * math.pi * i / sides)
                    * radii[index]
                    * flatten
                )
                for i in range(sides)
            ]
        )
    for lower, upper in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return from_bmesh(name, bm, material)


def catmull(points, per_segment):
    padded = [points[0], *points, points[-1]]
    result = []
    for i in range(1, len(padded) - 2):
        p0, p1, p2, p3 = (Vector(padded[k]) for k in range(i - 1, i + 3))
        for step in range(per_segment):
            t = step / per_segment
            result.append(
                0.5
                * (
                    2 * p1
                    + (p2 - p0) * t
                    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                    + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t
                )
            )
    result.append(Vector(points[-1]))
    return result


def text(name, body, size, location, material, depth=0.0, rotation=None):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.extrude = depth
    curve.resolution_u = 2
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation or (math.pi / 2, 0, 0)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj)
    mesh.transform(obj.matrix_world)
    bpy.data.objects.remove(obj)
    mesh.materials.clear()
    mesh.materials.append(material)
    return link(name, mesh)


# ------------------------------------------------------------ material helpers


class Shader:
    """A Principled material with the few node chains the props share."""

    def __init__(self, name, color, roughness, metallic=0.0):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.nodes = self.material.node_tree.nodes
        self.links = self.material.node_tree.links
        self.bsdf = next(n for n in self.nodes if n.type == "BSDF_PRINCIPLED")
        self.bsdf.inputs["Metallic"].default_value = metallic
        self.coord = self.nodes.new("ShaderNodeTexCoord").outputs["Object"]
        self.color = self.value_color(color)
        self.roughness = self.value(roughness)
        self.metallic = self.value(metallic)
        self.height = None

    def value(self, number):
        node = self.nodes.new("ShaderNodeValue")
        node.outputs[0].default_value = number
        return node.outputs[0]

    def value_color(self, color):
        node = self.nodes.new("ShaderNodeRGB")
        node.outputs[0].default_value = (*srgb(color), 1)
        return node.outputs[0]

    def math(self, op, a, b, clamp=False):
        node = self.nodes.new("ShaderNodeMath")
        node.operation = op
        node.use_clamp = clamp
        for socket, value in zip(node.inputs, (a, b)):
            if isinstance(value, (int, float)):
                socket.default_value = value
            else:
                self.links.new(value, socket)
        return node.outputs[0]

    def ramp(self, value, low, high):
        node = self.nodes.new("ShaderNodeMapRange")
        node.clamp = True
        self.links.new(value, node.inputs["Value"])
        node.inputs["From Min"].default_value = low
        node.inputs["From Max"].default_value = high
        return node.outputs["Result"]

    def noise(self, scale, detail=4.0, stretch=(1, 1, 1)):
        mapping = self.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = stretch
        self.links.new(self.coord, mapping.inputs["Vector"])
        node = self.nodes.new("ShaderNodeTexNoise")
        node.inputs["Scale"].default_value = scale
        node.inputs["Detail"].default_value = detail
        self.links.new(mapping.outputs["Vector"], node.inputs["Vector"])
        return next(o for o in node.outputs if o.type == "VALUE")

    def edge_wear(self, radius, low=0.02, high=0.25):
        """1 on worn convex edges, 0 on flats: the bevelled normal against
        the true one."""
        bev = self.nodes.new("ShaderNodeBevel")
        bev.samples = 8
        bev.inputs["Radius"].default_value = radius
        geometry = self.nodes.new("ShaderNodeNewGeometry")
        dot = self.nodes.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        self.links.new(bev.outputs["Normal"], dot.inputs[0])
        self.links.new(geometry.outputs["Normal"], dot.inputs[1])
        return self.ramp(self.math("SUBTRACT", 1.0, dot.outputs["Value"]), low, high)

    def cavity(self, distance):
        """1 in creases, 0 in the open."""
        ao = self.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 16
        ao.inputs["Distance"].default_value = distance
        return self.math("SUBTRACT", 1.0, ao.outputs["AO"], clamp=True)

    def mix_color(self, factor, color):
        node = self.nodes.new("ShaderNodeMix")
        node.data_type = "RGBA"
        self.links.new(factor, node.inputs["Factor"])
        colors = [s for s in node.inputs if s.type == "RGBA"]
        self.links.new(self.color, colors[0])
        colors[1].default_value = (*srgb(color), 1)
        self.color = next(o for o in node.outputs if o.type == "RGBA")

    def mix_value(self, channel, factor, target):
        current = getattr(self, channel)
        delta = self.math("SUBTRACT", target, current)
        setattr(
            self,
            channel,
            self.math("ADD", current, self.math("MULTIPLY", delta, factor)),
        )

    def bump(self, height, distance):
        scaled = self.math("MULTIPLY", height, distance)
        self.height = (
            scaled if self.height is None else self.math("ADD", self.height, scaled)
        )

    def finish(self):
        self.links.new(self.color, self.bsdf.inputs["Base Color"])
        self.links.new(self.roughness, self.bsdf.inputs["Roughness"])
        self.links.new(self.metallic, self.bsdf.inputs["Metallic"])
        if self.height is not None:
            node = self.nodes.new("ShaderNodeBump")
            node.inputs["Strength"].default_value = 1.0
            node.inputs["Distance"].default_value = 1.0
            self.links.new(self.height, node.inputs["Height"])
            self.links.new(node.outputs["Normal"], self.bsdf.inputs["Normal"])
        self.material["bake"] = True
        BAKES[self.material.name] = self
        return self.material


BAKES = {}


def srgb(color):
    if not isinstance(color, str):
        return color
    channels = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels
    )


# ----------------------------------------------------------------------- props

# Not 1.0, on purpose. The room's reflection probe is three soft lights on
# black, so a true metal has almost nothing to reflect and renders black. The
# iPhone hit the same wall. At this level the lamps still shape the surface and
# the diffuse share keeps its colour, day and night.
ROOM_METAL = 0.4


def trophy():
    """0.1652 x 0.2923 x 0.1186, walnut plinth under a spun brass cup."""
    brass = Shader("Brass", "#e6c17c", 0.22, ROOM_METAL)
    # Spinning on the lathe leaves fine rings; handling dulls the belly.
    brass.bump(brass.noise(900, 2, (0.02, 0.02, 1)), 0.00006)
    brass.mix_value("roughness", brass.ramp(brass.noise(22, 5), 0.45, 0.75), 0.36)
    brass.mix_color(brass.ramp(brass.noise(14, 6), 0.52, 0.8), "#cfa862")
    crease = brass.ramp(brass.cavity(0.012), 0.35, 0.85)
    brass.mix_color(crease, "#4a3014")
    brass.mix_value("roughness", crease, 0.62)
    brass = brass.finish()

    walnut = Shader("Walnut", "#6b402a", 0.42)
    grain = walnut.noise(60, 8, (0.35, 6, 6))
    walnut.mix_color(walnut.ramp(grain, 0.42, 0.68), "#3f2417")
    walnut.mix_color(walnut.edge_wear(0.0022), "#96684a")
    walnut.mix_value("roughness", walnut.ramp(grain, 0.4, 0.7), 0.58)
    walnut.bump(grain, 0.00018)
    walnut = walnut.finish()

    plate = Shader("Plate", "#e6c988", 0.34, ROOM_METAL)
    plate.bump(plate.noise(700, 2, (0.03, 1, 1)), 0.00004)
    plate.mix_color(plate.ramp(plate.cavity(0.004), 0.3, 0.8), "#6d4d20")
    plate = plate.finish()
    ink = Shader("Engraving", "#2a1c0d", 0.7).finish()

    box("base-foot", (0.1652, 0.1186, 0.0085), (0, 0, 0.00425), walnut, 0.0016, 3)
    box("base", (0.1500, 0.1034, 0.0235), (0, 0, 0.01975), walnut, 0.0028, 3)
    box("base-cap", (0.1300, 0.0860, 0.0062), (0, 0, 0.0341), walnut, 0.0020, 3)
    box("plate", (0.0720, 0.0016, 0.0142), (0, -0.0523, 0.0198), plate, 0.0005, 2)
    # Three engraved rules rather than words: the prop has no authored text.
    for row, width in enumerate((0.044, 0.056, 0.032)):
        box(
            f"rule-{row}",
            (width, 0.0003, 0.0011),
            (0, -0.05318, 0.0238 - row * 0.0040),
            ink,
        )

    # One continuous spun profile: foot, stem with two collars, bowl, rolled
    # lip, then back down the inside so the cup is hollow.
    outside = [
        (0.0405, 0.0372),
        (0.0412, 0.0384),
        (0.0408, 0.0400),
        (0.0380, 0.0420),
        (0.0318, 0.0462),
        (0.0240, 0.0525),
        (0.0172, 0.0600),
        (0.0131, 0.0680),
        (0.0118, 0.0745),
        (0.0134, 0.0768),
        (0.0150, 0.0790),
        (0.0134, 0.0812),
        (0.0110, 0.0832),
        (0.0101, 0.0890),
        (0.0106, 0.0965),
        (0.0130, 0.0992),
        (0.0142, 0.1012),
        (0.0130, 0.1034),
        (0.0128, 0.1052),
        (0.0190, 0.1110),
        (0.0272, 0.1215),
        (0.0345, 0.1350),
        (0.0402, 0.1510),
        (0.0444, 0.1690),
        (0.0476, 0.1890),
        (0.0500, 0.2120),
        (0.0518, 0.2380),
        (0.0531, 0.2620),
        (0.0541, 0.2790),
        (0.0556, 0.2840),
        (0.0578, 0.2872),
        (0.0586, 0.2898),
        (0.0578, 0.2918),
        (0.0560, 0.2923),
        (0.0540, 0.2912),
        (0.0526, 0.2880),
        (0.0516, 0.2790),
        (0.0494, 0.2380),
        (0.0450, 0.1890),
        (0.0374, 0.1510),
        (0.0240, 0.1240),
        (0.0, 0.1160),
    ]
    lathe("cup", [(0.0, 0.0372), *outside], brass, steps=56)
    # A raised band where a maker would put one, on the widest part.
    lathe(
        "band",
        [
            (0.0496, 0.2130),
            (0.0520, 0.2140),
            (0.0526, 0.2160),
            (0.0528, 0.2185),
            (0.0524, 0.2205),
            (0.0506, 0.2215),
        ],
        brass,
        steps=56,
    )
    for sign in (-1, 1):
        path = catmull(
            [
                (sign * 0.0405, 0, 0.1535),
                (sign * 0.0500, 0, 0.1600),
                (sign * 0.0640, 0, 0.1830),
                (sign * 0.0745, 0, 0.2160),
                (sign * 0.0778, 0, 0.2480),
                (sign * 0.0730, 0, 0.2690),
                (sign * 0.0630, 0, 0.2740),
                (sign * 0.0525, 0, 0.2660),
            ],
            4,
        )
        radii = [
            0.0033 + 0.0015 * math.sin(math.pi * i / (len(path) - 1))
            for i in range(len(path))
        ]
        sweep(f"handle{sign}", path, radii, brass, sides=10, flatten=1.35)


def dumbbell():
    """0.4666 long, 0.1590 tall, 0.1837 deep: rubber hex heads on a chromed,
    knurled handle. The flats stay at the source's height, since two insect
    perches rest on them."""
    rubber = Shader("Rubber", "#35363a", 0.6)
    rubber.bump(rubber.noise(420, 3), 0.00022)
    rubber.mix_color(rubber.ramp(rubber.noise(18, 6), 0.5, 0.8), "#424244")
    # Chalk and floor dust settle in the lettering and scuff the corners.
    rubber.mix_color(rubber.edge_wear(0.0035), "#77746e")
    rubber.mix_value("roughness", rubber.edge_wear(0.0035), 0.82)
    rubber.mix_color(rubber.ramp(rubber.cavity(0.006), 0.4, 0.9), "#4d4945")
    rubber = rubber.finish()

    paint = Shader("Lettering", "#dedbd2", 0.66)
    paint.mix_color(paint.ramp(paint.noise(70, 6), 0.52, 0.66), "#a5a29a")
    paint = paint.finish()

    chrome = Shader("Chrome", "#c9cdd1", 0.24, ROOM_METAL)
    chrome.mix_value("roughness", chrome.ramp(chrome.noise(30, 6), 0.45, 0.75), 0.4)
    chrome.mix_color(chrome.ramp(chrome.cavity(0.006), 0.3, 0.8), "#3f3b37")
    chrome = chrome.finish()

    knurl = Shader("Knurl", "#b4b7ba", 0.42, ROOM_METAL)
    knurl.mix_color(knurl.ramp(knurl.cavity(0.0022), 0.25, 0.7), "#2b2927")
    knurl.mix_value("roughness", knurl.ramp(knurl.cavity(0.0022), 0.25, 0.7), 0.7)
    # Diamond knurl: two opposed helices cut around the handle axis (x).
    split = knurl.nodes.new("ShaderNodeSeparateXYZ")
    knurl.links.new(knurl.coord, split.inputs[0])
    angle = knurl.math(
        "ARCTAN2",
        split.outputs["Y"],
        knurl.math("SUBTRACT", split.outputs["Z"], 0.0795),
    )
    ridges = []
    for direction in (1, -1):
        phase = knurl.math(
            "ADD",
            knurl.math("MULTIPLY", split.outputs["X"], 620 * direction),
            knurl.math("MULTIPLY", angle, 11),
        )
        ridges.append(knurl.math("ABSOLUTE", knurl.math("SINE", phase, 0), 0))
    diamonds = knurl.math("MINIMUM", *ridges)
    knurl.bump(diamonds, 0.0016)
    groove = knurl.ramp(diamonds, 0.35, 0.05)
    knurl.mix_color(groove, "#37342f")
    knurl.mix_value("roughness", groove, 0.68)
    knurl = knurl.finish()

    apothem = 0.0795
    circum = apothem / math.cos(math.pi / 6)  # 0.0918, half the source depth
    center = apothem

    def hexagon(name, x0, x1, inset, material, width, segments=3):
        bm = bmesh.new()
        ends = []
        for x in (x0, x1):
            ends.append(
                [
                    bm.verts.new(
                        (
                            x,
                            (circum - inset) * math.cos(math.pi / 3 * i),
                            center + (circum - inset) * math.sin(math.pi / 3 * i),
                        )
                    )
                    for i in range(6)
                ]
            )
        for i in range(6):
            j = (i + 1) % 6
            bm.faces.new((ends[0][i], ends[0][j], ends[1][j], ends[1][i]))
        bm.faces.new(ends[0])
        bm.faces.new(ends[1])
        obj = from_bmesh(name, bm, material)
        bevel(obj, width, segments)
        return obj

    for sign in (-1, 1):
        inner, outer = 0.0960, 0.1900
        hexagon(f"head{sign}", sign * inner, sign * outer, 0.0, rubber, 0.0085, 4)
        # Raised hex plateau and a round boss on the outer face.
        hexagon(
            f"plateau{sign}",
            sign * (outer - 0.004),
            sign * (outer + 0.0055),
            0.0230,
            rubber,
            0.0030,
            2,
        )
        boss = lathe(
            f"boss{sign}",
            [
                (0.0, 0.0),
                (0.0300, 0.0),
                (0.0300, 0.0110),
                (0.0285, 0.0128),
                (0.0225, 0.0132),
                (0.0212, 0.0122),
                (0.0208, 0.0100),
                (0.0, 0.0100),
            ],
            rubber,
            steps=36,
            axis="X",
        )
        cap = lathe(
            f"cap{sign}",
            [
                (0.0185, 0.0),
                (0.0185, 0.0360),
                (0.0172, 0.0383),
                (0.0100, 0.0393),
                (0.0, 0.0395),
            ],
            chrome,
            steps=32,
            axis="X",
        )
        collar = lathe(
            f"collar{sign}",
            [
                (0.0165, 0.0),
                (0.0215, 0.0006),
                (0.0230, 0.0022),
                (0.0230, 0.0078),
                (0.0215, 0.0094),
                (0.0165, 0.0100),
            ],
            chrome,
            steps=32,
            axis="X",
        )
        for part, x in ((boss, 0.1935), (cap, 0.1938), (collar, 0.0868)):
            part.scale.x = sign
            part.location = (sign * x, 0, center)
        text(
            f"weight{sign}",
            "25",
            0.0250,
            (sign * (outer + 0.0056), 0, center + 0.0450),
            paint,
            depth=0.0004,
            rotation=(math.pi / 2, 0, sign * math.pi / 2),
        )
        text(
            f"unit{sign}",
            "LB",
            0.0200,
            (sign * (outer + 0.0056), 0, center - 0.0448),
            paint,
            depth=0.0004,
            rotation=(math.pi / 2, 0, sign * math.pi / 2),
        )

    # An ergonomic handle: thicker in the palm than at the collars.
    steps = 20
    profile = []
    for i in range(steps + 1):
        x = -0.0880 + 0.1760 * i / steps
        profile.append((0.0142 + 0.0030 * math.cos(math.pi * x / 0.18) ** 2, x))
    handle = lathe("handle", profile, knurl, steps=40, axis="X")
    handle.location.z = center


def circuit_board():
    """3.8875 x 2.5866 x 0.0778, an expansion card on its gold fingers."""
    rng = random.Random(7)
    mask = Shader("SolderMask", "#17714a", 0.36)
    mask.mix_color(mask.ramp(mask.noise(1.6, 4), 0.4, 0.75), "#1c8054")
    mask.bump(mask.noise(38, 3), 0.0006)
    mask.mix_color(mask.edge_wear(0.012), "#a9b98a")
    mask = mask.finish()
    trace = Shader("Trace", "#3fae78", 0.32).finish()
    gold = Shader("Gold", "#edbd58", 0.28, ROOM_METAL)
    gold.mix_color(gold.ramp(gold.noise(7, 6), 0.5, 0.8), "#cb9a42")
    gold.mix_value("roughness", gold.ramp(gold.noise(9, 6, (1, 1, 0.12)), 0.45, 0.7), 0.46)
    gold = gold.finish()
    tin = Shader("Tin", "#d5d8da", 0.32, ROOM_METAL)
    tin.mix_value("roughness", tin.ramp(tin.noise(24, 5), 0.4, 0.7), 0.5)
    tin = tin.finish()
    epoxy = Shader("Epoxy", "#26272b", 0.55)
    epoxy.bump(epoxy.noise(90, 3), 0.0012)
    epoxy.mix_color(epoxy.edge_wear(0.01), "#515257")
    epoxy = epoxy.finish()
    silk = Shader("Silkscreen", "#d9ddd2", 0.6).finish()
    ceramic = Shader("Ceramic", "#8a6f52", 0.5).finish()
    can = Shader("Can", "#ccd0d3", 0.34, ROOM_METAL)
    can.bump(can.noise(120, 2, (0.05, 1, 1)), 0.0008)
    can = can.finish()
    sleeve = Shader("Sleeve", "#1f2a44", 0.4).finish()

    half_w, bottom, top = 1.9438, 0.1696, 2.5866
    thick = 0.0190  # half depth of the bare board
    chamfer = 0.09

    bm = bmesh.new()
    outline = [
        (-half_w + chamfer, bottom),
        (half_w - chamfer, bottom),
        (half_w, bottom + chamfer),
        (half_w, top - chamfer),
        (half_w - chamfer, top),
        (-half_w + chamfer, top),
        (-half_w, top - chamfer),
        (-half_w, bottom + chamfer),
    ]
    front = [bm.verts.new((x, -thick, z)) for x, z in outline]
    back = [bm.verts.new((x, thick, z)) for x, z in outline]
    bm.faces.new(front)
    bm.faces.new(back)
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bevel(from_bmesh("board", bm, mask), 0.006, 2)

    # The edge connector: a tongue in two parts with the keying notch between,
    # and separate plated fingers on it.
    for x0, x1 in ((-1.83, -0.08), (0.06, 1.83)):
        box(
            f"tongue{x0}",
            (x1 - x0, thick * 1.9, bottom + 0.03),
            ((x0 + x1) / 2, 0, (bottom + 0.03) / 2),
            mask,
            0.008,
            2,
        )
        count = round((x1 - x0) / 0.118)
        pitch = (x1 - x0) / count
        for i in range(count):
            box(
                f"finger{x0}-{i}",
                (pitch * 0.62, 0.003, bottom - 0.012),
                (x0 + pitch * (i + 0.5), -thick * 0.95 - 0.0012, bottom / 2 + 0.008),
                gold,
            )

    face = -thick

    def strip(points, width, name):
        """A flat copper run under the mask, raised a hair."""
        for index, ((ax, az), (bx, bz)) in enumerate(zip(points, points[1:])):
            a, b = Vector((ax, 0, az)), Vector((bx, 0, bz))
            along = (b - a).normalized()
            across = Vector((-along.z, 0, along.x)) * width / 2
            bm = bmesh.new()
            quad = [a - across, b - across, b + across, a + across]
            verts = [bm.verts.new((v.x, face - 0.0016, v.z)) for v in quad]
            bm.faces.new(verts)
            mesh = from_bmesh(f"{name}-{index}", bm, trace)
            if mesh.data.polygons[0].normal.y > 0:
                mesh.data.flip_normals()

    def via(x, z, radius=0.017):
        ring = lathe(
            f"via{x:.2f}{z:.2f}",
            [(radius * 0.45, 0.003), (radius, 0.003)],
            gold,
            steps=8,
        )
        ring.rotation_euler.x = math.pi / 2
        ring.location = (x, face, z)

    def chip(name, x, z, w, h, depth, pins, sides="LRTB", dot=True):
        box(name, (w, depth, h), (x, face - depth / 2 - 0.006, z), epoxy, 0.008, 2)
        pin = 0.018
        for side in sides:
            span = h if side in "LR" else w
            count = pins if side in "LR" else round(pins * w / h)
            for i in range(count):
                offset = (i + 0.5) / count * span * 0.92 - span * 0.46
                if side in "LR":
                    sign = -1 if side == "L" else 1
                    size = (0.050, 0.008, pin)
                    at = (x + sign * (w / 2 + 0.020), face - 0.006, z + offset)
                else:
                    sign = -1 if side == "B" else 1
                    size = (pin, 0.008, 0.050)
                    at = (x + offset, face - 0.006, z + sign * (h / 2 + 0.020))
                box(f"{name}-{side}{i}", size, at, tin)
        if dot:
            mark = lathe(f"{name}-dot", [(0.0, 0.0), (0.018, 0.0)], silk, steps=12)
            mark.rotation_euler.x = math.pi / 2
            mark.location = (x - w / 2 + 0.06, face - depth - 0.0068, z + h / 2 - 0.06)

    def passive(name, x, z, vertical=False, body=ceramic):
        w, h = (0.034, 0.072) if vertical else (0.072, 0.034)
        box(name, (w, 0.022, h), (x, face - 0.011, z), body, 0.003, 1)
        for sign in (-1, 1):
            if vertical:
                size, at = (w * 1.04, 0.024, 0.016), (x, face - 0.0115, z + sign * 0.032)
            else:
                size, at = (0.016, 0.024, h * 1.04), (x + sign * 0.032, face - 0.0115, z)
            box(f"{name}{sign}", size, at, tin)

    # The layout keeps the source card's masses: the big processor left of
    # centre, a second chip right of it, three memories stacked at the right.
    chip("cpu", -0.84, 1.68, 0.80, 0.80, 0.0150, 22)
    chip("bridge", 0.52, 1.64, 0.49, 0.49, 0.0140, 14)
    for i, z in enumerate((1.98, 1.63, 1.28)):
        chip(f"mem{i}", 1.32, z, 0.52, 0.225, 0.0130, 6, "LR")
    chip("rom", -0.30, 0.68, 0.27, 0.27, 0.0130, 7)
    chip("reg", 0.50, 0.68, 0.25, 0.23, 0.0130, 5, "LR")

    crystal = box("crystal", (0.24, 0.018, 0.095), (0.02, face - 0.0095, 2.18), can, 0.008, 3)
    crystal.name = "crystal"
    for i, (x, z) in enumerate(((-1.58, 1.98), (-1.58, 1.52), (-1.58, 1.06))):
        body = lathe(
            f"cap{i}",
            [
                (0.0, 0.0),
                (0.074, 0.0),
                (0.076, 0.002),
                (0.076, 0.0155),
                (0.072, 0.0180),
                (0.060, 0.0186),
                (0.0, 0.0186),
            ],
            can,
            steps=28,
        )
        body.rotation_euler.x = math.pi / 2
        body.location = (x, face, z)
        wrap = lathe(
            f"wrap{i}", [(0.0768, 0.001), (0.0772, 0.008), (0.0768, 0.0142)], sleeve, steps=28
        )
        wrap.rotation_euler.x = math.pi / 2
        wrap.location = (x, face, z)

    for i in range(9):
        passive(f"r{i}", -1.18 + i * 0.105, 1.09, vertical=True, body=epoxy if i % 3 else ceramic)
    for i in range(6):
        passive(f"c{i}", 0.30 + i * 0.105, 1.24, vertical=True)
    for i in range(4):
        passive(f"d{i}", -1.24, 0.52 + i * 0.075)
    for i in range(5):
        passive(f"e{i}", 0.94, 0.52 + i * 0.085, body=epoxy)
    for i in range(4):
        passive(f"f{i}", 1.24 + i * 0.12, 0.78, vertical=True)

    # Bus from the fingers up to the chips, with 45 degree jogs.
    for i in range(13):
        x = -1.62 + i * 0.105
        jog = 0.22 + i * 0.012
        strip([(x, 0.19), (x, 0.34 + i * 0.012), (x + jog, 0.34 + i * 0.012 + jog), (x + jog, 1.02)], 0.017, f"busA{i}")
        via(x + jog, 1.02)
    for i in range(12):
        x = 0.62 + i * 0.095
        strip([(x, 0.19), (x, 0.42 + (11 - i) * 0.010)], 0.017, f"busB{i}")
        via(x, 0.42 + (11 - i) * 0.010)
    for i in range(12):
        z = 1.36 + i * 0.052
        strip([(-0.40, z), (-0.24, z), (-0.20, z + 0.04), (0.08, z + 0.04), (0.12, z), (0.24, z)], 0.015, f"bridge{i}")
    for i in range(9):
        z = 1.42 + i * 0.052
        strip([(0.80, z), (0.88, z), (0.98 - i * 0.004, z + 0.06), (1.02, z + 0.06)], 0.015, f"mem{i}")
    for _ in range(46):
        x, z = rng.uniform(-1.75, 1.75), rng.uniform(0.36, 2.45)
        if any(abs(x - cx) < w and abs(z - cz) < h for cx, cz, w, h in KEEP_OUT):
            continue
        via(x, z, 0.014)
    for x in (-1.78, 1.78):
        for z in (0.40, 2.42):
            hole = lathe(
                f"mount{x}{z}",
                [(0.040, 0.004), (0.045, 0.006), (0.082, 0.006), (0.086, 0.0)],
                gold,
                steps=24,
            )
            hole.rotation_euler.x = math.pi / 2
            hole.location = (x, face, z)
            dark = lathe(f"bore{x}{z}", [(0.0, 0.0035), (0.042, 0.0035)], epoxy, steps=20)
            dark.rotation_euler.x = math.pi / 2
            dark.location = (x, face, z)

    # Silkscreen outlines around the parts; no invented part numbers.
    def outline_box(name, x, z, w, h, t=0.009):
        for size, at in (
            ((w, 0.0008, t), (x, face - 0.0020, z + h / 2)),
            ((w, 0.0008, t), (x, face - 0.0020, z - h / 2)),
            ((t, 0.0008, h), (x - w / 2, face - 0.0020, z)),
            ((t, 0.0008, h), (x + w / 2, face - 0.0020, z)),
        ):
            box(f"{name}{size}{at}", size, at, silk)

    outline_box("silk-cpu", -0.84, 1.68, 0.99, 0.99)
    outline_box("silk-bridge", 0.52, 1.64, 0.66, 0.66)
    outline_box("silk-xtal", 0.02, 2.18, 0.31, 0.16)
    # The source card is 0.0778 deep; its tallest chip sets that depth.


KEEP_OUT = [
    (-0.84, 1.68, 0.56, 0.56),
    (0.52, 1.64, 0.40, 0.40),
    (1.32, 1.63, 0.36, 0.52),
    (-0.30, 0.68, 0.22, 0.22),
    (0.50, 0.68, 0.22, 0.20),
    (0.02, 2.18, 0.22, 0.14),
    (-1.58, 1.52, 0.14, 0.62),
    (-0.76, 1.09, 0.55, 0.10),
    (0.56, 1.24, 0.38, 0.08),
    (-1.24, 0.64, 0.10, 0.22),
    (0.94, 0.69, 0.10, 0.26),
    (1.42, 0.78, 0.28, 0.08),
]

# build, box (x, y, z), island margin, texture share by material, texture size
PROPS = {
    "trophy": (trophy, (0.1652, 0.1186, 0.2923), 0.02, {"Plate": 1.8, "Engraving": 1.8}, 512),
    "dumbbell": (dumbbell, (0.4666, 0.1837, 0.1590), 0.02, {"Knurl": 2.2, "Lettering": 2.0}, 512),
    "circuit-board": (circuit_board, (3.8875, 0.0778, 2.5866), 0.05, {}, 384),
}

# ----------------------------------------------------------------------- bake


def join_all(name):
    objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    # A mirrored part (scale.x = -1) comes out inside out once applied.
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if len(f.verts) > 0])
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def fit(obj, size):
    """Seat on z = 0, centre, and match the replaced model's box exactly."""
    corners = [Vector(c) for c in obj.bound_box]
    low = Vector(min(c[i] for c in corners) for i in range(3))
    high = Vector(max(c[i] for c in corners) for i in range(3))
    extent = high - low
    print(f"[props] {obj.name}: built {tuple(round(v, 4) for v in extent)}, want {size}")
    drift = max(abs(extent[i] / size[i] - 1) for i in range(3) if size[i] > 0.1)
    if drift > 0.03:
        raise SystemExit(f"[props] {obj.name}: {drift:.1%} off the box it replaces")
    scale = Matrix.Diagonal((*(size[i] / extent[i] for i in range(3)), 1))
    middle = (low + high) / 2
    offset = Matrix.Translation((-middle.x, -middle.y, -low.z))
    obj.data.transform(scale @ offset)


def unwrap(obj, margin, detail):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    while obj.data.uv_layers:
        obj.data.uv_layers.remove(obj.data.uv_layers[0])
    obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(62), island_margin=margin / 10, area_weight=0.2
    )
    # Give the parts people look at more of the texture than the rest.
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = obj.data.uv_layers.active.data
    for polygon in obj.data.polygons:
        factor = detail.get(obj.material_slots[polygon.material_index].name, 1)
        for loop in polygon.loop_indices:
            uv[loop].uv = uv[loop].uv * factor
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True, scale=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def image(name, size, color=False):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    return img


def bake_pass(obj, img, kind, samples, emit=None):
    """Bake one channel of every material into img. `emit` picks the socket
    to route through emission, which is how colour, roughness and metalness
    come out without any lighting in them."""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    restore = []
    for slot in obj.material_slots:
        shader = BAKES[slot.material.name]
        nodes, links = shader.nodes, shader.links
        target = nodes.new("ShaderNodeTexImage")
        target.image = img
        nodes.active = target
        output = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
        extra = [target]
        if emit:
            emission = nodes.new("ShaderNodeEmission")
            links.new(getattr(shader, emit), emission.inputs["Color"])
            links.new(emission.outputs[0], output.inputs["Surface"])
            extra.append(emission)
        restore.append((shader, output, extra))
    bpy.ops.object.bake(type=kind, margin=6, use_clear=True)
    for shader, output, extra in restore:
        shader.links.new(shader.bsdf.outputs[0], output.inputs["Surface"])
        for node in extra:
            shader.nodes.remove(node)


def bake(obj, name, size, samples, out):
    import numpy as np

    color = image(f"{name}-color", size, color=True)
    normal = image(f"{name}-normal", size)
    rough = image(f"{name}-rough", size)
    metal = image(f"{name}-metal", size)
    occlusion = image(f"{name}-ao", size)
    bpy.context.scene.render.bake.use_selected_to_active = False
    if bpy.context.scene.world is None:
        bpy.context.scene.world = bpy.data.worlds.new("World")
    bpy.context.scene.world.light_settings.distance = max(obj.dimensions) * 0.25
    bake_pass(obj, color, "EMIT", samples, "color")
    bake_pass(obj, rough, "EMIT", samples, "roughness")
    bake_pass(obj, metal, "EMIT", 4, "metallic")
    bake_pass(obj, normal, "NORMAL", samples)
    bake_pass(obj, occlusion, "AO", samples * 4)

    def pixels(img):
        data = np.empty(size * size * 4, dtype=np.float32)
        img.pixels.foreach_get(data)
        return data.reshape(-1, 4)

    packed = np.ones((size * size, 4), dtype=np.float32)
    packed[:, 0] = pixels(occlusion)[:, 0]
    packed[:, 1] = pixels(rough)[:, 0]
    packed[:, 2] = pixels(metal)[:, 0]
    orm = image(f"{name}-orm", size)
    orm.pixels.foreach_set(packed.ravel())
    orm.update()
    for img in (color, normal, orm):
        img.filepath_raw = os.path.join(out, f"{img.name}.png")
        img.file_format = "PNG"
        img.save()
    return color, normal, orm


def baked_material(name, color, normal, orm):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")

    def texture(img):
        node = nodes.new("ShaderNodeTexImage")
        node.image = img
        return node.outputs["Color"]

    links.new(texture(color), bsdf.inputs["Base Color"])
    split = nodes.new("ShaderNodeSeparateColor")
    links.new(texture(orm), split.inputs[0])
    links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(split.outputs["Blue"], bsdf.inputs["Metallic"])
    normal_map = nodes.new("ShaderNodeNormalMap")
    links.new(texture(normal), normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    # The exporter reads occlusion from a group with this exact name.
    group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    holder = nodes.new("ShaderNodeGroup")
    holder.node_tree = group
    links.new(split.outputs["Red"], holder.inputs["Occlusion"])
    return material


# --------------------------------------------------------------------- preview


def preview(obj, path):
    """A lit three-quarter still and a clay one, for judging the model on its
    own. The room draws it with its own lights."""
    scene = bpy.context.scene
    size = max(obj.dimensions)
    middle = Vector((0, 0, obj.dimensions.z / 2))
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    scene.collection.objects.link(camera)
    camera.data.lens = 70
    camera.data.clip_start = size / 100
    camera.data.clip_end = size * 100
    direction = Vector((0.55, -1.0, 0.34)).normalized()
    if obj.name == "dumbbell":
        direction = Vector((0.9, -1.0, 0.42)).normalized()
    camera.location = middle + direction * size * 2.55
    camera.rotation_euler = (middle - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    for index, (at, power, color, scale) in enumerate(
        (
            ((-1.6, -1.8, 2.2), 95, (1.0, 0.86, 0.68), 1.3),
            ((2.2, -0.9, 1.2), 34, (0.62, 0.74, 1.0), 1.6),
            ((0.3, 2.2, 1.8), 70, (1.0, 0.93, 0.85), 1.0),
        )
    ):
        light = bpy.data.lights.new(f"key{index}", "AREA")
        light.energy = power * size * size * 0.55
        light.color = color
        light.size = scale * size
        holder = bpy.data.objects.new(light.name, light)
        scene.collection.objects.link(holder)
        holder.location = middle + Vector(at) * size
        holder.rotation_euler = (middle - holder.location).to_track_quat("-Z", "Y").to_euler()
    floor = Shader("Floor", "#3a2a20", 0.55).material
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=size * 30)
    from_bmesh("floor", bm, floor)
    world = scene.world
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs[0].default_value = (0.10, 0.12, 0.16, 1)
    background.inputs[1].default_value = 0.6
    scene.render.resolution_x, scene.render.resolution_y = 900, 900
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.filepath = f"{path}-lit.png"
    bpy.ops.render.render(write_still=True)
    clay = bpy.data.materials.new("Clay")
    clay.use_nodes = True
    bsdf = next(n for n in clay.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.55, 0.55, 0.55, 1)
    bsdf.inputs["Roughness"].default_value = 0.7
    scene.view_layers[0].material_override = clay
    scene.render.filepath = f"{path}-clay.png"
    bpy.ops.render.render(write_still=True)
    scene.view_layers[0].material_override = None


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", choices=sorted(PROPS), required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--no-preview", action="store_true")
    args = parser.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    build, size, margin, detail, pixels = PROPS[args.only]
    reset()
    build()
    obj = join_all(args.only)
    fit(obj, size)
    unwrap(obj, margin, detail)
    maps = bake(obj, args.only, pixels, args.samples, args.out)
    material = baked_material(args.only, *maps)
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.material_index = 0
    obj.data.calc_loop_triangles()
    print(f"[props] {args.only}: {len(obj.data.loop_triangles)} triangles")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(args.out, f"{args.only}.glb"),
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_tangents=False,
        export_image_format="JPEG",
        export_image_quality=86,
    )
    if not args.no_preview:
        preview(obj, os.path.join(args.out, args.only))


main()
