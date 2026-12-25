"""Builds the room's authored props in Blender, bakes their materials, and
writes one GLB each.

    blender -b --factory-startup --python scripts/blender/props.py -- \
        --only trophy --out /tmp/props [--samples 32]

`pnpm generate:blender-props` runs this and then compresses the result into
public/models (scripts/generate/blender-props.mjs).

Every prop is a drop-in for the CC0 model it replaces: same bounding box, same
bottom-at-origin seat, same front. The room's scales, physics hulls, insect
perches and boot silhouettes were all measured against those boxes.

The plants are refined from the CC0 originals in ./plants instead of modelled
from scratch. Each pot, stem and leaf keeps its own box, because plantWind.ts
tells them apart by count and exact bounds.

Blender is Z up with the front at -Y; the glTF exporter turns that into the
room's Y up with the front at +Z. So a room size (w, h, d) is (x, z, y) here.

Props in PLAIN skip the baking below: the room tints them by material name.
Everything else has procedural Principled shaders. Each prop's shaders are baked into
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
    scene.world = bpy.data.worlds.new("World")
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

    def pebbles(self, scale):
        """0 at the top of each bump, about 1 in the gaps between them."""
        node = self.nodes.new("ShaderNodeTexVoronoi")
        node.inputs["Scale"].default_value = scale
        self.links.new(self.coord, node.inputs["Vector"])
        return node.outputs["Distance"]

    def position(self, center=(0, 0, 0), scale=1.0):
        """The object position as three Terms, measured from center."""
        split = self.nodes.new("ShaderNodeSeparateXYZ")
        self.links.new(self.coord, split.inputs[0])
        return [
            (Term(self, split.outputs[axis]) - center[i]) * (1 / scale)
            for i, axis in enumerate("XYZ")
        ]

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


class Term:
    """Arithmetic on a shader socket, for patterns with a formula."""

    def __init__(self, shader, socket):
        self.shader, self.socket = shader, socket

    def _op(self, op, other, swap=False):
        other = other.socket if isinstance(other, Term) else other
        pair = (other, self.socket) if swap else (self.socket, other)
        return Term(self.shader, self.shader.math(op, *pair))

    def __add__(self, other):
        return self._op("ADD", other)

    def __sub__(self, other):
        return self._op("SUBTRACT", other)

    def __rsub__(self, other):
        return self._op("SUBTRACT", other, swap=True)

    def __mul__(self, other):
        return self._op("MULTIPLY", other)

    def __truediv__(self, other):
        return self._op("DIVIDE", other)

    def abs(self):
        return self._op("ABSOLUTE", 0)

    def sqrt(self):
        return self._op("SQRT", 0)

    def min(self, other):
        return self._op("MINIMUM", other)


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


def bar_lathe(name, profile, material, x, center, steps, sign=1):
    """A lathe along x: profile is (radius, distance outward from x)."""
    part = lathe(name, profile, material, steps=steps, axis="X")
    part.scale.x = sign
    part.location = (sign * x, 0, center)
    return part


def barbell():
    """3.2454 long, plates 0.6585 across: five rubber bumpers a side on a
    steel bar. The bar keeps its height and thickness, and the plates stay
    outside 0.868, where the replaced model had them: butterflies land there."""
    rubber = Shader("Rubber", "#303135", 0.66)
    rubber.bump(rubber.noise(95, 3), 0.0011)
    rubber.mix_color(rubber.ramp(rubber.noise(5, 6), 0.48, 0.8), "#3d3d40")
    # Bumpers grey where they meet the floor and each other.
    rubber.mix_color(rubber.edge_wear(0.012), "#726f69")
    rubber.mix_value("roughness", rubber.edge_wear(0.012), 0.85)
    rubber.mix_color(rubber.ramp(rubber.cavity(0.025), 0.4, 0.9), "#47433f")
    rubber = rubber.finish()

    # The dumbbell's lettering paint, at this prop's scale.
    paint = Shader("Lettering", "#dedbd2", 0.66)
    paint.mix_color(paint.ramp(paint.noise(20, 6), 0.52, 0.66), "#a5a29a")
    paint = paint.finish()

    steel = Shader("Steel", "#bfc3c7", 0.3, ROOM_METAL)
    steel.mix_value("roughness", steel.ramp(steel.noise(9, 6), 0.45, 0.75), 0.46)
    steel.mix_color(steel.ramp(steel.cavity(0.03), 0.3, 0.8), "#45413d")
    steel = steel.finish()

    knurl = Shader("Knurl", "#a7abaf", 0.44, ROOM_METAL)
    x, y, z = knurl.position((0, 0, 0.32925))
    turn = Term(knurl, knurl.math("ARCTAN2", y.socket, z.socket))
    ridges = [
        Term(knurl, knurl.math("SINE", (x * (150 * way) + turn * 9).socket, 0)).abs()
        for way in (1, -1)
    ]
    diamonds = ridges[0].min(ridges[1])
    knurl.bump(diamonds.socket, 0.005)
    groove = knurl.ramp(diamonds.socket, 0.35, 0.05)
    knurl.mix_color(groove, "#4b4843")
    knurl.mix_value("roughness", groove, 0.66)
    knurl = knurl.finish()

    center, radius, thick, start = 0.32925, 0.32925, 0.1368, 0.868
    # Turned half a side, so a flat face is on top. A lathe starts with an edge
    # there, and a butterfly met a face tilted 9 degrees and gave up landing.
    for name, x0, x1, material in (
        ("bar-left", -0.81, -0.30, knurl),
        ("bar-middle", -0.30, 0.30, steel),
        ("bar-right", 0.30, 0.81, knurl),
    ):
        part = bar_lathe(name, [(0.0364, x0), (0.0364, x1)], material, 0, center, 20)
        part.data.transform(Matrix.Rotation(math.pi / 20, 4, "X"))
    for sign in (-1, 1):
        # The shoulder the plates load against, the sleeve, and a spring lock.
        bar_lathe(
            f"shoulder{sign}",
            [
                (0.034, 0.0),
                (0.066, 0.004),
                (0.072, 0.010),
                (0.072, 0.062),
                (0.066, 0.068),
                (0.040, 0.068),
            ],
            steel,
            0.799,
            center,
            28,
            sign,
        )
        bar_lathe(
            f"sleeve{sign}",
            [
                (0.0500, 0.0),
                (0.0500, 0.066),
                (0.0470, 0.0717),
                (0.0330, 0.0727),
                (0.0310, 0.0687),
                (0.0, 0.0687),
            ],
            steel,
            1.550,
            center,
            28,
            sign,
        )
        bar_lathe(
            f"lock{sign}",
            [
                (0.050, 0.0),
                (0.076, 0.002),
                (0.082, 0.007),
                (0.082, 0.030),
                (0.076, 0.035),
                (0.050, 0.036),
            ],
            rubber,
            1.5570,
            center,
            28,
            sign,
        )
        for i in range(5):
            x0 = start + i * (thick + 0.001)
            rim = [
                (radius - 0.016, 0.0),
                (radius - 0.004, 0.005),
                (radius, 0.017),
                (radius, thick - 0.017),
                (radius - 0.004, thick - 0.005),
                (radius - 0.016, thick),
            ]
            inner = [(0.05, 0.004), (0.262, 0.004), (0.268, 0.0)] if i == 0 else []
            outer = (
                [
                    (0.268, thick),
                    (0.262, thick - 0.016),
                    (0.250, thick - 0.016),
                    (0.246, thick - 0.001),
                    (0.120, thick - 0.001),
                    (0.112, thick - 0.010),
                    (0.098, thick - 0.010),
                ]
                if i == 4
                else []
            )
            bar_lathe(
                f"plate{sign}-{i}", [*inner, *rim, *outer], rubber, x0, center, 48, sign
            )
        end = start + 4 * (thick + 0.001) + thick
        bar_lathe(
            f"hub{sign}",
            [(0.098, -0.003), (0.095, 0.001), (0.056, 0.001), (0.050, -0.004)],
            steel,
            end,
            center,
            32,
            sign,
        )
        # Marked like the dumbbell on the shelf, so the two read as one set. The
        # letters fill the face because the room sees it at a steep angle.
        for body, height, drop in (("45", 0.150, 0.184), ("LB", 0.120, -0.184)):
            text(
                f"{body}{sign}",
                body,
                height,
                (sign * (end + 0.0005), 0, center + drop),
                paint,
                depth=0.0015,
                rotation=(math.pi / 2, 0, sign * math.pi / 2),
            )


def quad_sphere(name, radius, cuts, material):
    """A sphere from a subdivided cube: even quads and no poles."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for vert in bm.verts:
        # Even spacing: map each face coordinate through tan first.
        flat = Vector(math.tan(c * math.pi / 4) for c in vert.co)
        vert.co = flat.normalized() * radius
    bmesh.ops.translate(bm, vec=(0, 0, radius), verts=bm.verts)
    return from_bmesh(name, bm, material)


def basketball():
    """1.0976 across: pebbled composite leather with inset black channels."""
    radius = 0.5488
    skin = Shader("Skin", "#c8662b", 0.66)
    skin.mix_color(skin.ramp(skin.noise(3.2, 5), 0.42, 0.75), "#b65722")
    dots = skin.pebbles(62)
    skin.bump(skin.ramp(dots, 0.62, 0.15), 0.0024)
    skin.mix_color(skin.ramp(dots, 0.5, 0.95), "#a84f20")
    # Two great circles, and an oval on each side of the ball.
    u, v, w = skin.position((0, 0, radius), radius)
    oval = v * v - u * u * 0.82 - 0.1225
    along = v * v * 2 - u * u * 1.64
    slope = (v * v * 4 + u * u * 2.69 - along * along).sqrt()
    seam = u.abs().min(v.abs()).min(oval.abs() / slope)
    channel = skin.ramp(seam.socket, 0.021, 0.013)
    skin.mix_color(channel, "#1d1b1a")
    skin.mix_value("roughness", channel, 0.5)
    skin.bump(skin.ramp(seam.socket, 0.012, 0.034), 0.011)
    skin = skin.finish()
    quad_sphere("ball", radius, 15, skin)


def baseball():
    """0.8785 across: white cowhide with raised red stitches."""
    radius, k = 0.43925, 9.0
    hide = Shader("Hide", "#efe9dc", 0.56)
    hide.mix_color(hide.ramp(hide.noise(5, 6), 0.5, 0.82), "#ddd3c0")
    hide.bump(hide.noise(46, 3), 0.0016)
    x, y, z = hide.position((0, 0, radius), radius)
    # The seam is where y = k/2 (x^2 - z^2) meets the ball, one closed curve.
    field = y - (x * x - z * z) * (k / 2)
    # Its slope along the surface: the full gradient less the part pointing out.
    out = y - (x * x - z * z) * k
    steep = (x * x + z * z) * (k * k) + 1
    seam = field.abs() / (steep - out * out).sqrt()
    hide.mix_color(hide.ramp(seam.socket, 0.020, 0.004), "#8d7f6b")
    hide.bump(hide.ramp(seam.socket, 0.0, 0.035), 0.010)
    hide = hide.finish()
    thread = Shader("Thread", "#b3262c", 0.6)
    thread.mix_color(thread.ramp(thread.cavity(0.02), 0.4, 0.9), "#7d181d")
    thread = thread.finish()
    quad_sphere("ball", radius * 0.992, 13, hide).location.z = radius * 0.008

    def on_seam(t):
        """The seam at azimuth t around y, which is 0 on x."""
        s = math.cos(2 * t) * k / 2
        square = (math.sqrt(1 + 4 * s * s) - 1) / (2 * s * s) if abs(s) > 1e-5 else 1
        ring = math.sqrt(square)
        return Vector((ring * math.cos(t), s * square, ring * math.sin(t))).normalized()

    dense = [on_seam(2 * math.pi * i / 4000) for i in range(4001)]
    lengths = [0.0]
    for a, b in zip(dense, dense[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    count, cursor = 88, 0
    for i in range(count):
        want = lengths[-1] * i / count
        while lengths[cursor + 1] < want:
            cursor += 1
        at = dense[cursor]
        ahead = (dense[cursor + 1] - at).normalized()
        across = at.cross(ahead).normalized()
        for side in (-1, 1):
            # Each pair makes a V: from the seam, out and back along it.
            points = []
            for reach, lean, lift in (
                (0.006, 0.0, 0.990),
                (0.040, -0.022, 1.004),
                (0.080, -0.046, 0.986),
            ):
                spot = (at + across * side * reach + ahead * lean).normalized()
                points.append(spot * radius * lift + Vector((0, 0, radius)))
            stitch(f"stitch{i}{side}", points, 0.0058, thread)


def stitch(name, points, radius, material):
    """A thread through three points, three-sided and closed. An open strip
    would leave join_all to guess which way it faces."""
    bm = bmesh.new()
    along = (points[-1] - points[0]).normalized()
    rings = []
    for point in points:
        up = (point - Vector((0, 0, 0.43925))).normalized()
        side = up.cross(along).normalized()
        rings.append(
            [
                bm.verts.new(point + side * radius),
                bm.verts.new(point + up * radius),
                bm.verts.new(point - side * radius),
            ]
        )
    for a, b in zip(rings, rings[1:]):
        for i in range(3):
            j = (i + 1) % 3
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return from_bmesh(name, bm, material)


def kettle():
    """0.8126 x 0.6 x 0.5952: a pale blue enamel kettle, spout at +x. The grey
    metal handle and knob stay: the Owner chose the replaced kettle for them."""
    enamel = Shader("Enamel", "#a3b5dd", 0.26)
    enamel.mix_color(enamel.ramp(enamel.noise(3, 4), 0.42, 0.8), "#93a6d2")
    enamel.mix_color(enamel.ramp(enamel.cavity(0.03), 0.35, 0.9), "#5e6d97")
    enamel = enamel.finish()
    rim = Shader("Rim", "#39445f", 0.4)
    rim.mix_color(rim.edge_wear(0.004), "#6d7894")
    rim = rim.finish()
    grip = Shader("Grip", "#6d777c", 0.36, ROOM_METAL)
    grip.mix_value("roughness", grip.ramp(grip.noise(12, 6), 0.45, 0.75), 0.5)
    grip.mix_color(grip.ramp(grip.cavity(0.03), 0.35, 0.9), "#3a4145")
    grip = grip.finish()

    middle = 0.028
    body = [
        (0.0, 0.004),
        (0.232, 0.004),
        (0.240, 0.0),
        (0.254, 0.002),
        (0.264, 0.012),
        (0.284, 0.040),
        (0.296, 0.078),
        (0.300, 0.118),
        (0.298, 0.165),
        (0.289, 0.220),
        (0.272, 0.280),
        (0.249, 0.340),
        (0.222, 0.395),
        (0.200, 0.430),
        (0.192, 0.440),
        (0.192, 0.452),
    ]
    lid = [
        (0.170, 0.440),
        (0.196, 0.446),
        (0.199, 0.452),
        (0.196, 0.460),
        (0.184, 0.468),
        (0.160, 0.482),
        (0.120, 0.497),
        (0.070, 0.507),
        (0.026, 0.511),
    ]
    knob = [
        (0.024, 0.508),
        (0.020, 0.518),
        (0.026, 0.527),
        (0.042, 0.540),
        (0.048, 0.556),
        (0.045, 0.574),
        (0.033, 0.588),
        (0.016, 0.5945),
        (0.0, 0.5952),
    ]
    ring = [(0.190, 0.438), (0.206, 0.441), (0.209, 0.446), (0.204, 0.451), (0.190, 0.452)]
    for name, profile, material, steps in (
        ("body", body, enamel, 48),
        ("lid", lid, enamel, 48),
        ("ring", ring, rim, 48),
        ("knob", knob, grip, 24),
    ):
        lathe(name, profile, material, steps=steps).location.x = middle

    path = catmull(
        [
            (middle + 0.215, 0, 0.170),
            (middle + 0.275, 0, 0.205),
            (middle + 0.322, 0, 0.275),
            (middle + 0.348, 0, 0.350),
            (middle + 0.3560, 0, 0.392),
        ],
        4,
    )
    last = len(path) - 1
    radii = [0.078 - 0.050 * (i / last) ** 0.75 for i in range(last + 1)]
    sweep("spout", path, radii, enamel, sides=16)
    tip, before = path[-1], path[-2]
    lip = lathe(
        "lip",
        [
            (0.0, -0.012),
            (0.020, -0.010),
            (0.021, 0.002),
            (0.027, 0.0035),
            (0.0305, 0.000),
            (0.0300, -0.006),
            (0.026, -0.009),
        ],
        rim,
        steps=20,
    )
    lip.rotation_euler = (tip - before).to_track_quat("Z", "Y").to_euler()
    lip.location = tip

    loop = catmull(
        [
            (middle - 0.232, 0, 0.372),
            (middle - 0.300, 0, 0.392),
            (middle - 0.372, 0, 0.372),
            (middle - 0.404, 0, 0.300),
            (middle - 0.396, 0, 0.215),
            (middle - 0.350, 0, 0.140),
            (middle - 0.284, 0, 0.108),
        ],
        4,
    )
    last = len(loop) - 1
    sweep(
        "handle",
        loop,
        [0.020 + 0.0095 * math.sin(math.pi * i / last) for i in range(last + 1)],
        grip,
        sides=12,
        flatten=1.4,
    )
    for name, at, way in (
        ("mount-top", (middle - 0.238, 0, 0.374), (-1, 0, 0.25)),
        ("mount-low", (middle - 0.290, 0, 0.110), (-1, 0, 0.1)),
    ):
        boss = lathe(
            name,
            [(0.044, -0.014), (0.044, 0.006), (0.038, 0.012), (0.018, 0.014)],
            rim,
            steps=18,
        )
        boss.rotation_euler = Vector(way).to_track_quat("Z", "Y").to_euler()
        boss.location = at


def arduino():
    """1.0108 x 0.719 x 0.2662, a microcontroller board lying flat, with the
    USB and power sockets over its right edge."""
    mask = Shader("SolderMask", "#1a7ba8", 0.36)
    mask.mix_color(mask.ramp(mask.noise(6, 4), 0.4, 0.75), "#2088b7")
    mask.mix_color(mask.edge_wear(0.004), "#a9b98a")
    mask = mask.finish()
    trace = Shader("Trace", "#3f9fc9", 0.32).finish()
    silk = Shader("Silkscreen", "#e4e8ea", 0.6).finish()
    plastic = Shader("Plastic", "#26272a", 0.55)
    plastic.bump(plastic.noise(240, 3), 0.0005)
    plastic.mix_color(plastic.edge_wear(0.004), "#56575c")
    plastic = plastic.finish()
    hollow = Shader("Hollow", "#08080a", 0.9).finish()
    steel = Shader("Steel", "#ccd1d5", 0.3, ROOM_METAL)
    steel.mix_value("roughness", steel.ramp(steel.noise(40, 6), 0.45, 0.75), 0.46)
    steel.mix_color(steel.ramp(steel.cavity(0.012), 0.35, 0.9), "#5b5f63")
    steel = steel.finish()
    gold = Shader("Gold", "#edbd58", 0.3, ROOM_METAL).finish()
    red = Shader("Red", "#c9302c", 0.4).finish()
    amber = Shader("Amber", "#e9b53a", 0.4).finish()

    top = 0.036
    left, right, half = -0.5054, 0.462, 0.3595
    box("board", (right - left, half * 2, top), ((left + right) / 2, 0, top / 2), mask, 0.003, 2)

    def flat(name, x, y, w, d, material, lift=0.0008):
        bm = bmesh.new()
        verts = [
            bm.verts.new((x + sx * w / 2, y + sy * d / 2, top + lift))
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
        bm.faces.new(verts)
        obj = from_bmesh(name, bm, material)
        if obj.data.polygons[0].normal.z < 0:
            obj.data.flip_normals()

    def run(name, points, width, material, lift=0.0006):
        """A flat strip along points, mitred by overlap."""
        for i, (a, b) in enumerate(zip(points, points[1:])):
            a, b = Vector((*a, 0)), Vector((*b, 0))
            across = (b - a).normalized().cross(Vector((0, 0, 1))) * width / 2
            bm = bmesh.new()
            bm.faces.new(
                [
                    bm.verts.new((v.x, v.y, top + lift))
                    for v in (a - across, a + across, b + across, b - across)
                ]
            )
            obj = from_bmesh(f"{name}{i}", bm, material)
            if obj.data.polygons[0].normal.z < 0:
                obj.data.flip_normals()

    def header(name, x0, x1, y, pins):
        height, depth = 0.128, 0.046
        middle = (x0 + x1) / 2
        box(name, (x1 - x0, depth, height), (middle, y, top + height / 2), plastic, 0.003, 1)
        pitch = (x1 - x0) / pins
        for i in range(pins):
            flat(f"{name}-pin{i}", x0 + pitch * (i + 0.5), y, pitch * 0.5, 0.020, hollow, height + 0.0006)
            flat(f"{name}-pad{i}", x0 + pitch * (i + 0.5), y - math.copysign(0.034, y), 0.014, 0.010, gold)

    header("digital-a", -0.325, -0.052, 0.312, 8)
    header("digital-b", -0.032, 0.246, 0.312, 8)
    header("power", -0.355, -0.176, -0.316, 6)
    header("analog", -0.150, 0.214, -0.316, 10)

    def pins(name, x, y, w, d, count, reach, pin, z):
        """Gull-wing legs along both long sides."""
        for i in range(count):
            at = x - w / 2 + w * (i + 0.5) / count
            for sign in (-1, 1):
                box(
                    f"{name}{i}{sign}",
                    (pin, reach, 0.008),
                    (at, y + sign * (d / 2 + reach / 2), top + z),
                    steel,
                )
                box(
                    f"{name}leg{i}{sign}",
                    (pin * 0.7, 0.007, z),
                    (at, y + sign * (d / 2 + reach), top + z / 2),
                    steel,
                )

    # The big socketed controller, then its regulator and clock.
    box("socket", (0.330, 0.112, 0.030), (-0.268, 0.105, top + 0.015), plastic, 0.002, 1)
    box("mcu", (0.318, 0.102, 0.040), (-0.268, 0.105, top + 0.054), plastic, 0.004, 2)
    pins("mcu-pin", -0.268, 0.105, 0.310, 0.104, 14, 0.014, 0.011, 0.046)
    dimple = lathe("mcu-dot", [(0.0, 0.0), (0.009, 0.0)], silk, steps=12)
    dimple.location = (-0.405, 0.075, top + 0.0746)
    box("serial", (0.058, 0.112, 0.030), (0.196, 0.026, top + 0.019), plastic, 0.003, 2)
    for i in range(6):
        for sign in (-1, 1):
            box(
                f"serial-pin{i}{sign}",
                (0.020, 0.008, 0.006),
                (0.196 + sign * 0.038, -0.018 + i * 0.0176, top + 0.004),
                steel,
            )
    box("crystal", (0.044, 0.112, 0.036), (0.0, 0.058, top + 0.018), steel, 0.014, 4)

    for i, x in enumerate((0.094, 0.204)):
        can = lathe(
            f"cap{i}",
            [
                (0.0375, 0.0),
                (0.0375, 0.012),
                (0.0355, 0.016),
                (0.0365, 0.021),
                (0.0365, 0.080),
                (0.0335, 0.0855),
                (0.0, 0.0855),
            ],
            steel,
            steps=28,
        )
        can.location = (x, 0.193, top)
        shade = lathe(f"cap-mark{i}", [(0.0, 0.0), (0.030, 0.0)], plastic, steps=20)
        shade.scale.x = 0.45
        shade.location = (x - 0.016, 0.193, top + 0.0859)

    # Barrel jack: a moulded block with a round mouth facing +x.
    high = 0.2662 - top
    box("jack", (0.205, 0.128, high), (0.4029, 0.208, top + high / 2), plastic, 0.006, 2)
    for name, profile, material in (
        ("jack-ring", [(0.056, 0.0), (0.056, 0.0016), (0.047, 0.0016)], plastic),
        ("jack-mouth", [(0.047, 0.0008), (0.0, 0.0008)], hollow),
        ("jack-pin", [(0.012, 0.0), (0.012, 0.0014), (0.0, 0.0018)], steel),
    ):
        part = lathe(name, profile, material, steps=24, axis="X")
        part.location = (0.5036, 0.208, top + high * 0.52)

    # USB type B: a folded steel shell around a dark throat.
    box("usb", (0.200, 0.170, 0.196), (0.4010, -0.098, top + 0.098), steel, 0.007, 2)
    box("usb-mouth", (0.002, 0.120, 0.128), (0.5012, -0.098, top + 0.094), hollow)
    box("usb-tongue", (0.003, 0.062, 0.052), (0.5018, -0.098, top + 0.094), silk, 0.001, 1)
    for y in (-0.150, -0.046):
        box(f"usb-slot{y}", (0.070, 0.012, 0.001), (0.395, y, top + 0.1962), hollow)

    # Reset button, programming pins, and the two lights.
    box("reset", (0.076, 0.076, 0.030), (0.386, -0.284, top + 0.015), steel, 0.004, 2)
    lathe("reset-cap", [(0.022, 0.0), (0.022, 0.014), (0.019, 0.017), (0.0, 0.017)], red, steps=20).location = (
        0.386,
        -0.284,
        top + 0.030,
    )
    box("icsp", (0.150, 0.082, 0.030), (0.032, -0.116, top + 0.015), plastic, 0.003, 1)
    for column in range(3):
        for row in (-1, 1):
            box(
                f"icsp{column}{row}",
                (0.012, 0.012, 0.078),
                (0.032 + (column - 1) * 0.048, -0.116 + row * 0.022, top + 0.063),
                gold,
                0.002,
                1,
            )
    box("led-l", (0.036, 0.024, 0.014), (0.194, -0.170, top + 0.007), amber, 0.003, 1)
    box("led-on", (0.036, 0.024, 0.014), (0.194, -0.236, top + 0.007), red, 0.003, 1)
    for i, (x, y) in enumerate(
        ((0.110, 0.095), (0.110, 0.055), (0.110, 0.015), (0.262, -0.176), (0.262, -0.236), (-0.110, 0.010), (-0.060, 0.010))
    ):
        box(f"r{i}", (0.026, 0.018, 0.010), (x, y, top + 0.005), plastic, 0.001, 1)
        for sign in (-1, 1):
            box(f"r{i}{sign}", (0.007, 0.019, 0.011), (x + sign * 0.0125, y, top + 0.0055), steel)

    # The silkscreen loop the replaced board carries, as one drawn line.
    loop = []
    for i in range(41):
        t = 2 * math.pi * i / 40
        bend = 1 + math.sin(t) ** 2
        loop.append((-0.262 + 0.140 * math.cos(t) / bend, -0.128 + 0.150 * math.sin(t) * math.cos(t) / bend))
    run("loop", loop, 0.019, silk)
    for x0, x1, y in ((-0.340, -0.052, 0.252), (-0.032, 0.246, 0.252), (-0.355, 0.214, -0.258)):
        run(f"rule{x0}{y}", [(x0, y), (x1, y)], 0.004, silk)
    for i in range(8):
        x = -0.308 + i * 0.034
        run(f"up{i}", [(x, 0.276), (x, 0.222 - i * 0.004), (x - 0.018, 0.204 - i * 0.004), (x - 0.018, 0.176)], 0.006, trace)
    for i in range(7):
        x = -0.110 + i * 0.036
        run(f"down{i}", [(x, -0.280), (x, -0.236 + i * 0.006), (x + 0.026, -0.210 + i * 0.006), (x + 0.026, -0.172)], 0.006, trace)
    for i in range(6):
        y = 0.066 + i * 0.013
        run(f"side{i}", [(-0.086, y), (-0.050, y), (-0.036, y + 0.014), (-0.024, y + 0.014)], 0.005, trace)
    for x, y in ((-0.462, 0.318), (-0.448, -0.316), (0.300, 0.300), (0.300, -0.316)):
        ring = lathe(f"hole{x}", [(0.021, 0.0008), (0.032, 0.0008)], gold, steps=20)
        ring.location = (x, y, top)
        bore = lathe(f"bore{x}", [(0.0, 0.0007), (0.021, 0.0007)], hollow, steps=20)
        bore.location = (x, y, top)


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

# ---------------------------------------------------------------------- plants

PLANT_SOURCES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "plants")


class Piece:
    """One connected piece of a source plant: a pot, a stem or a leaf."""

    def __init__(self, bm):
        self.bm = bm
        self.low = Vector(min(v.co[i] for v in bm.verts) for i in range(3))
        self.high = Vector(max(v.co[i] for v in bm.verts) for i in range(3))
        self.size = self.high - self.low
        self.middle = (self.high + self.low) / 2

    def spread(self):
        return min(self.size.x, self.size.y)


def pieces_of(name):
    """The CC0 plant this one refines, welded and split into its pieces."""
    bpy.ops.import_scene.gltf(filepath=os.path.join(PLANT_SOURCES, f"{name}.glb"))
    whole = bmesh.new()
    for obj in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        mesh = obj.data.copy()
        mesh.transform(obj.matrix_world)
        whole.from_mesh(mesh)
    for obj in list(bpy.context.scene.objects):
        bpy.data.objects.remove(obj)
    bmesh.ops.remove_doubles(whole, verts=whole.verts, dist=1e-4)
    whole.verts.ensure_lookup_table()
    seen, pieces = set(), []
    for start in whole.verts:
        if start.index in seen or not start.link_faces:
            continue
        seen.add(start.index)
        stack, group = [start], []
        while stack:
            vert = stack.pop()
            group.append(vert)
            for edge in vert.link_edges:
                other = edge.other_vert(vert)
                if other.index not in seen:
                    seen.add(other.index)
                    stack.append(other)
        part = bmesh.new()
        copies = {v.index: part.verts.new(v.co) for v in group}
        for face in {f for v in group for f in v.link_faces}:
            corners = [copies[v.index] for v in face.verts]
            if part.faces.get(corners) is None:
                part.faces.new(corners)
        bmesh.ops.recalc_face_normals(part, faces=part.faces)
        pieces.append(Piece(part))
    whole.free()
    return pieces


def refine(name, piece, materials, choose, levels, crease_angle, crease, rings=False):
    """Smooth a piece, then scale it back into its own box. The wind and the
    landing code tell pieces apart by those boxes. `rings` keeps only the level
    edges crisp, so a pot with eight flat sides comes out round."""
    bm = piece.bm
    for face in bm.faces:
        face.material_index = choose(face)
        face.smooth = True
    layer = bm.edges.layers.float.new("crease_edge")
    for edge in bm.edges:
        if len(edge.link_faces) != 2 or edge.calc_face_angle() < math.radians(crease_angle):
            continue
        rise = abs(edge.verts[0].co.z - edge.verts[1].co.z)
        if not rings or rise < edge.calc_length() * 0.2:
            edge[layer] = crease
    bmesh.ops.join_triangles(
        bm,
        faces=bm.faces,
        cmp_materials=True,
        angle_face_threshold=math.radians(30),
        angle_shape_threshold=math.radians(60),
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    obj = link(name, mesh)
    for material in materials:
        mesh.materials.append(material)
    if levels:
        modify(obj, "SUBSURF", levels=levels, render_levels=levels)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")
        mesh = obj.data
        points = [v.co for v in mesh.vertices]
        low = Vector(min(p[i] for p in points) for i in range(3))
        high = Vector(max(p[i] for p in points) for i in range(3))
        for vert in mesh.vertices:
            for i in range(3):
                if high[i] - low[i] > 1e-6:
                    share = (vert.co[i] - low[i]) / (high[i] - low[i])
                    vert.co[i] = piece.low[i] + share * piece.size[i]
    mesh.set_sharp_from_angle(angle=math.radians(55))
    return obj


def leaf_frame(obj, root, seed):
    """Per vertex: how far along the leaf (0 root, 1 tip), how far across it
    (-1 to 1), and a number of the leaf's own."""
    points = [v.co.copy() for v in obj.data.vertices]
    base = min(points, key=lambda p: (p - root).length)
    tip = max(points, key=lambda p: (p - base).length)
    axis = (tip - base).normalized()
    # The blade's plane: the widest direction square to its length.
    flat = [p - base - axis * (p - base).dot(axis) for p in points]
    side = max(flat, key=lambda p: p.length).normalized()
    length = max((tip - base).length, 1e-6)
    # Centred slice by slice, so the midrib follows a curved leaf.
    slices = 8
    spans = [[] for _ in range(slices + 1)]
    along = [min(max((p - base).dot(axis) / length, 0), 1) for p in points]
    for t, p in zip(along, flat):
        spans[round(t * slices)].append(p.dot(side))
    filled = [(i / slices, (min(s) + max(s)) / 2) for i, s in enumerate(spans) if s]
    half = max(abs(p.dot(side)) for p in flat) or 1

    def middle(t):
        for (t0, m0), (t1, m1) in zip(filled, filled[1:]):
            if t0 <= t <= t1:
                return m0 + (m1 - m0) * (t - t0) / (t1 - t0)
        return filled[-1][1]

    across = [(p.dot(side) - middle(t)) / half for t, p in zip(along, flat)]
    for key, values in (("along", along), ("across", across), ("seed", [seed] * len(points))):
        layer = obj.data.attributes.new(key, "FLOAT", "POINT")
        layer.data.foreach_set("value", values)


def attribute(shader, name):
    node = shader.nodes.new("ShaderNodeAttribute")
    node.attribute_name = name
    return Term(shader, node.outputs["Fac"])


def wave(shader, term):
    """0 to 1 and back, once per whole number of term."""
    sine = shader.math("SINE", (term * math.tau).socket, 0)
    return Term(shader, sine) * 0.5 + 0.5


def leaf_material(
    name, color, deep, pale, edge=None, veins=9, slant=0.5, vein=0.5, tip=None, rough=0.5, relief=0.004, rib=1.5, blotch=1.0
):
    s = Shader(name, color, rough)
    along, across, seed = (attribute(s, key) for key in ("along", "across", "seed"))
    s.mix_color((seed * 0.55).socket, deep)
    if blotch:
        s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(5), 0.45, 0.8), blotch), pale)
    # Older growth is darker at the root.
    s.mix_color(s.math("MULTIPLY", s.ramp((1 - along).socket, 0.55, 1.0), 0.6), deep)
    if edge:
        s.mix_color(s.ramp(across.abs().socket, 0.62, 0.74), edge)
    if veins:
        ribs = wave(s, (along - across.abs() * slant) * veins)
        lateral = s.math("MULTIPLY", s.ramp(ribs.socket, 0.86, 1.0), vein)
        s.mix_color(lateral, pale)
        s.bump(ribs.socket, -relief * 0.5)
    midrib = s.ramp((0.1 - across.abs()).socket, 0.03, 0.09)
    s.mix_color(s.math("MULTIPLY", midrib, min(1, vein * rib)), pale)
    s.bump(midrib, -relief)
    if tip:
        s.mix_color(s.ramp(along.socket, 0.72, 1.0), tip)
    s.mix_value("roughness", s.noise(18), rough + 0.14)
    return s.finish()


def clay_material(name, color, deep, bloom, scale=1.0, age=1.0):
    """Terracotta: fired unevenly, with a little salt drying out of it. `age`
    is how much of both, from 0 for a new pot."""
    s = Shader(name, color, 0.86)
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(3 / scale), 0.42, 0.72), age), deep)
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(9 / scale, 6), 0.56, 0.74), 0.45 * age), bloom)
    s.mix_color(s.math("MULTIPLY", s.cavity(0.06 * scale), 0.7), deep)
    s.bump(s.noise(60 / scale), 0.002 * scale)
    # Thrown on a wheel: faint rings up the wall.
    s.bump(s.noise(14 / scale, 2, (0.05, 0.05, 1)), 0.006 * scale)
    return s.finish()


def glaze_material(name, color, shade, speck, scale=1.0):
    s = Shader(name, color, 0.34)
    s.mix_color(s.ramp(s.noise(4 / scale), 0.5, 0.8), shade)
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(55 / scale, 2), 0.68, 0.72), 0.7), speck)
    s.mix_color(s.math("MULTIPLY", s.cavity(0.05 * scale), 0.5), shade)
    s.bump(s.noise(7 / scale, 2), 0.004 * scale)
    return s.finish()


def soil_material(scale=1.0):
    s = Shader("Soil", "#3b271b", 0.97)
    grain = s.pebbles(26 / scale)
    s.mix_color(s.ramp(grain, 0.35, 0.8), "#1d130d")
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(40 / scale), 0.62, 0.7), 0.7), "#7a624c")
    s.bump(grain, -0.012 * scale)
    return s.finish()


def bark_material(name, color, deep, rings):
    s = Shader(name, color, 0.9)
    height = s.position()[2] + Term(s, s.noise(6)) * 0.03
    ring = wave(s, height * rings)
    s.mix_color(s.ramp(ring.socket, 0.6, 1.0), deep)
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(22, 5, (1, 1, 0.3)), 0.5, 0.75), 0.6), deep)
    s.bump(ring.socket, -0.008)
    return s.finish()


def stem_material(color, deep):
    s = Shader("Stem", color, 0.6)
    s.mix_color(s.ramp(s.noise(8), 0.4, 0.75), deep)
    return s.finish()


def grow(name, pot, stem, leaf, is_stem=None, leaf_levels=1, scale=1.0, fixed=None, crease=0.6):
    """Rebuild one plant. `leaf` picks a material for a leaf piece; leaves with
    no stems grow out of the soil."""
    pieces = pieces_of(name)
    soil = soil_material(scale)
    widest = max(piece.spread() for piece in pieces)
    is_fixed = fixed or (lambda piece: piece.spread() == widest)
    pots = [piece for piece in pieces if is_fixed(piece)]
    rest = [piece for piece in pieces if not is_fixed(piece)]
    stems = [piece for piece in rest if is_stem and is_stem(piece)]
    leaves = [piece for piece in rest if piece not in stems]
    stem_points = [v.co.copy() for piece in stems for v in piece.bm.verts]
    low = min(piece.low.z for piece in pots)
    high = max(piece.high.z for piece in pots)

    for index, piece in enumerate(pots):
        middle, reach = piece.middle, max(piece.size.x, piece.size.y) / 2

        def is_soil(face):
            centre = face.calc_center_median()
            inside = math.hypot(centre.x - middle.x, centre.y - middle.y) < reach * 0.86
            share = (centre.z - low) / (high - low)
            return int(inside and face.normal.z > 0.9 and 0.5 < share < 0.96)

        flat = piece.size.z < 0.001
        refine(f"pot{index}", piece, [pot, soil], is_soil, 0 if flat else 1, 32, 0.75, rings=True)
    for index, piece in enumerate(stems):
        refine(f"stem{index}", piece, [stem], lambda face: 0, 1, 70, 0.4)
    draw = random.Random(name)
    for index, piece in enumerate(leaves):
        points = [v.co.copy() for v in piece.bm.verts]
        if stem_points:
            root = min(points, key=lambda p: min((p - q).length for q in stem_points))
        else:
            root = min(points, key=lambda p: p.z)
        levels = leaf_levels(piece) if callable(leaf_levels) else leaf_levels
        obj = refine(f"leaf{index}", piece, [leaf(piece)], lambda face: 0, levels, 50, crease)
        leaf_frame(obj, root, draw.random())


def potted_plant():
    grow(
        "potted-plant",
        clay_material("Clay", "#a94f33", "#7c3521", "#c98a6c", 0.13),
        stem_material("#5d7a37", "#40572a"),
        lambda piece, m=leaf_material("Leaf", "#4f8a3c", "#2c5a2a", "#93b862", veins=7, relief=0.0006): m,
        is_stem=lambda p: p.low.z < 0.115 and p.size.x < 0.03,
        scale=0.13,
    )


def pothos():
    leaf = leaf_material(
        "Leaf", "#558f3f", "#2f6230", "#c3cf74", veins=5, slant=0.7, vein=0.6, rough=0.36, relief=0.003
    )
    grow(
        "pothos",
        glaze_material("Glaze", "#e6ddcd", "#cbbda6", "#8f7a60", 0.5),
        stem_material("#7a9548", "#55743a"),
        lambda piece: leaf,
        is_stem=lambda p: p.size.z > 0.45,
        scale=0.5,
    )


def monstera():
    """Plainer than the small plants: it is the biggest thing in the About view,
    and full veins and mottling made it look pasted in from another room
    (Owner, 2026-12-22)."""
    leaf = leaf_material(
        "Leaf",
        *("#417f3c", "#2c6433", "#5f9a4a"),
        **dict(veins=6, slant=0.6, vein=0.3, rib=2.2, rough=0.56, relief=0.004, blotch=0.0),
    )
    grow(
        "monstera",
        clay_material("Clay", "#b77a52", "#9a6241", "#d8b392", age=0.25),
        stem_material("#5e8240", "#41622f"),
        lambda piece: leaf,
        is_stem=lambda p: abs(p.low.z - 0.4812) < 0.003,
    )


def yucca():
    leaf = leaf_material(
        "Leaf", "#5b8c4a", "#2f5f38", "#a9bd6a", veins=0, vein=0.35, tip="#9a9a4e", rough=0.48, relief=0.004
    )
    grow(
        "yucca-plant",
        clay_material("Clay", "#b9805a", "#8f5b3b", "#dab899", 0.6),
        bark_material("Bark", "#9a7a56", "#5b432e", 11),
        lambda piece: leaf,
        is_stem=lambda p: max(p.size.x, p.size.y) < 0.14,
        scale=0.6,
    )


def sansevieria():
    s = Shader("Blade", "#6f9163", 0.42)
    along, across, seed = (attribute(s, key) for key in ("along", "across", "seed"))
    wobble = Term(s, s.noise(7, 3)) * 0.9
    bands = wave(s, along * 9 + seed + wobble)
    s.mix_color(s.ramp(bands.socket, 0.45, 0.75), "#28482f")
    s.mix_color(s.math("MULTIPLY", s.ramp(s.noise(30, 3, (1, 1, 0.1)), 0.55, 0.75), 0.4), "#9fb487")
    s.mix_color(s.ramp(across.abs().socket, 0.66, 0.74), "#d8cf86")
    s.bump(s.noise(24, 2, (1, 1, 0.05)), 0.006)
    blade = s.finish()
    grow(
        "sansevieria",
        clay_material("Clay", "#b77f58", "#8b5637", "#dcbb9c", 1.4),
        None,
        lambda piece: blade,
        leaf_levels=0,
        scale=1.4,
        fixed=lambda p: p.spread() > 1.0,
    )


def succulents():
    rose = leaf_material("Rose", "#b9836f", "#8a9a7c", "#dfb09a", veins=0, vein=0, tip="#a8433f", rough=0.6)
    haworthia = leaf_material("Haworthia", "#47763f", "#2b5232", "#e4e6cf", veins=6, slant=0, vein=0.85, rough=0.5, rib=0)
    agave = leaf_material(
        "Agave", "#6d9187", "#48695f", "#a9c2b2", edge="#c9d3b0", veins=0, vein=0.2, tip="#6b3f35", rough=0.66
    )
    sedum = leaf_material("Sedum", "#7ea35a", "#547c42", "#b8cc85", veins=0, vein=0, tip="#c0574a", rough=0.55)

    def pick(piece):
        x, y = piece.middle.x, piece.middle.y
        beds = (
            (rose, -0.345, 0.16),
            (haworthia, -0.115, -0.24),
            (agave, 0.33, -0.055),
            (sedum, 0.07, 0.34),
        )
        return min(beds, key=lambda bed: math.hypot(x - bed[1], y - bed[2]))[0]

    grow(
        "succulent-pot",
        glaze_material("Glaze", "#e9e5da", "#cfc8b8", "#9a8b76"),
        None,
        pick,
        # The rose's petals are the coarse ones; the rest are fine as they are.
        leaf_levels=lambda piece: int(pick(piece) is rose),
    )


def cactus():
    def skin(name, color, deep, pale):
        s = Shader(name, color, 0.62)
        s.mix_color(s.ramp(s.noise(5), 0.4, 0.75), deep)
        spines = s.pebbles(20)
        s.mix_color(s.ramp(s.math("SUBTRACT", 0.3, spines), 0.02, 0.12), pale)
        s.bump(s.ramp(s.math("SUBTRACT", 0.45, spines), 0.0, 0.4), 0.008)
        return s.finish()

    green = skin("Green", "#527d3d", "#32572c", "#e6dfb8")
    blue = skin("Blue", "#5c8a7b", "#3b655b", "#ece6cc")
    grow(
        "cactus",
        glaze_material("Glaze", "#e9e5da", "#cfc8b8", "#9a8b76"),
        None,
        lambda p: blue if p.middle.x > 0.2 and p.middle.y > -0.3 and p.size.z > 0.1 and p.spread() > 0.1 else green,
        crease=0.0,
    )


# ------------------------------------------------------- cup, mic, plain props


def cup_tea():
    """0.113 x 0.113 x 0.0505: a cream teacup on its saucer, handle at +x."""
    glaze = Shader("Glaze", "#efe6d3", 0.3)
    glaze.mix_color(glaze.math("MULTIPLY", glaze.ramp(glaze.noise(26, 3), 0.45, 0.8), 0.5), "#e3d6bd")
    glaze.mix_color(glaze.math("MULTIPLY", glaze.cavity(0.006), 0.55), "#a08a6b")
    glaze = glaze.finish()
    band = Shader("Band", "#5e73a8", 0.32).finish()
    tea = Shader("Tea", "#a5602a", 0.12)
    radius = tea.position()
    edge = (radius[0] * radius[0] + radius[1] * radius[1]).sqrt()
    tea.mix_color(tea.ramp(edge.socket, 0.024, 0.0345), "#c98a45")
    tea = tea.finish()

    lathe(
        "saucer",
        [
            *((0.0, 0.0022), (0.0190, 0.0022), (0.0198, 0.0), (0.0222, 0.0), (0.0234, 0.0026)),
            *((0.0360, 0.0038), (0.0480, 0.0058), (0.0545, 0.0080), (0.0563, 0.0091)),
            *((0.0565, 0.0099), (0.0557, 0.0105), (0.0540, 0.0101)),
        ],
        glaze,
        64,
    )
    lathe("saucer-band", [(0.0540, 0.0101), (0.0516, 0.0092)], band, 64)
    lathe(
        "saucer-well",
        [
            *((0.0516, 0.0092), (0.0440, 0.0073), (0.0330, 0.0060), (0.0262, 0.0060)),
            *((0.0250, 0.0066), (0.0238, 0.0060), (0.0, 0.0058)),
        ],
        glaze,
        64,
    )
    lathe(
        "cup",
        [
            *((0.0, 0.0085), (0.0160, 0.0085), (0.0168, 0.0060), (0.0190, 0.0060)),
            *((0.0198, 0.0072), (0.0196, 0.0092), (0.0222, 0.0112), (0.0272, 0.0150)),
            *((0.0312, 0.0200), (0.0337, 0.0265), (0.0350, 0.0340), (0.0359, 0.0420)),
            (0.0363, 0.0456),
        ],
        glaze,
        64,
    )
    lathe("cup-band", [(0.0363, 0.0456), (0.0366, 0.0480)], band, 64)
    lathe(
        "cup-lip",
        [
            *((0.0366, 0.0480), (0.0370, 0.0498), (0.0366, 0.0505), (0.0358, 0.0501)),
            *((0.0353, 0.0480), (0.0348, 0.0440), (0.0342, 0.0390)),
        ],
        glaze,
        64,
    )
    lathe("tea", [(0.0349, 0.0449), (0.0342, 0.0443), (0.0, 0.0443)], tea, 48)
    loop = catmull(
        [
            *((0.0335, 0, 0.0420), (0.0385, 0, 0.0462), (0.0440, 0, 0.0476)),
            *((0.0482, 0, 0.0445), (0.0490, 0, 0.0385), (0.0466, 0, 0.0322)),
            *((0.0412, 0, 0.0268), (0.0325, 0, 0.0238)),
        ],
        5,
    )
    last = len(loop) - 1
    radii = [0.0026 + 0.0012 * (2 * i / last - 1) ** 4 for i in range(last + 1)]
    sweep("handle", loop, radii, glaze, sides=12, flatten=1.45)


def microphone():
    """3.5422 across the grille, 11.1418 long: a stage vocal mic standing on
    its tail. The room lays it down with -x up and -y toward the visitor."""
    body = Shader("Body", "#3a3a3d", 0.5, 0.12)
    body.bump(body.noise(16, 3), 0.006)
    body.mix_color(body.edge_wear(0.05), "#6a6865")
    body = body.finish()
    dark = Shader("Dark", "#1d1d1f", 0.62).finish()
    steel = Shader("Steel", "#c3c6c9", 0.3, ROOM_METAL)
    steel.mix_color(steel.ramp(steel.cavity(0.12), 0.35, 0.9), "#4a4744")
    steel = steel.finish()
    mesh = Shader("Mesh", "#b9bcbf", 0.34, ROOM_METAL)
    x, y, z = mesh.position((0, 0, 9.4))
    turn = Term(mesh, mesh.math("ARCTAN2", y.socket, x.socket)) * (18 / math.tau)
    rise = z * 1.55
    # Two sets of wires crossing on the diagonal, with dark gaps between.
    wires = mesh.math("MAXIMUM", wave(mesh, turn + rise).socket, wave(mesh, turn - rise).socket)
    gap = mesh.math("SUBTRACT", 1.0, mesh.ramp(wires, 0.5, 0.78))
    mesh.mix_color(gap, "#26262a")
    mesh.mix_value("roughness", gap, 0.85)
    mesh.mix_value("metallic", gap, 0.0)
    mesh.bump(mesh.ramp(wires, 0.4, 1.0), 0.06)
    mesh = mesh.finish()

    lathe(
        "tail",
        [
            *((0.0, 0.10), (0.52, 0.10), (0.55, 0.0), (0.70, 0.0), (0.735, 0.04)),
            (0.739, 0.22),
        ],
        steel,
        48,
    )
    lathe("tail-gap", [(0.739, 0.22), (0.700, 0.24), (0.700, 0.32), (0.750, 0.34)], dark, 48)
    lathe(
        "body",
        [
            *((0.750, 0.34), (0.768, 0.40), (0.84, 1.5), (0.93, 3.0), (1.02, 4.6), (1.10, 6.2)),
            *((1.155, 7.5), (1.20, 7.80), (1.30, 7.98), (1.385, 8.06), (1.40, 8.12)),
        ],
        body,
        48,
    )
    lathe("neck-gap", [(1.40, 8.12), (1.33, 8.15), (1.33, 8.22), (1.40, 8.25)], dark, 48)
    lathe("basket", [(1.40, 8.25), (1.47, 8.42), (1.58, 8.76), (1.68, 9.10), (1.715, 9.24)], mesh, 48)
    lathe(
        "band",
        [
            *((1.715, 9.24), (1.752, 9.25), (1.7711, 9.28), (1.7711, 9.48)),
            *((1.752, 9.52), (1.715, 9.53)),
        ],
        steel,
        48,
    )
    dome = [
        (1.70 * math.cos(math.pi / 2 * i / 12) ** 0.92, 9.53 + 1.6118 * math.sin(math.pi / 2 * i / 12))
        for i in range(12)
    ]
    lathe("dome", [*dome, (0.0, 11.1418)], mesh, 48)

    # The switch, on the side the room turns up and toward the visitor.
    angle = math.radians(212)
    plate = box("plate", (0.10, 0.62, 1.5), (0, 0, 0), dark, 0.03)
    slide = box("slide", (0.16, 0.34, 0.50), (0, 0, 0), steel, 0.05)
    for part, reach, height in ((plate, 1.035, 5.6), (slide, 1.13, 5.85)):
        part.rotation_euler = (0, math.radians(2.9), angle)
        part.location = (reach * math.cos(angle), reach * math.sin(angle), height)


def plain(name, color, alpha=1.0):
    """A flat colour for a prop the room tints by material name. Nothing is
    baked for these, so the shape has to carry them."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*srgb(color), 1)
    bsdf.inputs["Roughness"].default_value = 0.7
    bsdf.inputs["Alpha"].default_value = alpha
    # A clear part drawn on both sides would stack up twice the layers.
    material.use_backface_culling = alpha < 1
    return material


def wire(name, points, radius, material, sides=6):
    """A round tube that holds its section through any bend, which sweep can't
    once the path runs along y."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = max(0, sides // 2 - 2)
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for target, point in zip(spline.points, points):
        target.co = (*point, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj)
    bpy.data.objects.remove(obj)
    mesh.materials.clear()
    mesh.materials.append(material)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return link(name, mesh)


def soda_can():
    """6.1142 across, 10.0583 tall. The room wraps a printed label just proud
    of the straight wall, from z 1.27 to 8.79."""
    rim = plain("78909C", "#78909c")
    paint = plain("F44336", "#f44336")
    tab = plain("FFFFFF", "#cdd3d7")
    wall = 3.0571
    lathe(
        "base",
        [
            *((0.0, 0.62), (1.2, 0.48), (1.95, 0.16), (2.08, 0.02), (2.18, 0.0), (2.30, 0.03)),
            *((2.42, 0.16), (2.66, 0.42), (2.88, 0.62), (2.98, 0.78)),
        ],
        rim,
        56,
    )
    lathe(
        "wall",
        [
            *((2.98, 0.78), (3.035, 0.95), (wall, 1.15), (wall, 8.72), (3.03, 8.90), (2.94, 9.10)),
            *((2.78, 9.34), (2.62, 9.55), (2.54, 9.68)),
        ],
        paint,
        56,
    )
    lathe(
        "lid",
        [
            *((2.54, 9.68), (2.52, 9.76), (2.58, 9.84), (2.66, 9.90), (2.68, 9.97), (2.64, 10.03)),
            *((2.57, 10.05), (2.50, 10.03), (2.44, 9.95), (2.34, 9.60), (2.26, 9.54), (2.16, 9.58)),
            *((2.12, 9.72), (2.04, 9.78), (0.0, 9.80)),
        ],
        rim,
        56,
    )
    mouth = [
        (0.86 * math.cos(math.tau * i / 28), -1.02 + 0.66 * math.sin(math.tau * i / 28), 9.80)
        for i in range(29)
    ]
    wire("mouth", mouth, 0.05, rim, 6)
    # A flat ring to pull, a solid nose over the mouth, and the rivet.
    ring = lathe("ring", [(0.34, 0.0), (0.38, 0.12), (0.56, 0.12), (0.62, 0.0), (0.34, 0.0)], tab, 28)
    ring.scale, ring.location = (0.95, 1.12, 1), (0, 0.62, 9.90)
    nose = lathe("nose", [(0.0, 0.0), (0.54, 0.0), (0.56, 0.06), (0.50, 0.13), (0.0, 0.13)], tab, 28)
    nose.scale, nose.location = (1.0, 0.92, 1), (0, -0.20, 9.895)
    lathe("rivet", [(0.24, 9.80), (0.24, 10.02), (0.19, 10.0583), (0.0, 10.0583)], tab, 20)


def lamp_floor():
    """0.1756 across the shade, 0.86 tall. UnitTalks lights the shade from its
    own numbers: z 0.6815 to 0.86, radius 0.0878 at the mouth, 0.0623 on top."""
    metal = plain("metal", "#8d9aa0")
    lamp = plain("lamp", "#d8c27a")
    lathe(
        "base",
        [
            *((0.0, 0.0), (0.0740, 0.0), (0.0760, 0.0015), (0.0762, 0.0070), (0.0745, 0.0100)),
            *((0.0690, 0.0118), (0.0400, 0.0150), (0.0200, 0.0175), (0.0125, 0.0215)),
            *((0.0098, 0.0290), (0.0086, 0.0400), (0.0072, 0.0500)),
        ],
        metal,
        56,
    )
    lathe(
        "pole",
        [
            *((0.0072, 0.0500), (0.0072, 0.3820), (0.0096, 0.3845), (0.0096, 0.3965)),
            *((0.0072, 0.3990), (0.0072, 0.7200), (0.0110, 0.7230), (0.0125, 0.7280)),
            *((0.0125, 0.7560), (0.0105, 0.7607), (0.0, 0.7607)),
        ],
        metal,
        24,
    )
    slope = (0.0878 - 0.0623) / (0.86 - 0.6815)

    def wall(z, inset=0.0):
        return (0.0878 - (z - 0.6815) * slope - inset, z)

    lathe(
        "shade",
        [
            *(wall(0.6815, 0.0014), wall(0.6821), wall(0.6880), wall(0.6888, 0.0008)),
            *(wall(0.7300, 0.0008), wall(0.7900, 0.0008), wall(0.8528, 0.0008)),
            *(wall(0.8536), wall(0.8594), wall(0.86, 0.0014)),
            *(wall(0.8590, 0.0028), wall(0.7700, 0.0028), wall(0.6825, 0.0028), wall(0.6815, 0.0014)),
        ],
        lamp,
        64,
    )
    # The spider that carries the shade.
    wire("stalk", [(0, 0, 0.7600), (0, 0, 0.8480)], 0.0022, metal)
    for i in range(3):
        turn = math.tau * i / 3 + 0.5
        reach = wall(0.8470, 0.0024)[0]
        wire(
            f"arm{i}",
            [(0, 0, 0.8470), (reach * math.cos(turn), reach * math.sin(turn), 0.8470)],
            0.0014,
            metal,
        )


def open_book():
    """0.873 x 0.7402 x 0.1263, spine along y. A butterfly rests on the left
    page's crest, so each page keeps the height it had there."""
    paper = plain("Beige", "#e8dcc0")
    cloth = plain("DarkRed", "#7a2c26")
    half = 0.4365
    for side in (-1, 1):
        box(f"board{side}", (half - 0.022, 0.7402, 0.015), (side * (half + 0.022) / 2, 0, 0.0095), cloth, 0.004)
    box("spine", (0.052, 0.7402, 0.012), (0, 0, 0.006), cloth, 0.004)
    left = [(0.0, 0.074), (0.02, 0.085), (0.06, 0.099), (0.10, 0.111), (0.16, 0.1195), (0.22, 0.1226)]
    left += [(0.28, 0.1222), (0.33, 0.1185), (0.375, 0.1110)]
    right = [(0.0, 0.074), (0.02, 0.086), (0.06, 0.100), (0.10, 0.112), (0.16, 0.1195), (0.22, 0.1220)]
    right += [(0.27, 0.1185), (0.33, 0.1090), (0.375, 0.0980)]
    draw = random.Random("open-book")
    for side, crest in ((-1, left), (1, right)):
        top = [(p.x, p.y) for p in catmull([(x, z, 0) for x, z in crest], 3)]
        layers = 9
        for layer in range(layers):
            # Gatherings of pages, each a little out of line with the next, and
            # stepping in toward the top the way an open block fans.
            low, high = layer / layers, (layer + 1) / layers
            step = 0.012 * (1 - high) + draw.uniform(-0.0022, 0.0022)
            depth = 0.3440 + draw.uniform(-0.0022, 0.0022)
            bm = bmesh.new()
            rows = []
            for y in (-depth, depth):
                for share in (low, high):
                    rows.append(
                        [
                            bm.verts.new(
                                (side * x * (1 + step / 0.375), y, 0.017 + (z - 0.017) * share)
                            )
                            for x, z in top
                        ]
                    )
            a, b, c, d = rows
            for i in range(len(top) - 1):
                bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
                bm.faces.new((c[i], c[i + 1], d[i + 1], d[i]))
                bm.faces.new((b[i], b[i + 1], d[i + 1], d[i]))
            bm.faces.new((a[-1], b[-1], d[-1], c[-1]))
            from_bmesh(f"pages{side}-{layer}", bm, paper)
    # One leaf still lifting off the left page.
    curl = catmull(
        [(-0.004, 0, 0.0780), (-0.10, 0, 0.1140), (-0.20, 0, 0.1250), (-0.29, 0, 0.1258), (-0.352, 0, 0.1210)],
        4,
    )
    bm = bmesh.new()
    rows = [
        [bm.verts.new((p.x, y, p.z + lift)) for p in curl]
        for lift, y in ((0, -0.341), (0, 0.341), (-0.0012, -0.341), (-0.0012, 0.341))
    ]
    for front, back in ((rows[0], rows[1]), (rows[2], rows[3]), (rows[0], rows[2]), (rows[1], rows[3])):
        for i in range(len(curl) - 1):
            bm.faces.new((front[i], front[i + 1], back[i + 1], back[i]))
    bm.faces.new((rows[0][-1], rows[1][-1], rows[3][-1], rows[2][-1]))
    from_bmesh("leaf", bm, paper)


def shaker():
    """A clear shaker bottle with its cap flipped open, cup axis on the origin
    and 0.42 tall. The room tints the cup and lid for each of the three."""
    cup = plain("Cup", "#b7c0bf", 0.34)
    lid = plain("Lid", "#343a3c")
    deep = plain("LidDeep", "#2c3234")
    steel = plain("Whisk", "#b9c2c3")
    ink = plain("Ticks", "#66706f")

    lathe(
        "cup",
        [
            *((0.0, 0.0050), (0.0440, 0.0045), (0.0475, 0.0), (0.0515, 0.0), (0.0545, 0.0025)),
            *((0.0556, 0.0080), (0.0570, 0.0500), (0.0600, 0.1300), (0.0632, 0.2150)),
            *((0.0645, 0.2480), (0.0672, 0.2510), (0.0672, 0.2550), (0.0650, 0.2580)),
            *((0.0655, 0.2800), (0.0625, 0.2800), (0.0605, 0.2150), (0.0572, 0.1300)),
            *((0.0540, 0.0500), (0.0522, 0.0180), (0.0480, 0.0120), (0.0, 0.0110)),
        ],
        cup,
        48,
    )
    # The screw collar, ribbed for grip.
    collar = lathe(
        "collar",
        [
            *((0.0665, 0.2640), (0.0715, 0.2632), (0.0735, 0.2655), (0.0740, 0.2700)),
            *((0.0762, 0.3040), (0.0764, 0.3095), (0.0745, 0.3140), (0.0700, 0.3165)),
            *((0.0650, 0.3180), (0.0640, 0.3210), (0.0618, 0.3245), (0.0560, 0.3265), (0.0, 0.3285)),
        ],
        lid,
        96,
    )
    for vertex in collar.data.vertices:
        if 0.2690 < vertex.co.z < 0.3050:
            turn = math.atan2(vertex.co.y, vertex.co.x)
            swell = 1 - 0.016 * (0.5 + 0.5 * math.cos(turn * 32))
            vertex.co.x *= swell
            vertex.co.y *= swell
    spout = lathe(
        "spout",
        [
            *((0.0320, 0.3240), (0.0300, 0.3290), (0.0285, 0.3400), (0.0262, 0.3620)),
            *((0.0270, 0.3650), (0.0285, 0.3680), (0.0285, 0.3730), (0.0268, 0.3755)),
            *((0.0225, 0.3755), (0.0210, 0.3725), (0.0200, 0.3560), (0.0, 0.3550)),
        ],
        deep,
        40,
    )
    spout.location.x = 0.025
    # The carry loop: a flat strap arching over the deck.
    arch = [
        (0.0560 * math.cos(math.pi * i / 24), 0, 0.3250 + 0.0660 * math.sin(math.pi * i / 24) ** 0.85)
        for i in range(25)
    ]
    sweep("loop", arch, [0.0056 + 0.0018 * abs(1 - i / 12) for i in range(25)], lid, 12, 1.5)
    for x in (-0.056, 0.056):
        lathe(
            f"boss{x}",
            [(0.0130, 0.3215), (0.0128, 0.3290), (0.0110, 0.3345), (0.0070, 0.3370), (0.0, 0.3375)],
            lid,
            24,
        ).location.x = x
    # The flip cap, hinged at the left shoulder and thrown back.
    lean = Vector((-math.sin(0.5), 0, math.cos(0.5)))
    root = Vector((-0.050, 0, 0.330))
    sweep(
        "flip",
        [root + lean * d for d in (-0.004, 0.004, 0.014, 0.034, 0.056, 0.074, 0.083, 0.087)],
        [0.0066, 0.0082, 0.0072, 0.0060, 0.0062, 0.0078, 0.0070, 0.0040],
        deep,
        16,
        1.75,
    )
    plug = lathe(
        "plug",
        [(0.0125, -0.002), (0.0128, 0.004), (0.0105, 0.0065), (0.0090, 0.0120), (0.0070, 0.0135), (0.0, 0.0138)],
        deep,
        28,
    )
    # Its stopper faces the spout it swings down onto.
    plug.rotation_euler = Vector((math.cos(0.5), 0, math.sin(0.5))).to_track_quat("Z", "Y").to_euler()
    plug.location = root + lean * 0.072
    hinge = lathe("hinge", [(0.0, -0.017), (0.0066, -0.017), (0.0074, -0.016), (0.0074, 0.016), (0.0066, 0.017), (0.0, 0.017)], lid, 20)
    hinge.rotation_euler.x = math.pi / 2
    hinge.location = root

    # The whisk ball, resting on the bottom of the cup.
    coil = []
    for i in range(121):
        t = i / 120
        around = 0.0385 * math.sin(math.pi * (0.06 + 0.88 * t))
        angle = t * math.tau * 7
        coil.append(
            (math.cos(angle) * around, math.sin(angle) * around, 0.0525 - 0.0385 * math.cos(math.pi * (0.06 + 0.88 * t)))
        )
    wire("whisk", coil, 0.0019, steel, 6)
    # Moulded measures, curving with the wall on the visitor's right.
    for index, z in enumerate((0.085, 0.130, 0.175, 0.220)):
        reach = 0.0556 + (z - 0.008) * (0.0632 - 0.0556) / 0.207 + 0.0004
        span = 0.44 if index % 2 == 0 else 0.28
        wire(
            f"tick{index}",
            [
                (reach * math.cos(a), reach * math.sin(a), z)
                for a in (math.radians(-38) - span * k / 6 for k in range(7))
            ],
            0.0012,
            ink,
            4,
        )


def desk_lamp():
    """0.4155 tall. One oak shape from three feet to a soft bend, and a plain
    linen shade. The room cuts the shade and the swivel away and turns them on
    deskLampHead.ts's hinge, and it lights the shade's own mouth, so the hinge,
    axis, wall and feet are the ones measured on the lamp this replaces. No box
    to fit: scaling it would move the hinge."""
    oak = Shader("Oak", "#5c4229", 0.65)
    oak.mix_color(oak.ramp(oak.noise(34, 5, (5, 5, 0.7)), 0.42, 0.72), "#4b3521")
    oak.bump(oak.noise(60, 3, (5, 5, 0.6)), 0.0002)
    oak = oak.finish()
    linen = Shader("Linen", "#a58a63", 0.86)
    linen.mix_color(linen.ramp(linen.noise(420, 3), 0.45, 0.8), "#9c8159")
    linen.bump(linen.noise(700, 2), 0.0003)
    linen = linen.finish()

    def at(x, y, z):
        """From the room's frame, y up and z to the front."""
        return Vector((x, -z, y))

    pivot, vent = at(0, 0.34283, -0.010554), at(0, 0.3989, 0.0107)
    axis = at(0, -0.9167, 0.3996).normalized()
    outward = (pivot - vent - axis * (pivot - vent).dot(axis)).normalized()
    hub, elbow = at(0, 0.084, 0), at(0, 0.2763, -0.0972)
    tip = pivot + outward * 0.006

    def arc(a, b, c, steps):
        """A quadratic curve from a to c, pulled toward b."""
        return [
            a * (1 - t) ** 2 + b * (2 * t * (1 - t)) + c * t * t
            for t in (i / steps for i in range(steps + 1))
        ]

    def tube(name, points, radii, sides=24):
        """A round tube for a path that never runs along x."""
        bm = bmesh.new()
        side, rings = Vector((1, 0, 0)), []
        for i, point in enumerate(points):
            along = points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
            across = along.cross(side).normalized()
            flank = across.cross(along).normalized()
            rings.append(
                [
                    bm.verts.new(
                        point
                        + (flank * math.cos(turn) + across * math.sin(turn)) * radii[i]
                    )
                    for turn in (math.tau * k / sides for k in range(sides))
                ]
            )
        for lower, upper in zip(rings, rings[1:]):
            for k in range(sides):
                j = (k + 1) % sides
                bm.faces.new((lower[k], lower[j], upper[j], upper[k]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        return from_bmesh(name, bm, oak)

    rise = (elbow - hub).normalized()
    start, bend = hub + rise * 0.012, 0.034
    enter = elbow - rise * bend
    leave = elbow + (tip - elbow).normalized() * bend
    path = [start.lerp(enter, i / 24) for i in range(24)]
    path += arc(enter, elbow, leave, 20)
    path += [leave.lerp(tip, i / 8) for i in range(1, 9)]
    last = len(path) - 1
    wood = [
        tube(
            "stem",
            path,
            [(0.0062 - 0.0026 * i / last) * min(1, 0.4 + 0.6 * i / 4) for i in range(last + 1)],
        )
    ]
    for index, foot in enumerate(((0.0527, 0.0256), (-0.0527, 0.0197), (0, -0.049))):
        leg = arc(at(foot[0], 0, foot[1]), hub - rise * 0.004, hub + rise * 0.034, 26)
        # Each leg thins to nothing inside the stem, which leaves no collar.
        radii = [
            (0.0034 + 0.0020 * min(1, i / 16)) * (1 if i < 17 else 1 - 0.6 * (i - 17) / 9)
            for i in range(27)
        ]
        wood.append(tube(f"leg{index}", leg, radii))
    # Melt the four tubes into one skin, soften where they meet, then thin it.
    bpy.ops.object.select_all(action="DESELECT")
    for part in wood:
        part.select_set(True)
    bpy.context.view_layer.objects.active = wood[0]
    bpy.ops.object.join()
    frame = wood[0]
    modify(frame, "REMESH", mode="VOXEL", voxel_size=0.0006, use_smooth_shade=True)
    modify(frame, "SMOOTH", factor=0.5, iterations=24)
    modify(frame, "DECIMATE", ratio=0.02)
    # Feet flat on the plank: cut the tubes' slanted ends level.
    bpy.ops.object.convert(target="MESH")
    for vertex in frame.data.vertices:
        vertex.co.z = max(vertex.co.z, 0)

    def turned(name, profile, material, center, direction, steps):
        part = lathe(name, profile, material, steps)
        turn = direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
        part.matrix_world = Matrix.Translation(center) @ turn
        return part

    ball = 0.0052
    turned(
        "swivel",
        [
            (ball * math.sin(math.pi * i / 10), -ball * math.cos(math.pi * i / 10))
            for i in range(11)
        ],
        oak,
        pivot + outward * 0.004,
        Vector((0, 0, 1)),
        16,
    )
    # The shade, measured down its axis from the vent: a closed top with a soft
    # shoulder that meets the straight wall on its own slope, and a folded hem.
    length, slope, top, soft = 0.11, 0.2, -0.002, 0.009
    lean = math.pi / 2 - math.atan(slope)
    meet = top + soft - soft * math.cos(lean)

    def wall(t):
        return 0.0336 + slope * t

    middle = wall(meet) - soft * math.sin(lean)
    shoulder = [
        (middle + soft * math.sin(lean * i / 7), top + soft - soft * math.cos(lean * i / 7))
        for i in range(8)
    ]
    turned(
        "shade",
        [
            *((0, top - 0.0008), (middle * 0.6, top - 0.0005)),
            *shoulder,
            *((wall(0.04), 0.04), (wall(0.075), 0.075), (wall(length - 0.0008), length - 0.0008)),
            *((wall(length) - 0.0008, length), (wall(length) - 0.0018, length - 0.0006)),
            *((wall(0.09) - 0.0022, 0.09), (wall(0.05) - 0.0022, 0.05)),
        ],
        linen,
        vent,
        axis,
        56,
    )


# build, box (x, y, z), island margin, texture share by material, texture size
PROPS = {
    "trophy": (trophy, (0.1652, 0.1186, 0.2923), 0.02, {"Plate": 1.8, "Engraving": 1.8}, 512),
    "dumbbell": (dumbbell, (0.4666, 0.1837, 0.1590), 0.02, {"Knurl": 2.2, "Lettering": 2.0}, 512),
    "circuit-board": (circuit_board, (3.8875, 0.0778, 2.5866), 0.05, {}, 384),
    "barbell": (barbell, (3.2454, 0.6585, 0.6585), 0.02, {"Knurl": 1.6, "Lettering": 2.4}, 512),
    "basketball": (basketball, (1.0976, 1.0976, 1.0976), 0.02, {}, 384),
    "baseball": (baseball, (0.8785, 0.8785, 0.8785), 0.02, {"Thread": 0.6}, 256),
    "kettle": (kettle, (0.8126, 0.6, 0.5952), 0.02, {}, 384),
    "arduino": (arduino, (1.0108, 0.719, 0.2662), 0.02, {}, 384),
    # No box: a plant's pieces each keep the box they had in its source.
    "potted-plant": (potted_plant, None, 0.02, {"Soil": 0.6}, 256),
    "pothos": (pothos, None, 0.02, {"Soil": 0.6}, 256),
    "monstera": (monstera, None, 0.02, {"Clay": 0.7, "Soil": 0.5}, 384),
    "yucca-plant": (yucca, None, 0.02, {"Soil": 0.5}, 384),
    "sansevieria": (sansevieria, None, 0.02, {"Clay": 0.7, "Soil": 0.4}, 384),
    "succulent-pot": (succulents, None, 0.02, {"Glaze": 0.6, "Soil": 0.6}, 384),
    "cactus": (cactus, None, 0.02, {"Glaze": 0.6, "Soil": 0.6}, 256),
    "cup-tea": (cup_tea, (0.1130, 0.1130, 0.0505), 0.02, {}, 384),
    "microphone": (microphone, (3.5422, 3.5422, 11.1418), 0.02, {"Mesh": 2.6}, 512),
    # No box: the room turns the shade on a hinge measured in this frame.
    "desk-lamp": (desk_lamp, None, 0.02, {}, 256),
}

# Not baked: the room colours these by material name (ModelProp's `tinted`), so
# they ship flat materials and no textures. build, box
PLAIN = {
    "soda-can": (soda_can, (6.1142, 6.1142, 10.0583)),
    "lamp-floor": (lamp_floor, (0.1756, 0.1756, 0.86)),
    "open-book": (open_book, (0.873, 0.7402, 0.1263)),
    # No box: its cup stands on the origin and the flip cap leans out to one side.
    "shaker": (shaker, None),
}

# Exported as separate meshes, cut where x crosses each value. The insects'
# collision index keeps one box per mesh, and a single box around the barbell
# would close off the bar between the plates.
CUTS = {"barbell": (-0.79, 0.79)}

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


def cut(obj, planes):
    """Split into one object per slab of x. Every part of the model lies wholly
    in one slab, so no face is divided."""
    slabs = {}
    for polygon in obj.data.polygons:
        slabs.setdefault(sum(polygon.center.x > p for p in planes), []).append(polygon.index)
    parts = []
    for slab, keep in sorted(slabs.items()):
        part = link(f"{obj.name}-{slab}", obj.data.copy())
        part.data.name = part.name
        bm = bmesh.new()
        bm.from_mesh(part.data)
        kept = set(keep)
        bmesh.ops.delete(
            bm, geom=[f for f in bm.faces if f.index not in kept], context="FACES"
        )
        bm.to_mesh(part.data)
        bm.free()
        parts.append(part)
    bpy.data.objects.remove(obj)
    return parts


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


def ship_baked(name, samples, out):
    build, size, margin, detail, pixels = PROPS[name]
    build()
    obj = join_all(name)
    if size:
        fit(obj, size)
    unwrap(obj, margin, detail)
    maps = bake(obj, name, pixels, samples, out)
    material = baked_material(name, *maps)
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.material_index = 0
    obj.data.calc_loop_triangles()
    print(f"[props] {name}: {len(obj.data.loop_triangles)} triangles")
    return obj


def ship_plain(name):
    build, size = PLAIN[name]
    build()
    obj = join_all(name)
    if size:
        fit(obj, size)
    # Round where it is round, crisp where two faces really meet.
    obj.data.set_sharp_from_angle(angle=math.radians(38))
    obj.data.calc_loop_triangles()
    print(f"[props] {name}: {len(obj.data.loop_triangles)} triangles")
    return obj


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", choices=sorted({**PROPS, **PLAIN}), required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--no-preview", action="store_true")
    args = parser.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    reset()
    if args.only in PLAIN:
        obj = ship_plain(args.only)
    else:
        obj = ship_baked(args.only, args.samples, args.out)
    parts = cut(obj, CUTS[args.only]) if args.only in CUTS else [obj]
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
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
        if len(parts) > 1:
            obj = join_all(args.only)
        preview(obj, os.path.join(args.out, args.only))


main()
