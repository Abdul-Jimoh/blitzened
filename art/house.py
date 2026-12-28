"""
Builds the house and photographs it once for each light, with every other light off. The page adds the pictures up, so it can
show any mix of lamps. Lengths are in tenths of a metre at model size: the house is 60 cm wide and 74 cm to the ridge.

A lamp lights only part of the picture, so only that part is photographed once regions.json says where it is (art/crop.py finds it).
The rest is done in strips. That keeps the memory small.

Usage: blender -b --python-exit-code 1 -P art/house.py -- [--percent 25] [--samples 64] [--lights all|moon,day,way-in] [--out art/cache/render]
"""
import argparse
import json
import math
import pathlib
import random
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE / 'cache'
args = argparse.ArgumentParser()
args.add_argument('--percent', type=int, default=25)
args.add_argument('--samples', type=int, default=64)
args.add_argument('--lights', default='all')
args.add_argument('--out', default=str(CACHE / 'render'))
args.add_argument('--strips', type=int, default=1, help='how many strips to take a full picture in')
args.add_argument('--sketch', action='store_true', help='one plain picture with no real light, to check where things stand')
args.add_argument('--save', action='store_true', help='also write the .blend file, to look around in')
args = args.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
OUT = pathlib.Path(args.out).resolve()
OUT.mkdir(parents=True, exist_ok=True)

# A real room 2.4 m high is 2.18 here.
FURNITURE = 0.91

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
world = bpy.data.worlds.new('dark')
world.use_nodes = True
for node in world.node_tree.nodes:
    if node.type == 'BACKGROUND':
        node.inputs['Color'].default_value, node.inputs['Strength'].default_value = (0, 0, 0, 1), 0
scene.world = world


# --- materials ---------------------------------------------------------------------------------------------------
def linear(hex_colour):
    c = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (.6, .55, .48, 1)
    return m, m.node_tree, m.node_tree.nodes['Principled BSDF']


def textured(name, texture, size, tint='#ffffff', strength=1.0, rough=None, bump=1.0, turn=0, flat=0.0):
    """A photographed surface, projected from three sides so that nothing needs unwrapping. `size` is how wide one copy is."""
    m, tree, bsdf = material(name)
    m.diffuse_color = linear(tint)
    n, link = tree.nodes, tree.links.new
    where = n.new('ShaderNodeNewGeometry')
    fit = n.new('ShaderNodeMapping')
    fit.inputs['Scale'].default_value = (1 / size,) * 3
    fit.inputs['Rotation'].default_value = (0, 0, math.radians(turn))
    link(where.outputs['Position'], fit.inputs['Vector'])

    def picture(kind, colour):
        t = n.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(str(CACHE / 'textures' / texture / f'{kind}.jpg'), check_existing=True)
        t.image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
        t.projection, t.projection_blend = 'BOX', 0.2
        link(fit.outputs['Vector'], t.inputs['Vector'])
        return t.outputs['Color']

    mix = n.new('ShaderNodeMix')
    mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs['Factor'].default_value = strength
    # `flat` washes the photo's own colour out, for paint over plaster.
    wash = n.new('ShaderNodeMix')
    wash.data_type = 'RGBA'
    wash.inputs['Factor'].default_value = flat
    wash.inputs['B'].default_value = (0.8, 0.8, 0.8, 1)
    link(picture('Diffuse', True), wash.inputs['A'])
    link(wash.outputs['Result'], mix.inputs['A'])
    mix.inputs['B'].default_value = linear(tint)
    link(mix.outputs['Result'], bsdf.inputs['Base Color'])
    if rough is None:
        link(picture('Rough', False), bsdf.inputs['Roughness'])
    else:
        bsdf.inputs['Roughness'].default_value = rough
    lift = n.new('ShaderNodeBump')
    lift.inputs['Strength'].default_value = 0.35 * bump
    lift.inputs['Distance'].default_value = 0.02
    link(picture('Diffuse', False), lift.inputs['Height'])
    link(lift.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def plain(name, colour, rough=0.6, metal=0.0, smudge=0.0):
    m, tree, bsdf = material(name)
    bsdf.inputs['Base Color'].default_value = m.diffuse_color = linear(colour)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    if smudge:
        noise, spread = tree.nodes.new('ShaderNodeTexNoise'), tree.nodes.new('ShaderNodeMapRange')
        noise.inputs['Scale'].default_value = 9
        noise.inputs['Detail'].default_value = 6
        spread.inputs['To Min'].default_value = max(0.05, rough - smudge)
        spread.inputs['To Max'].default_value = rough + smudge
        tree.links.new(noise.outputs['Fac'], spread.inputs['Value'])
        tree.links.new(spread.outputs['Result'], bsdf.inputs['Roughness'])
    return m


def linen_shade():
    """Cloth thin enough for the bulb to show through."""
    m, tree, _ = material('linen shade')
    n, link = tree.nodes, tree.links.new
    cloth, through, both = n.new('ShaderNodeBsdfDiffuse'), n.new('ShaderNodeBsdfTranslucent'), n.new('ShaderNodeMixShader')
    weave, where, fit = n.new('ShaderNodeTexImage'), n.new('ShaderNodeNewGeometry'), n.new('ShaderNodeMapping')
    weave.image = bpy.data.images.load(str(CACHE / 'textures' / 'rough_linen' / 'Diffuse.jpg'), check_existing=True)
    weave.projection = 'BOX'
    fit.inputs['Scale'].default_value = (2.2,) * 3
    link(where.outputs['Position'], fit.inputs['Vector'])
    link(fit.outputs['Vector'], weave.inputs['Vector'])
    for shader in (cloth, through):
        link(weave.outputs['Color'], shader.inputs['Color'])
        link(shader.outputs['BSDF'], both.inputs[1 if shader is cloth else 2])
    both.inputs[0].default_value = 0.45
    link(both.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def bulb_material(name):
    m, tree, bsdf = material(name)
    bsdf.inputs['Base Color'].default_value = (0.8, 0.78, 0.72, 1)
    bsdf.inputs['Roughness'].default_value = 0.35
    glow = tree.nodes.new('ShaderNodeBlackbody')
    glow.inputs[0].default_value = 2700
    tree.links.new(glow.outputs[0], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 0
    return m


PLASTER = textured('lime plaster', 'white_plaster_rough_01', 2.4, '#efe6d2', bump=1.6, flat=0.35, rough=0.93)
PLASTER_SAGE = textured('sage plaster', 'white_plaster_rough_01', 2.4, '#b9c0a6', bump=1.6, flat=0.35, rough=0.93)
PLASTER_CLAY = textured('clay plaster', 'white_plaster_rough_01', 2.4, '#d9b592', bump=1.6, flat=0.35, rough=0.93)
PLASTER_BLUE = textured('blue plaster', 'white_plaster_rough_01', 2.4, '#a9b7b8', bump=1.6, flat=0.35, rough=0.93)
OUTSIDE = textured('outside render', 'white_rough_plaster', 3.0, '#d8d0bd', bump=2.0, flat=0.3, rough=0.95)
FLOOR = textured('oak boards', 'oak_wood_planks', 1.5, '#d9c0a0', bump=1.0, rough=0.55)
SHELF = textured('oak shelf', 'oak_veneer_01', 3.6, '#c9a985', bump=0.6, rough=0.5, turn=90)
ROOF = textured('roof boards', 'roof_planks', 2.2, '#b89f83', bump=1.4, rough=0.8)
TILES = textured('white tiles', 'square_tiled_wall', 1.3, '#e8e6dc', bump=1.0, rough=0.25)
BACK = textured('wall behind', 'plastered_wall_04', 7.0, '#3b4a42', bump=1.2, flat=0.55, rough=0.96)
LINEN = textured('linen', 'rough_linen', 0.8, '#efe7d8', bump=1.0, rough=0.95)
BLANKET = textured('blanket', 'wool_boucle', 0.7, '#7d8a72', bump=1.6, rough=1.0)
RUG = textured('rug', 'wool_boucle', 0.9, '#a5634a', bump=1.8, rough=1.0)
PAINT = plain('skirting paint', '#e6dfcd', 0.5, smudge=0.15)
DOOR = plain('door paint', '#4b5f55', 0.45, smudge=0.15)
OAK = textured('oak', 'oak_veneer_01', 1.4, '#cfae88', bump=0.5, rough=0.55)
BRASS = plain('brass', '#a8884f', 0.42, 1.0, smudge=0.16)
IRON = plain('iron', '#2b2d2b', 0.55, 0.8, smudge=0.1)
CREAM = plain('cream enamel', '#e9e2cf', 0.28, smudge=0.08)
CHINA = plain('china', '#f1eee6', 0.12)
GREEN = plain('green enamel', '#2f4a3f', 0.25, smudge=0.08)
DARK = plain('dark plastic', '#1d201f', 0.4)
COPPER = plain('copper pipe', '#a5643f', 0.35, 1.0, smudge=0.12)
SHADE = linen_shade()
SNOW = textured('snow', 'snow_02', 1.8, '#f3f7ff', bump=1.2, flat=.55, rough=.7)
SNOW.node_tree.nodes['Principled BSDF'].inputs['Subsurface Weight'].default_value = .25
ICE = plain('ice', '#cfe2f2', .08)
ICE.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value = .7
BERRY = textured('berry wool', 'wool_boucle', .4, '#c22f2b', bump=1.4, rough=1)
PINE = textured('pine wool', 'wool_boucle', .3, '#2f6b45', bump=2.4, rough=1)


# --- shapes --------------------------------------------------------------------------------------------------------
def finish(ob, mat, bevel=0.012, smooth=False):
    ob.data.materials.append(mat)
    if bevel:
        b = ob.modifiers.new('edge', 'BEVEL')
        b.width, b.segments, b.limit_method = bevel, 2, 'ANGLE'
    if smooth:
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def mesh(name, points, faces, mat, bevel=0.012):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    return finish(ob, mat, bevel)


def box(name, x, y, z, mat, bevel=0.012):
    (x0, x1), (y0, y1), (z0, z1) = x, y, z
    points = [(a, b, c) for c in (z0, z1) for a, b in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    return mesh(name, points, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat, bevel)


def rod(name, a, b, radius, mat, top=None, sides=28):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius if top is None else top, depth=(b - a).length, location=(a + b) / 2)
    ob = bpy.context.object
    ob.name = name
    ob.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    return finish(ob, mat, 0, smooth=True)


def ball(name, at, radius, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=18, radius=radius, location=at)
    bpy.context.object.name = name
    return finish(bpy.context.object, mat, 0, smooth=True)


def ring(name, at, radius, thick, mat, turn=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=thick, location=at, rotation=turn, major_segments=32, minor_segments=10)
    bpy.context.object.name = name
    return finish(bpy.context.object, mat, 0, smooth=True)


def open_cone(name, at, low, high, tall, mat):
    """A lampshade: open at the top and the bottom."""
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=low, radius2=high, depth=tall, location=at, end_fill_type='NOTHING')
    ob = bpy.context.object
    ob.name = name
    return finish(ob, mat, 0, smooth=True)


def soft(name, x, y, z, mat, puff=0.06):
    """A cushion or a mattress: a box with round, slightly uneven sides."""
    ob = box(name, x, y, z, mat, 0)
    edge = ob.modifiers.new('round', 'BEVEL')
    edge.width, edge.segments = puff, 4
    ob.modifiers.new('fine', 'SUBSURF').render_levels = 2
    wave = bpy.data.textures.new(f'{name} folds', 'CLOUDS')
    wave.noise_scale = 0.35
    bend = ob.modifiers.new('folds', 'DISPLACE')
    bend.texture, bend.strength = wave, puff * 0.6
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def furniture(name, at, turn=0, scale=1.0, lie=None):
    """Brings in a model at its real size, standing on `at` and centred there."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(CACHE / 'models' / name / f'{name}.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    holder = bpy.data.objects.new(name, None)
    scene.collection.objects.link(holder)
    for o in new:
        if o.parent is None:
            o.parent = holder
    holder.scale = (FURNITURE * scale,) * 3
    holder.rotation_euler = Euler((math.radians(lie or 0), 0, math.radians(turn)))
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    low = Vector(min(c[i] for c in corners) for i in range(3))
    high = Vector(max(c[i] for c in corners) for i in range(3))
    holder.location = Vector(at) - Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))
    print(f'{name}: {high.x - low.x:.2f} x {high.y - low.y:.2f} x {high.z - low.z:.2f}')
    return holder


# --- lamps -----------------------------------------------------------------------------------------------------------
LAMPS = {}


def lamp(key, at, watts, radius=0.05, glow=26, show=True):
    """The bulb and its light. Only the lamp being photographed is lit."""
    data = bpy.data.lights.new(key, 'POINT')
    data.energy, data.shadow_soft_size = watts * 2.2, radius
    data.use_nodes = True
    n = data.node_tree.nodes
    heat = n.new('ShaderNodeBlackbody')
    heat.inputs[0].default_value = 2700
    data.node_tree.links.new(heat.outputs[0], n['Emission'].inputs['Color'])
    light = bpy.data.objects.new(f'light {key}', data)
    light.location = at
    light.visible_camera = False
    scene.collection.objects.link(light)
    skin = bulb_material(f'bulb {key}')
    if show:
        glass = ball(f'bulb {key}', at, radius * 0.9, skin)
        glass.visible_shadow = False
    LAMPS[key] = (light, skin, glow)


def table_lamp(key, x, y, z, watts, size=1.0):
    rod(f'{key} foot', (x, y, z), (x, y, z + 0.03 * size), 0.1 * size, BRASS)
    rod(f'{key} stem', (x, y, z + 0.03 * size), (x, y, z + 0.3 * size), 0.016 * size, BRASS)
    open_cone(f'{key} shade', (x, y, z + 0.37 * size), 0.2 * size, 0.12 * size, 0.24 * size, SHADE)
    lamp(key, (x, y, z + 0.36 * size), watts, 0.045 * size)


# --- the house ---------------------------------------------------------------------------------------------------------
W, T = 3.0, 0.12        # half the width, and how thick the outer walls are
DEEP = 3.0
LEDGE = 4.65            # half the width of the ledge the house stands on
BASE, G1 = 0.14, 2.32    # ground floor, and its ceiling
F0, F1 = 2.46, 4.56      # first floor
L0, EAVE, RIDGE = 4.70, 5.25, 7.40

box('plinth', (-W - .05, W + .05), (-.03, DEEP + .03), (0, .06), OAK)
for name, z0, z1, x0, x1 in (('ground', .06, BASE, -W + T, W - T), ('first', G1, F0, -W + T, W - T), ('loft', F1, L0, -W + T, W - T)):
    box(f'{name} joists', (x0, x1), (0, DEEP), (z0, z1 - .035), PLASTER)
    box(f'{name} boards', (x0, x1), (-.012, DEEP - T), (z1 - .035, z1), FLOOR, .006)

# The side walls rise to a point, because the ridge runs from one to the other.
for side in (-1, 1):
    inner, outer = side * (W - T), side * W
    a, b = sorted((inner, outer))
    shape = [(0, 0), (DEEP, 0), (DEEP, EAVE), (DEEP / 2, RIDGE), (0, EAVE)]
    points = [(x, y, z + .06 if z == 0 else z) for x in (a, b) for y, z in shape]
    mesh(f'side wall {side}', points, [(4, 3, 2, 1, 0), (5, 6, 7, 8, 9)] + [(i, (i + 1) % 5, 5 + (i + 1) % 5, 5 + i) for i in range(5)], OUTSIDE)


def back_wall(name, x, z, mat, hole=None):
    """The back wall of one room, with a gap for a window or a door."""
    y = (DEEP - T, DEEP)
    if not hole:
        return box(name, x, y, z, mat, 0)
    (hx0, hx1), (hz0, hz1) = hole
    box(f'{name} left', (x[0], hx0), y, z, mat, 0)
    box(f'{name} right', (hx1, x[1]), y, z, mat, 0)
    box(f'{name} over', (hx0, hx1), y, (hz1, z[1]), mat, 0)
    if hz0 > z[0] + .01:
        box(f'{name} under', (hx0, hx1), y, (z[0], hz0), mat, 0)


def window(x, z, cloth=LINEN):
    (x0, x1), (z0, z1) = x, z
    y = DEEP - T
    for a, b, c, d in ((x0 - .05, x1 + .05, z1, z1 + .06), (x0 - .05, x0, z0, z1), (x1, x1 + .05, z0, z1), (x0 - .08, x1 + .08, z0 - .05, z0)):
        box('window frame', (a, b), (y - .035, y + .05), (c, d), PAINT, .006)
    box('window bar', ((x0 + x1) / 2 - .015, (x0 + x1) / 2 + .015), (y + .02, y + .05), (z0, z1), PAINT, .004)
    box('window bar', (x0, x1), (y + .02, y + .05), ((z0 + z1) / 2 - .012, (z0 + z1) / 2 + .012), PAINT, .004)
    rod('curtain rail', (x0 - .22, y - .09, z1 + .12), (x1 + .22, y - .09, z1 + .12), .014, BRASS)
    for a, b in ((x0 - .2, x0 + .06), (x1 - .06, x1 + .2)):
        folds = 40
        points = [(a + (b - a) * i / folds, y - .09 + .03 * math.sin(i * 1.15), c) for c in (z0 - .22, z1 + .12) for i in range(folds + 1)]
        ob = mesh('curtain', points, [(i, i + 1, folds + 2 + i, folds + 1 + i) for i in range(folds)], cloth, 0)
        ob.modifiers.new('thick', 'SOLIDIFY').thickness = .012
        for p in ob.data.polygons:
            p.use_smooth = True


def room(name, x, z, mat, floor_skirting=True, hole=None):
    """Plaster on the back and side walls, a ceiling, and a scuffed skirting board."""
    back_wall(f'{name} back', x, z, mat, hole)
    box(f'{name} left skin', (x[0], x[0] + .008), (.0, DEEP - T), z, mat, 0)
    box(f'{name} right skin', (x[1] - .008, x[1]), (.0, DEEP - T), z, mat, 0)
    if floor_skirting:
        z0 = z[0]
        gaps = [(x[0], x[1])] if not hole or hole[1][0] > z0 + .02 else [(x[0], hole[0][0] - .06), (hole[0][1] + .06, x[1])]
        for a, b in gaps:
            box(f'{name} skirting', (a, b), (DEEP - T - .025, DEEP - T), (z0, z0 + .13), PAINT, .006)
        box(f'{name} skirting', (x[0] + .008, x[0] + .03), (0, DEEP - T), (z0, z0 + .13), PAINT, .006)
        box(f'{name} skirting', (x[1] - .03, x[1] - .008), (0, DEEP - T), (z0, z0 + .13), PAINT, .006)


# The view comes from the right, so what matters in a room stands to the left of its back wall.
HALL, LIVING, KITCHEN = (-W + T, -.98), (-.88, 1.02), (1.12, W - T)
BED, BATH = (-W + T, .92), (1.02, W - T)
for name, x, z in (('hall wall', (HALL[1], LIVING[0]), (BASE, G1)), ('kitchen wall', (LIVING[1], KITCHEN[0]), (BASE, G1)), ('bath wall', (BED[1], BATH[0]), (F0, F1))):
    box(name, x, (0, DEEP - T), z, PLASTER)

DOORWAY = ((-2.62, -1.96), (BASE, 1.98))
room('hall', HALL, (BASE, G1), PLASTER_CLAY, hole=DOORWAY)
room('living', LIVING, (BASE, G1), PLASTER, hole=((-.1, .62), (1.02, 1.86)))
room('kitchen', KITCHEN, (BASE, G1), PLASTER_SAGE)
room('bedroom', BED, (F0, F1), PLASTER_BLUE, hole=((-1.35, -.45), (3.3, 4.2)))
room('bathroom', BATH, (F0, F1), PLASTER)
box('bathroom tiles', (BATH[0] + .008, BATH[1] - .008), (DEEP - T - .018, DEEP - T), (F0, F0 + 1.15), TILES, 0)
box('bathroom tiles', (BATH[0] + .008, BATH[0] + .02), (0, DEEP - T), (F0, F0 + 1.15), TILES, 0)
window((-.1, .62), (1.02, 1.86))
window((-1.35, -.45), (3.3, 4.2), LINEN)

# Loft: a low back wall, then the back half of the roof leaning in over the room.
box('loft knee wall', (-W + T, W - T), (DEEP - T, DEEP), (L0, EAVE), PLASTER, 0)
slope = [(-W - .1, DEEP + .18, EAVE - .24), (W + .1, DEEP + .18, EAVE - .24), (W + .1, DEEP / 2 - .02, RIDGE), (-W - .1, DEEP / 2 - .02, RIDGE)]
lean = Vector((0, RIDGE - EAVE, DEEP / 2)).normalized() * .07
mesh('roof', slope + [tuple(Vector(p) + lean) for p in slope], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], ROOF)
for i in range(7):
    x = -W + .3 + i * (2 * W - .6) / 6
    a, b = Vector((x, DEEP - .1, EAVE - .06)), Vector((x, DEEP / 2, RIDGE - .06))
    beam = box('rafter', (-.045, .045), (-.05, .05), (0, (b - a).length), OAK, .008)
    beam.location, beam.rotation_euler = a, (b - a).to_track_quat('Z', 'Y').to_euler()
box('ridge beam', (-W + .02, W - .02), (DEEP / 2 - .07, DEEP / 2 + .05), (RIDGE - .22, RIDGE - .02), OAK)
box('chimney breast', (.1, .82), (1.55, DEEP - T), (L0, RIDGE - .15), OUTSIDE)
box('chimney', (.16, .76), (1.45, 1.95), (RIDGE - .3, RIDGE + .55), OUTSIDE)
box('chimney cap', (.1, .82), (1.39, 2.01), (RIDGE + .5, RIDGE + .6), OUTSIDE)
rod('chimney pot', (.46, 1.7, RIDGE + .6), (.46, 1.7, RIDGE + .84), .12, plain('clay pot', '#8d5a41', .85), top=.095)

# --- hall: a way in -----------------------------------------------------------------------------------------------------
(dx0, dx1), (dz0, dz1) = DOORWAY
y = DEEP - T
box('door', (dx0, dx1), (y + .02, y + .07), (dz0, dz1), DOOR, .006)
for z0, z1 in ((dz0 + .16, dz0 + .78), (dz0 + .92, dz1 - .14)):
    for a, b in ((dx0 + .08, (dx0 + dx1) / 2 - .035), ((dx0 + dx1) / 2 + .035, dx1 - .08)):
        box('door panel', (a, b), (y + .008, y + .025), (z0, z1), DOOR, .012)
for a, b, c, d in ((dx0 - .07, dx0, dz0, dz1 + .07), (dx1, dx1 + .07, dz0, dz1 + .07), (dx0, dx1, dz1, dz1 + .07)):
    box('door frame', (a, b), (y - .03, y + .03), (c, d), PAINT, .008)
ball('door knob', (dx1 - .07, y - .03, dz0 + .9), .034, BRASS)
box('key safe', (-1.78, -1.62), (y - .07, y), (1.12, 1.34), IRON, .015)
for i in range(4):
    rod('key safe wheel', (-1.765 + .035 * i, y - .085, 1.25), (-1.74 + .035 * i, y - .085, 1.25), .022, BRASS)
box('door mat', (-2.6, -1.98), (2.1, 2.62), (BASE, BASE + .02), textured('mat', 'wool_boucle', .4, '#6a5238', bump=2, rough=1), 0)
wall = -W + T + .008
box('hook rail', (wall, wall + .03), (.95, 1.75), (1.68, 1.76), OAK, .008)
for yy in (1.05, 1.35, 1.65):
    rod('hook', (wall + .03, yy, 1.7), (wall + .1, yy, 1.73), .011, BRASS)
# One coat, hanging from its hook.
folds = 44
coat = [(wall + .1 + .28 * r * math.cos(a) * (1 + .15 * math.sin(6 * a)), 1.35 + r * math.sin(a) * (1 + .06 * math.sin(6 * a)), z)
        for r, z in ((.02, 1.73), (.1, 1.69), (.2, 1.6), (.23, 1.3), (.25, .95), (.29, .66))
        for a in (2 * math.pi * i / folds for i in range(folds))]
cloth = mesh('coat', coat, [(r * folds + i, r * folds + (i + 1) % folds, (r + 1) * folds + (i + 1) % folds, (r + 1) * folds + i) for r in range(5) for i in range(folds)], textured('coat wool', 'wool_boucle', .5, '#4c5a63', bump=1.2, rough=1), 0)
cloth.modifiers.new('fine', 'SUBSURF').render_levels = 2
for p in cloth.data.polygons:
    p.use_smooth = True
furniture('rubber_boots', (-1.62, 2.62, BASE), turn=12, scale=.8)
# The hall lantern hangs from the ceiling: a brass cage round a bare bulb.
lx, ly, lz = -1.62, 1.35, 1.86
rod('lantern chain', (lx, ly, lz + .2), (lx, ly, G1), .008, BRASS)
for a in (45, 135, 225, 315):
    c, s = .12 * math.cos(math.radians(a)), .12 * math.sin(math.radians(a))
    rod('lantern post', (lx + c, ly + s, lz - .15), (lx + c * .75, ly + s * .75, lz + .14), .009, BRASS)
box('lantern base', (lx - .1, lx + .1), (ly - .1, ly + .1), (lz - .17, lz - .15), BRASS, .004)
rod('lantern roof', (lx, ly, lz + .13), (lx, ly, lz + .22), .13, BRASS, top=.03, sides=4)
lamp('way-in', (lx, ly, lz - .02), 9, .05)

# --- living room: heat -------------------------------------------------------------------------------------------------------
soft('rug', (-.6, .85), (.55, 2.0), (BASE, BASE + .03), RUG, .012)
furniture('modern_arm_chair_01', (-.04, 1.85, BASE + .03), turn=-16)
furniture('side_table_01', (-.28, 2.2, BASE), turn=0, scale=.8)
rod('floor lamp foot', (-.62, 2.45, BASE), (-.62, 2.45, BASE + .035), .15, BRASS)
rod('floor lamp stem', (-.62, 2.45, BASE), (-.62, 2.45, 1.48), .016, BRASS)
open_cone('floor lamp shade', (-.62, 2.45, 1.55), .25, .15, .3, SHADE)
lamp('heating', (-.62, 2.45, 1.54), 9, .05)
# The thermostat: a round dial on the wall by the lamp.
rod('thermostat', (-.33, y, 1.38), (-.33, y - .035, 1.38), .085, BRASS)
rod('thermostat face', (-.33, y - .035, 1.38), (-.33, y - .042, 1.38), .068, CREAM)
rod('thermostat hand', (-.33, y - .045, 1.38), (-.295, y - .045, 1.42), .005, IRON)
# A cast-iron radiator under the window.
for i in range(9):
    x = -.1 + i * .08
    box('radiator', (x, x + .06), (y - .17, y - .05), (BASE + .1, .86), CREAM, .025)
rod('radiator pipe', (-.16, y - .11, BASE + .16), (.66, y - .11, BASE + .16), .02, CREAM)
rod('radiator pipe', (.66, y - .11, BASE), (.66, y - .11, BASE + .16), .018, COPPER)

# --- kitchen: power -------------------------------------------------------------------------------------------------------------
box('counter', (1.13, 2.87), (2.2, y), (BASE + .1, BASE + .84), GREEN, .01)
box('counter foot', (1.13, 2.87), (2.42, y), (BASE, BASE + .1), DARK, 0)
box('worktop', (1.125, 2.875), (2.15, y), (BASE + .84, BASE + .9), OAK, .008)
for i in range(3):
    a = 1.16 + i * .575
    box('cupboard door', (a, a + .54), (2.18, 2.2), (BASE + .15, BASE + .8), GREEN, .012)
    ball('cupboard knob', (a + (.47 if i % 2 == 0 else .07), 2.165, BASE + .66), .02, BRASS)
box('kitchen tiles', (1.13, 2.87), (y - .012, y), (BASE + .9, BASE + 1.18), TILES, 0)
furniture('vintage_electric_kettle', (1.5, 2.42, BASE + .9), turn=35)
furniture('brass_pot_01', (2.2, 2.5, BASE + .9), turn=0)
# The fuse box and the meter, side by side on the wall.
box('fuse box', (1.84, 2.2), (y - .1, y), (1.42, 1.84), CREAM, .012)
box('fuse box window', (1.875, 2.165), (y - .108, y - .1), (1.55, 1.72), DARK, .004)
for i in range(6):
    box('fuse switch', (1.886 + i * .046, 1.916 + i * .046), (y - .125, y - .108), (1.6, 1.66 if i != 3 else 1.63), CREAM, .004)
rod('meter', (2.42, y, 1.63), (2.42, y - .11, 1.63), .16, IRON)
rod('meter glass', (2.42, y - .11, 1.63), (2.42, y - .13, 1.63), .135, CREAM)
rod('meter disc', (2.34, y - .135, 1.6), (2.5, y - .135, 1.6), .008, BRASS)
for a, b in (((2.02, 1.84), (2.02, G1)), ((2.42, 1.79), (2.42, G1))):
    rod('conduit', (a[0], y - .04, a[1]), (b[0], y - .04, b[1]), .018, IRON)
box('kitchen table', (1.5, 2.3), (.7, 1.25), (BASE + .64, BASE + .69), OAK, .012)
for x in (1.56, 2.24):
    for yy in (.76, 1.19):
        box('table leg', (x - .03, x + .03), (yy - .03, yy + .03), (BASE, BASE + .64), OAK, .008)
furniture('tea_set_01', (1.8, .95, BASE + .69), turn=20)
furniture('wooden_stool_01', (2.6, .8, BASE), turn=20, scale=.9)
px, py = 2.2, 1.25
rod('pendant wire', (px, py, 2.12), (px, py, G1), .007, IRON)
rod('pendant rose', (px, py, G1 - .03), (px, py, G1), .06, BRASS)
open_cone('pendant shade', (px, py, 2.05), .22, .05, .15, GREEN)
lamp('power', (px, py, 1.99), 9, .05)

# --- bedroom: codes sent to the owner's phone --------------------------------------------------------------------------------------
box('bed base', (-2.55, -.85), (1.15, 2.2), (F0 + .16, F0 + .3), OAK)
for x in (-2.5, -.9):
    for yy in (1.2, 2.15):
        rod('bed leg', (x, yy, F0), (x, yy, F0 + .16), .035, OAK)
box('headboard', (-2.68, -2.58), (1.1, 2.25), (F0, F0 + .95), OAK, .02)
soft('mattress', (-2.56, -.84), (1.14, 2.21), (F0 + .28, F0 + .46), LINEN, .05)
soft('blanket', (-2.0, -.8), (1.09, 2.26), (F0 + .4, F0 + .53), BLANKET, .05)
soft('sheet fold', (-2.1, -1.88), (1.09, 2.26), (F0 + .45, F0 + .56), LINEN, .04)
soft('pillow', (-2.54, -2.14), (1.25, 1.66), (F0 + .47, F0 + .63), LINEN, .07)
soft('pillow', (-2.54, -2.14), (1.7, 2.11), (F0 + .47, F0 + .63), LINEN, .07)
furniture('painted_wooden_nightstand', (-.42, 2.45, F0), turn=0)
soft('bedside mat', (-.6, .55), (.55, 1.3), (F0, F0 + .03), textured('pale rug', 'wool_boucle', .8, '#cfc2a6', bump=1.8, rough=1), .012)
furniture('painted_wooden_cabinet', (.5, 2.55, F0), turn=0, scale=.8)

# --- bathroom: the water shut-off ----------------------------------------------------------------------------------------------------
box('basin stand', (1.5, 2.3), (2.42, y), (F0 + .72, F0 + .78), OAK, .008)
rod('basin', (1.9, 2.62, F0 + .78), (1.9, 2.62, F0 + .93), .2, CHINA, top=.27)
rod('basin water', (1.9, 2.62, F0 + .926), (1.9, 2.62, F0 + .932), .235, plain('basin inside', '#d9dcd6', .1))
rod('tap', (1.9, y - .03, F0 + .93), (1.9, y - .03, F0 + 1.08), .018, BRASS)
rod('tap spout', (1.9, y - .03, F0 + 1.07), (1.9, 2.7, F0 + 1.05), .015, BRASS)
for x in (1.54, 2.26):
    rod('stand leg', (x, 2.47, F0), (x, 2.47, F0 + .72), .022, IRON)
# The stopcock, in plain sight under the basin.
rod('water pipe', (1.9, 2.72, F0), (1.9, 2.72, F0 + .74), .026, COPPER)
rod('stopcock body', (1.9, 2.72, F0 + .3), (1.9, 2.58, F0 + .3), .036, BRASS)
ring('stopcock wheel', (1.9, 2.56, F0 + .3), .085, .016, BRASS, (math.radians(90), 0, 0))
for a in (0, 90):
    c, s = .085 * math.cos(math.radians(a)), .085 * math.sin(math.radians(a))
    rod('stopcock spoke', (1.9 - c, 2.56, F0 + .3 - s), (1.9 + c, 2.56, F0 + .3 + s), .01, BRASS)
furniture('ornate_mirror_01', (1.9, y - .03, F0 + 1.2), turn=0, scale=.75)
box('mirror light arm', (1.62, 2.18), (y - .06, y), (F0 + 1.95, F0 + 1.99), BRASS, .006)
for x in (1.7, 2.1):
    ball('mirror globe', (x, y - .1, F0 + 1.93), .06, plain('opal glass', '#efe9dc', .3))
furniture('wooden_bucket_01', (2.55, 2.4, F0), turn=0, scale=.8)
rod('towel rail', (1.06, 1.1, F0 + 1.3), (1.06, 1.9, F0 + 1.3), .015, BRASS)
soft('towel', (1.045, 1.09), (1.25, 1.75), (F0 + .75, F0 + 1.32), LINEN, .02)

# --- loft: regular bills on the left, internet on the right ---------------------------------------------------------------------------
box('desk top', (-2.2, -.95), (1.95, 2.6), (L0 + .62, L0 + .67), OAK, .01)
for x in (-2.15, -1.0):
    for yy in (2.0, 2.55):
        box('desk leg', (x - .03, x + .03), (yy - .03, yy + .03), (L0, L0 + .62), OAK, .008)
box('desk drawer', (-1.5, -1.06), (1.96, 2.5), (L0 + .46, L0 + .62), OAK, .01)
ball('drawer knob', (-1.28, 1.945, L0 + .54), .018, BRASS)
furniture('dining_chair_02', (-1.62, 1.45, L0), turn=160, scale=.95)
furniture('book_encyclopedia_set_01', (-1.2, 2.4, L0 + .67), turn=0, scale=.8)
for i, (dx, turn) in enumerate(((0, 3), (.03, -8), (-.02, 11))):
    sheet = box('letter', (-.1, .1), (-.14, .14), (0, .004), LINEN, 0)
    sheet.location, sheet.rotation_euler = (-1.66 + dx, 2.15, L0 + .672 + i * .005), (0, 0, math.radians(turn))
furniture('vintage_suitcase', (-2.5, 1.1, L0), turn=60, scale=.8)
furniture('cardboard_box_01', (-.35, 2.35, L0), turn=14, scale=.9)
furniture('wicker_basket_01', (1.1, 1.0, L0), turn=0, scale=1.5)
box('router shelf', (1.35, 2.5), (2.3, y), (L0 + .62, L0 + .67), OAK, .008)
for x in (1.45, 2.4):
    box('shelf bracket', (x, x + .04), (2.45, y), (L0 + .45, L0 + .62), IRON, .004)
box('router', (1.55, 1.95), (2.45, 2.7), (L0 + .67, L0 + .75), CREAM, .02)
for x in (1.6, 1.9):
    rod('router aerial', (x, 2.68, L0 + .74), (x + (x - 1.75) * .25, 2.7, L0 + 1.08), .011, DARK)
box('chest', (1.4, 2.45), (2.3, 2.85), (L0, L0 + .4), OAK, .012)

# --- the shelf the house stands on, and the wall behind it --------------------------------------------------------------------------------
box('shelf', (-LEDGE, LEDGE), (-.6, DEEP + .5), (-.32, 0), SHELF, .015)
# --- winter ----------------------------------------------------------------------------------------------------------------------------
dice = random.Random(12)


def rough_ground(x, y):
    return .5 + .25 * math.sin(x * 2.1 + .7) * math.cos(y * 1.7) + .16 * math.sin(x * 5.3 + y * 3.1) + .09 * math.sin(x * 11 - y * 7)


def snow_depth(x, y):
    """Swept in front of the house, where the cords run, and heaped at its sides."""
    aside = max(0, min(1, (abs(x) - 3.02) / .5))
    back = max(0, min(1, (y + .1) / 1.6))
    heap = aside * (.07 + .26 * back * rough_ground(x, y) + .05 * rough_ground(y * 2, x))
    rim = 1 - max(0, min(1, (abs(x) - (LEDGE - .22)) / .22)) ** 2 * .8
    return .012 + heap * rim + .008 * rough_ground(x * 3, y * 3)


across, deep = 150, 60
ground = []
for j in range(deep + 1):
    for i in range(across + 1):
        x, y = -LEDGE - .02 + (2 * LEDGE + .04) * i / across, -.61 + (DEEP + 1.1) * j / deep
        ground.append((x, y, snow_depth(x, y)))
# The edge hangs over the front of the ledge a little, unevenly.
lip = [(-LEDGE - .02 + (2 * LEDGE + .04) * i / across, -.625, -.035 - .05 * rough_ground(i * .31, 1.3) - .05 * max(0, (abs(-LEDGE + 2 * LEDGE * i / across) - 3.2))) for i in range(across + 1)]
wide = across + 1
faces = [(j * wide + i, j * wide + i + 1, (j + 1) * wide + i + 1, (j + 1) * wide + i) for j in range(deep) for i in range(across)]
faces += [(len(ground) + i, len(ground) + i + 1, i + 1, i) for i in range(across)]
drift = mesh('snow', ground + lip, faces, SNOW, 0)
for p in drift.data.polygons:
    p.use_smooth = True


def snow_on(name, path, width, thick, tilt=None):
    """A soft ridge of snow along a line. `tilt` says which way is up for it."""
    path = [Vector(p) for p in path]
    lengths = [0]
    for a, b in zip(path, path[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    n, m = max(12, int(lengths[-1] / .06)), 10
    points = []
    for i in range(n + 1):
        d = lengths[-1] * i / n
        k = next(k for k in range(len(path) - 1) if d <= lengths[k + 1] + 1e-6)
        along = (path[k + 1] - path[k]).normalized()
        at = path[k] + along * (d - lengths[k])
        up = (Vector((0, 0, 1)) - along * along.z).normalized()
        side = along.cross(up)
        end = min(1, d / (width * .5), (lengths[-1] - d) / (width * .5))
        fat = (1 - (1 - max(.02, end)) ** 2) ** .5
        lump = .75 + .5 * rough_ground(d * 1.4 + len(name), 2.2)
        for j in range(m + 1):
            a = math.pi * j / m
            points.append(tuple(at + side * math.cos(a) * width / 2 * (.85 + .15 * fat) + up * (math.sin(a) ** .7 * thick * lump * fat - .012)))
    ob = mesh(name, points, [(i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j) for i in range(n) for j in range(m)], SNOW, 0)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


for side in (-1, 1):
    x = side * (W - T / 2)
    snow_on(f'gable snow {side}', [(x, -.05, EAVE + .01), (x, DEEP / 2, RIDGE + .01), (x, DEEP + .1, EAVE + .01)], .24, .15)
snow_on('ridge snow', [(-W - .13, DEEP / 2 + .02, RIDGE + .03), (W + .13, DEEP / 2 + .02, RIDGE + .03)], .42, .2)
snow_on('chimney snow', [(.07, 1.7, RIDGE + .59), (.85, 1.7, RIDGE + .59)], .64, .17)


def icicle(x, y, z, long, thick):
    rod('icicle', (x, y, z + .02), (x, y, z - long), thick, ICE, top=.002, sides=9)


x = -LEDGE + .1
while x < LEDGE - .1:
    # Never where a cord comes over the edge.
    if min(abs(x - (-3.15 + i * .7)) for i in range(10)) > .1 and not 3.25 < x < 4.15:
        icicle(x, -.61, -.06, dice.uniform(.06, .34) * (1.2 if abs(x) > 3.3 else .8), dice.uniform(.014, .026))
    x += dice.uniform(.05, .17)
for side in (-1, 1):
    for i in range(3):
        icicle(side * (W - T / 2 + .05), -.05 + i * .09, EAVE, dice.uniform(.1, .26), .016)

# Coloured lights in two sets, photographed apart, so that the page can let one rest while the other shines.
COLOURS = {'gold': '#ffb340', 'red': '#ff3b2a', 'green': '#38e06a', 'blue': '#4c8dff', 'pink': '#ff5fa8'}
FAIRY = {'fairy-a': [], 'fairy-b': []}
SKINS = {}
for group in FAIRY:
    for name, colour in COLOURS.items():
        skin = plain(f'{group} {name}', colour, .2)
        inputs = skin.node_tree.nodes['Principled BSDF'].inputs
        inputs['Emission Color'].default_value, inputs['Emission Strength'].default_value = linear(colour), 0
        SKINS[group, name] = skin
        FAIRY[group].append((skin, 20 if name in ('gold', 'pink', 'green') else 30))
WIRE = plain('wire', '#14241c', .6)
counted = 0


def bulb(at, radius=.042):
    global counted
    group, name = ('fairy-a', 'fairy-b')[counted % 2], list(COLOURS)[(counted * 3) % 5]
    counted += 1
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=radius, location=at)
    bpy.context.object.scale.z = 1.35
    finish(bpy.context.object, SKINS[group, name], 0, smooth=True)


def string(a, b, sag, count, radius=.042):
    a, b = Vector(a), Vector(b)
    points = [a.lerp(b, i / 40) - Vector((0, 0, sag * 4 * (i / 40) * (1 - i / 40))) for i in range(41)]
    for p, q in zip(points, points[1:]):
        rod('wire', p, q, .008, WIRE, sides=6)
    for i in range(count):
        t = (i + .5) / count
        at = a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t) + radius * 1.3))
        bulb(at, radius)


front = -.09
for side in (-1, 1):
    x = side * (W - .02)
    string((x, front, EAVE + .02), (x, DEEP / 2 - .06, RIDGE - .02), .03, 9)
for i in range(4):
    a = -W + .05 + i * (2 * W - .1) / 4
    string((a, front, F1 + .08), (a + (2 * W - .1) / 4, front, F1 + .08), .17, 7)
string((-W, DEEP / 2 - .22, RIDGE + .02), (W, DEEP / 2 - .22, RIDGE + .02), .05, 20)


def snowy(ob):
    """Snow settles on whatever faces up."""
    for m in ob.data.materials:
        tree = m.node_tree
        bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
        link = bsdf.inputs['Base Color'].links
        if not link or m.get('snowy'):
            continue
        m['snowy'] = True
        geometry, split, lie, mix = (tree.nodes.new(k) for k in ('ShaderNodeNewGeometry', 'ShaderNodeSeparateXYZ', 'ShaderNodeMapRange', 'ShaderNodeMix'))
        mix.data_type = 'RGBA'
        lie.inputs['From Min'].default_value, lie.inputs['From Max'].default_value = .25, .75
        tree.links.new(geometry.outputs['Normal'], split.inputs[0])
        tree.links.new(split.outputs['Z'], lie.inputs['Value'])
        tree.links.new(lie.outputs['Result'], mix.inputs['Factor'])
        tree.links.new(link[0].from_socket, mix.inputs['A'])
        mix.inputs['B'].default_value = (.85, .9, 1, 1)
        tree.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])


bpy.ops.import_scene.gltf(filepath=str(CACHE / 'models' / 'fir_sapling' / 'fir_sapling.gltf'))
FIRS = {o.name[-1]: o for o in bpy.context.selected_objects if o.type == 'MESH' and o.name.startswith('fir_sapling_')}
STANDS = {'a': (-.01, .015, 1.29, .43), 'b': (.99, .02, .95, .32), 'c': (1.995, .005, .74, .32)}
for ob in FIRS.values():
    ob.hide_render = ob.hide_viewport = True


def fir(kind, at, scale, turn=0, snow=True):
    source = FIRS[kind]
    ob = source.copy()
    ob.data = source.data.copy() if not snow else source.data
    ob.hide_render = ob.hide_viewport = False
    if snow:
        snowy(ob)
    else:
        for i, m in enumerate(ob.data.materials):
            ob.data.materials[i] = m.copy()
    scene.collection.objects.link(ob)
    holder = bpy.data.objects.new('fir', None)
    scene.collection.objects.link(holder)
    ob.parent = holder
    ob.matrix_parent_inverse.identity()
    cx, cy, _, _ = STANDS[kind]
    ob.location = ob.location - Vector((cx, cy, 0))
    holder.location, holder.scale, holder.rotation_euler = at, (scale,) * 3, (0, 0, math.radians(turn))
    return holder


def dressed(kind, at, scale, count, turns, star, radius=.04):
    _, _, tall, half = STANDS[kind]
    x, y, z = at
    tall, half = tall * scale, half * scale
    for i in range(count):
        t = (i + .5) / count
        up = .16 + .74 * t
        a = t * turns * 2 * math.pi
        reach = half * (1 - up) * .98 + .02
        bulb((x + reach * math.cos(a), y + reach * math.sin(a), z + up * tall), radius)
    top = Vector((x, y - .02, z + tall + star * .5))
    points = [top + Vector(((star if i % 2 == 0 else star * .42) * math.sin(i * math.pi / 5), 0, (star if i % 2 == 0 else star * .42) * math.cos(i * math.pi / 5))) for i in range(10)]
    points = [tuple(p) for p in points] + [tuple(top + Vector((0, d, 0))) for d in (-.05, .05)]
    mesh('star', points, [(i, (i + 1) % 10, 10) for i in range(10)] + [((i + 1) % 10, i, 11) for i in range(10)], STAR, 0)


STAR = plain('star', '#ffcf5a', .25, .4)
STAR.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = linear('#ffc046')
FAIRY['fairy-a'].append((STAR, 5))
FAIRY['fairy-b'].append((STAR, 5))
# The smallest tree is indoors, so it has no snow on it. It is copied first, before snow settles on the others.
fir('b', (.7, 1.75, BASE), 1.42, 40, snow=False)
dressed('b', (.7, 1.75, BASE), 1.42, 22, 4, .085, .026)
fir('a', (-3.95, 1.75, .1), 2.45, 20)
dressed('a', (-3.95, 1.75, .1), 2.45, 46, 6, .17, .046)
fir('c', (3.86, 2.35, .12), 2.9, 100)
dressed('c', (3.86, 2.35, .12), 2.9, 26, 5, .1, .04)
fir('b', (4.35, 1.2, .08), 1.25, 10)
fir('c', (-3.45, 3.0, .1), 2.0, 200)

# Presents under the small tree.
for x, y, w, d, h, paper, ribbon in ((.84, 1.12, .24, .2, .2, BERRY, CREAM), (.56, 1.16, .17, .17, .25, GREEN, BERRY), (.68, .92, .2, .16, .1, CREAM, BERRY)):
    box('present', (x - w / 2, x + w / 2), (y - d / 2, y + d / 2), (BASE, BASE + h), paper, .008)
    box('ribbon', (x - .018, x + .018), (y - d / 2 - .004, y + d / 2 + .004), (BASE, BASE + h + .005), ribbon, 0)
    box('ribbon', (x - w / 2 - .004, x + w / 2 + .004), (y - .018, y + .018), (BASE, BASE + h + .005), ribbon, 0)
    for turn in (35, -35):
        ring('bow', (x + (.035 if turn > 0 else -.035), y, BASE + h + .03), .032, .011, ribbon, (math.radians(90), math.radians(turn), 0))
# A wreath on the front door, seen from the inside.
wx, wy, wz = (dx0 + dx1) / 2, DEEP - T - .035, 1.5
ring('wreath', (wx, wy, wz), .19, .055, PINE, (math.radians(90), 0, 0))
for i in range(9):
    a = i * 2 * math.pi / 9
    ball('berry', (wx + .19 * math.cos(a), wy - .055, wz + .19 * math.sin(a)), .02, BERRY)
for turn in (40, -40):
    ring('wreath bow', (wx + (.05 if turn > 0 else -.05), wy - .06, wz - .2), .045, .014, BERRY, (math.radians(90), math.radians(turn), 0))
# Three stockings on the chimney.
box('mantel', (.06, .86), (1.42, 1.56), (L0 + 1.12, L0 + 1.17), OAK, .008)
for i, cloth in enumerate((BERRY, PINE, BERRY)):
    x, z = .2 + i * .25, L0 + 1.1
    outline = [(-.06, 0), (.06, 0), (.06, -.2), (.13, -.27), (.12, -.33), (0, -.34), (-.055, -.28)]
    points = [(x + a, y, z + b) for y in (1.46, 1.52) for a, b in outline]
    n = len(outline)
    mesh('stocking', points, [tuple(range(n)), tuple(reversed(range(n, 2 * n)))] + [((k + 1) % n, k, n + k, n + (k + 1) % n) for k in range(n)], cloth, .02)
    soft('cuff', (x - .072, x + .072), (1.45, 1.53), (z - .06, z + .01), LINEN, .02)
# A snowman by the wall.
sx, sy, sz = 3.72, .28, .1
for z, radius in ((.24, .29), (.62, .21), (.92, .15)):
    ball('snowman', (sx, sy, sz + z), radius, SNOW)
ring('scarf', (sx, sy, sz + .78), .15, .038, BERRY)
soft('scarf end', (sx + .02, sx + .1), (sy - .24, sy - .19), (sz + .5, sz + .78), BERRY, .02)
rod('nose', (sx - .02, sy - .14, sz + .92), (sx - .07, sy - .32, sz + .91), .026, plain('carrot', '#e2762a', .7), top=.004)
for x in (-.06, .045):
    ball('coal', (sx + x, sy - .135, sz + .98), .017, DARK)
for z in (.5, .62, .72):
    ball('coal', (sx - .02, sy - .2, sz + z), .017, DARK)
for side, up in ((-1, .22), (1, .12)):
    rod('arm', (sx + side * .17, sy, sz + .66), (sx + side * .46, sy - .06, sz + .66 + up), .013, OAK, top=.007)
rod('hat brim', (sx, sy, sz + 1.03), (sx, sy, sz + 1.05), .17, DARK)
rod('hat', (sx, sy, sz + 1.05), (sx, sy, sz + 1.25), .11, DARK, top=.12)
rod('hat band', (sx, sy, sz + 1.06), (sx, sy, sz + 1.1), .114, BERRY)
# A letterbox, for the papers.
bx, by = -3.72, -.05
rod('post', (bx, by, 0), (bx, by, .72), .035, OAK)
box('letterbox', (bx - .13, bx + .13), (by - .2, by + .2), (.72, .9), BERRY, .03)
rod('letterbox top', (bx, by - .2, .9), (bx, by + .2, .9), .13, BERRY)
box('letterbox door', (bx - .1, bx + .1), (by - .21, by - .2), (.75, .9), IRON, .01)
snow_on('letterbox snow', [(bx, by - .22, 1.015), (bx, by + .22, 1.015)], .24, .09)

table_lamp('regular-bills', -2.02, 2.38, L0 + .67, 9)
table_lamp('internet', 2.2, 2.55, L0 + .67, 6, .85)
table_lamp('owner-phone', -.45, 2.5, F0 + .5, 9)
lamp('water', (1.9, y - .16, F0 + 1.92), 6, .05, show=False)
box('phone', (-.32, -.2), (2.26, 2.48), (F0 + .505, F0 + .52), DARK, .008)

# Extras: each has a place, and gets its light only when a paper proves it.
box('boiler', (1.3, 1.66), (y - .22, y), (1.4, 2.02), CREAM, .02)
rod('boiler dial', (1.48, y - .22, 1.58), (1.48, y - .235, 1.58), .05, IRON)
rod('boiler pipe', (1.4, y - .1, BASE + .9), (1.4, y - .1, 1.4), .02, COPPER)
lamp('boiler', (1.5, y - .42, 1.76), 2.2, .03, show=False)
furniture('wicker_basket_01', (.42, .42, BASE), turn=10, scale=1.9)
soft('pet blanket', (.28, .72), (.33, .67), (BASE + .06, BASE + .15), BLANKET, .05)
lamp('pet', (.5, .28, BASE + .62), 1.8, .03, show=False)
ball('the ball', (-1.75, .75, BASE + .125), .125, textured('ball', 'wool_boucle', .3, '#c25a2a', bump=.5, rough=.7))
for turn in ((0, 0, 0), (math.radians(90), 0, 0), (0, math.radians(90), 0)):
    ring('ball seam', (-1.75, .75, BASE + .125), .1255, .0035, DARK, turn)
lamp('game', (-1.8, .45, BASE + .6), 1.8, .03, show=False)

# --- the cords -----------------------------------------------------------------------------------------------------------------------
# Each lamp's red cord leaves its room through a brass eye, runs down the front of a wall and over the edge of the shelf through
# another. They keep the same order all the way down, so none crosses another. The page draws the cords; only the eyes are here.
WALLS = {'left': -W + T / 2, 'hall': (HALL[1] + LIVING[0]) / 2, 'kitchen': (LIVING[1] + KITCHEN[0]) / 2, 'right': W - T / 2}
ROUTES = [  # lamp, the wall it runs down, its place on that wall, the ceiling it starts under
    ('regular-bills', 'left', -.043, L0 + .68), ('owner-phone', 'left', 0, F1), ('way-in', 'left', .043, G1),
    ('game', 'hall', -.025, G1), ('heating', 'hall', .025, G1),
    ('pet', 'kitchen', -.043, G1), ('water', 'kitchen', 0, F1), ('boiler', 'kitchen', .043, G1),
    ('power', 'right', -.025, G1), ('internet', 'right', .025, L0 + .68),
]
CORDS = {}
for i, (key, wall_name, aside, top) in enumerate(ROUTES):
    x, z = WALLS[wall_name] + aside, top - .2
    over = -3.15 + i * .7
    ring('cord eye', (x, -.035, z), .034, .008, BRASS, (math.radians(90), 0, 0))
    ring('shelf eye', (over, -.64, -.1), .05, .011, BRASS, (math.radians(90), 0, 0))
    rod('shelf eye pin', (over, -.6, -.1), (over, -.635, -.1), .014, BRASS)
    CORDS[key] = [(x, -.05, z), (x, -.05, .1), (x, -.09, .025), (over, -.58, .025), (over, -.66, -.02), (over, -.66, -.1)]
# A plain rail of hooks under the shelf, for jobs with no place in the picture.
box('hook rail', (3.3, 4.12), (-.63, -.6), (-.24, -.12), OAK, .008)
for x in (3.45, 3.71, 3.97):
    rod('rail hook', (x, -.63, -.18), (x, -.69, -.16), .012, BRASS)

# --- moonlight and daylight ----------------------------------------------------------------------------------------------------------------
SKIES = {}


def sky(key, at, aim, size, watts, colour):
    data = bpy.data.lights.new(key, 'AREA')
    data.energy, data.size, data.color = watts, size, linear(colour)[:3]
    ob = bpy.data.objects.new(key, data)
    ob.location = at
    ob.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    ob.visible_camera = False
    scene.collection.objects.link(ob)
    SKIES[key] = ob


sky('moon', (-9, -13, 13), (0, 1, 3), 3.5, 2600, '#a9c4ff')
sky('day', (-8, -15, 10), (0, 1, 3), 9, 2600, '#fff1dc')

# --- the camera -------------------------------------------------------------------------------------------------------------------------------
# One long lens, turned 12 degrees and looking down 3, so that every room shows its depth. The picture is 11 wide and 13 tall.
WIDE, TALL, MIDDLE = 11.0, 13.0, Vector((0, 0, 2.2))
away = (TALL / 2) / math.tan(math.radians(22) / 2)
turn, down = math.radians(12), math.radians(3)
toward = Vector((math.sin(turn) * math.cos(down), -math.cos(turn) * math.cos(down), math.sin(down)))
eye = bpy.data.cameras.new('eye')
eye.sensor_fit, eye.angle, eye.clip_end = 'VERTICAL', math.radians(22), 200
camera = bpy.data.objects.new('eye', eye)
camera.location = MIDDLE + toward * away
camera.rotation_euler = (-toward).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(camera)
scene.camera = camera

r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = 1848, 2184, args.percent
r.engine = 'CYCLES'
scene.cycles.samples = args.samples
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.02
scene.cycles.use_denoising = True
scene.cycles.denoiser = 'OPENIMAGEDENOISE'
scene.cycles.max_bounces, scene.cycles.diffuse_bounces, scene.cycles.glossy_bounces = 8, 5, 3
scene.cycles.caustics_reflective = scene.cycles.caustics_refractive = False
scene.cycles.sample_clamp_indirect = 6
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
scene.cycles.device = 'GPU'
r.use_persistent_data = True
r.image_settings.file_format, r.image_settings.color_depth = 'OPEN_EXR', '16'
scene.view_settings.view_transform = 'Standard'


def on_picture(point):
    """Where a point of the model falls on the picture, from 0 to 1, left to right and top to bottom."""
    at = world_to_camera_view(scene, camera, Vector(point))
    return [round(at.x, 5), round(1 - at.y, 5)]


bpy.context.view_layer.update()
places = {
    'picture': {'wide': WIDE * 10, 'tall': TALL * 10, 'note': 'centimetres at the front of the house'},
    'lamps': {key: on_picture(light.location) for key, (light, _, _) in LAMPS.items()},
    'cords': {key: [on_picture(p) for p in points] for key, points in CORDS.items()},
    'hooks': [on_picture((x, -.69, -.16)) for x in (3.45, 3.71, 3.97)],
    'shelf': {'left': on_picture((-LEDGE, -.6, 0)), 'right': on_picture((LEDGE, -.6, 0)), 'bottom': on_picture((0, -.6, -.32))},
    'camera': {'at': list(camera.location), 'turn': list(camera.rotation_euler), 'angle': 22},
}
(OUT / 'places.json').write_text(json.dumps(places, indent=1) + '\n')
if args.save:
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'house.blend'))

if args.sketch:
    r.engine = 'BLENDER_WORKBENCH'
    shading = scene.display.shading
    shading.light, shading.color_type, shading.show_cavity = 'STUDIO', 'MATERIAL', True
    r.image_settings.file_format, r.image_settings.color_depth = 'PNG', '8'
    r.filepath = str(OUT / 'sketch.png')
    bpy.ops.render.render(write_still=True)
    sys.exit(0)

r.film_transparent = True
r.image_settings.color_mode = 'RGBA'
wanted = [*SKIES, *LAMPS, *FAIRY] if args.lights == 'all' else args.lights.split(',')
regions = json.loads((HERE / 'regions.json').read_text()) if (HERE / 'regions.json').exists() and args.percent > 50 else {}
W_PX, H_PX = (round(v * args.percent / 100) for v in (r.resolution_x, r.resolution_y))
r.use_border = r.use_crop_to_border = True
for key in wanted:
    for name, ob in SKIES.items():
        ob.hide_render = name != key
    # Moonlight comes from the whole sky too, a little.
    background = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    background.inputs['Color'].default_value, background.inputs['Strength'].default_value = (.24, .38, 1, 1), .1 if key == 'moon' else 0
    for name, skins in FAIRY.items():
        for skin, glow in skins:
            skin.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = glow if name == key else 0
    for name, (light, skin, glow) in LAMPS.items():
        light.hide_render = name != key
        skin.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = glow if name == key else 0
    if key in regions:
        b = regions[key]
        parts = [[int(b['x'] * W_PX) - 16, int(b['y'] * H_PX) - 16, int((b['x'] + b['w']) * W_PX) + 16, int((b['y'] + b['h']) * H_PX) + 16]]
        parts = [[max(0, x0), max(0, y0), min(W_PX, x1), min(H_PX, y1)] for x0, y0, x1, y1 in parts]
    else:
        # Strips overlap a little: the edge of a denoised picture is its weakest part.
        step = H_PX / args.strips
        parts = [[0, max(0, round(i * step) - 24), W_PX, min(H_PX, round((i + 1) * step) + 24)] for i in range(args.strips)]
    for i, (x0, y0, x1, y1) in enumerate(parts):
        # Blender rounds these down to whole pixels, so a quarter pixel more keeps them where they belong.
        r.border_min_x, r.border_max_x = (x0 + .25) / W_PX, min(1, (x1 + .25) / W_PX)
        r.border_min_y, r.border_max_y = (H_PX - y1 + .25) / H_PX, min(1, (H_PX - y0 + .25) / H_PX)
        r.filepath = str(OUT / f'{key}.{i}.exr')
        if pathlib.Path(r.filepath).exists() and args.percent > 50:
            continue
        bpy.ops.render.render(write_still=True)
        (OUT / f'{key}.{i}.json').write_text(json.dumps({'light': key, 'whole': [W_PX, H_PX], 'part': [x0, y0, x1, y1]}))
        print('PHOTOGRAPHED', key, i, flush=True)
