"""
Photographs the winter night that stands behind every page: snowy hills, firs, a village with its lights on, and a painted sky.

Usage: blender -b --python-exit-code 1 -P art/night.py -- [--percent 50] [--samples 64] [--out art/cache/night]
"""
import argparse
import math
import pathlib
import random
import sys

import bpy
import numpy as np
from mathutils import Vector, noise

CACHE = pathlib.Path(__file__).resolve().parent / 'cache'
args = argparse.ArgumentParser()
args.add_argument('--percent', type=int, default=50)
args.add_argument('--samples', type=int, default=64)
args.add_argument('--out', default=str(CACHE / 'night'))
args = args.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
OUT = pathlib.Path(args.out).resolve()
OUT.mkdir(parents=True, exist_ok=True)
random.seed(12)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
link = scene.collection.objects.link


def linear(hex_colour):
    c = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


HAZE = linear('#1b3566')


def material(name, colour, glow=None, far=230):
    """Everything sinks into the haze with distance."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, join = m.node_tree.nodes, m.node_tree.links.new
    bsdf, out = n['Principled BSDF'], n['Material Output']
    bsdf.inputs['Base Color'].default_value = linear(colour)
    bsdf.inputs['Roughness'].default_value = .85
    if glow:
        bsdf.inputs['Emission Color'].default_value, bsdf.inputs['Emission Strength'].default_value = linear(colour), glow
    path, minus, power, haze, mix = n.new('ShaderNodeLightPath'), n.new('ShaderNodeMath'), n.new('ShaderNodeMath'), n.new('ShaderNodeEmission'), n.new('ShaderNodeMixShader')
    minus.operation, minus.inputs[1].default_value = 'MULTIPLY', -1 / far
    power.operation, power.inputs[0].default_value = 'POWER', math.e
    haze.inputs['Color'].default_value = HAZE
    join(path.outputs['Ray Length'], minus.inputs[0])
    join(minus.outputs[0], power.inputs[1])
    join(power.outputs[0], mix.inputs[0])
    join(haze.outputs[0], mix.inputs[1])
    join(bsdf.outputs[0], mix.inputs[2])
    join(mix.outputs[0], out.inputs['Surface'])
    return m


SNOW, FIR, LOG, WINDOW = material('snow', '#e8f0ff'), material('fir', '#0f2a22'), material('log', '#2b2024'), material('window', '#ffb45a', 9, 900)


def height(x, y):
    """Rolling ground that climbs away from you, with a hollow for the village."""
    roll = noise.noise(Vector((x / 46, y / 46, 1.7))) * 7 + noise.noise(Vector((x / 17, y / 17, 5.2))) * 1.6 + noise.noise(Vector((x / 4, y / 4, 9))) * .12
    climb = max(0, y - 40) * .1 + max(0, y - 95) * .24
    hollow = math.exp(-((x + 18) ** 2 / 500 + (y - 62) ** 2 / 420))
    return (roll * min(1, .25 + y / 60) + climb) * (1 - .8 * hollow) - 2.2


def ground():
    xs, ys = 420, 300
    points, faces = [], []
    for j in range(ys):
        y = -8 + 250 * (j / (ys - 1)) ** 1.5
        for i in range(xs):
            x = (i / (xs - 1) - .5) * (60 + y * 2.3)
            points.append((x, y, height(x, y)))
    for j in range(ys - 1):
        for i in range(xs - 1):
            a = j * xs + i
            faces.append((a, a + 1, a + xs + 1, a + xs))
    data = bpy.data.meshes.new('ground')
    data.from_pydata(points, [], faces)
    data.shade_smooth()
    data.materials.append(SNOW)
    link(bpy.data.objects.new('ground', data))


def tree(seed):
    """A fir of drooping skirts, each with snow lying on it. One unit tall."""
    dice = random.Random(seed)
    points, faces, skins = [], [], []
    tiers, sides = 9, 22
    for t in range(tiers):
        low, wide = .1 + .8 * t / tiers, .23 * (1 - t / tiers) ** .85 + .025
        for skin, lift, share in ((0, 0, 1), (1, .012, .8)):
            top = len(points)
            points.append((0, 0, low + .26 * (1 - .45 * t / tiers) + lift))
            for s in range(sides):
                a = 2 * math.pi * s / sides
                ragged = (1 if s % 2 else .74) * dice.uniform(.84, 1.12) * share
                points.append((wide * ragged * math.cos(a), wide * ragged * math.sin(a), low + lift + (.03 if s % 2 == 0 else -.012) + .05 * (1 - share)))
            for s in range(sides):
                faces.append((top, top + 1 + s, top + 1 + (s + 1) % sides))
                skins.append(skin)
    data = bpy.data.meshes.new('fir')
    data.from_pydata(points, [], faces)
    data.materials.append(FIR)
    data.materials.append(SNOW)
    data.polygons.foreach_set('material_index', skins)
    return data


def forest():
    kinds = [tree(i) for i in range(6)]
    for _ in range(5200):
        y = 14 + 215 * random.random() ** .8
        x = (random.random() - .5) * (40 + y * 2.1)
        # Woods and clearings. The middle and the village stay open.
        if noise.noise(Vector((x / 24, y / 24, 3))) < (-.02 if y > 95 else .1) or math.hypot((x + 18) / 24, (y - 62) / 19) < 1:
            continue
        if y < 34 and abs(x) < 8 + y * .35:
            continue
        ob = bpy.data.objects.new('fir', random.choice(kinds))
        size = random.uniform(3.4, 7.6)
        ob.location, ob.scale, ob.rotation_euler = (x, y, height(x, y) - .15), (size * random.uniform(.85, 1.1), size * random.uniform(.85, 1.1), size), (0, 0, random.random() * 6.3)
        link(ob)


def cottage(x, y, turn, size):
    wide, deep, tall, roof = 2.6 * size, 2 * size, 1.5 * size, 1.5 * size
    holder = bpy.data.objects.new('cottage', None)
    holder.location, holder.rotation_euler = (x, y, height(x, y) - .1), (0, 0, turn)
    link(holder)

    def part(name, points, faces, skin):
        data = bpy.data.meshes.new(name)
        data.from_pydata(points, [], faces)
        data.materials.append(skin)
        ob = bpy.data.objects.new(name, data)
        ob.parent = holder
        link(ob)
    a, b = wide / 2, deep / 2
    part('walls', [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0), (-a, -b, tall), (a, -b, tall), (a, b, tall), (-a, b, tall), (-a, 0, tall + roof), (a, 0, tall + roof)],
         [(0, 1, 5, 4), (1, 2, 6, 9, 5), (2, 3, 7, 6), (3, 0, 4, 8, 7)], LOG)
    c, d, h = a * 1.12, b * 1.25, .22 * size
    drop = tall - roof * .25
    part('roof', [(-c, -d, drop), (c, -d, drop), (c, 0, tall + roof), (-c, 0, tall + roof), (c, d, drop), (-c, d, drop), (-c, -d, drop + h), (c, -d, drop + h), (c, 0, tall + roof + h), (-c, 0, tall + roof + h), (c, d, drop + h), (-c, d, drop + h)],
         [(6, 7, 8, 9), (9, 8, 10, 11), (0, 1, 7, 6), (4, 5, 11, 10), (1, 2, 8, 7), (2, 4, 10, 8), (3, 0, 6, 9), (5, 3, 9, 11)], SNOW)
    for at in (-.28, .28):
        w, z = .17 * wide, tall * .32
        part('window', [(at * wide - w / 2, -b - .02, z), (at * wide + w / 2, -b - .02, z), (at * wide + w / 2, -b - .02, z + tall * .42), (at * wide - w / 2, -b - .02, z + tall * .42)], [(0, 1, 2, 3)], WINDOW)
    glow = bpy.data.lights.new('glow', 'POINT')
    glow.energy, glow.color, glow.shadow_soft_size = 45 * size, linear('#ff9a3c')[:3], .4
    lamp = bpy.data.objects.new('glow', glow)
    lamp.parent, lamp.location = holder, (0, -b - 1.2 * size, tall * .5)
    link(lamp)


ground()
forest()
for i in range(11):
    a = i * 2.4
    cottage(-18 + 3.6 * math.sqrt(i + .6) * math.cos(a) * 1.7, 62 + 3.4 * math.sqrt(i + .6) * math.sin(a), random.uniform(-.5, .5), random.uniform(.85, 1.25))

moon = bpy.data.lights.new('moon', 'SUN')
moon.energy, moon.color, moon.angle = .8, (.42, .6, 1), .03
light = bpy.data.objects.new('moon', moon)
light.rotation_euler = (math.radians(62), 0, math.radians(-52))
link(light)
world = scene.world = bpy.data.worlds.new('night')
world.use_nodes = True
back = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
back.inputs['Color'].default_value, back.inputs['Strength'].default_value = (.12, .24, .8, 1), .16

lens = bpy.data.cameras.new('eye')
lens.angle, lens.clip_end = math.radians(58), 900
eye = bpy.data.objects.new('eye', lens)
eye.location = (0, -14, 8)
eye.rotation_euler = (math.radians(102), 0, 0)
link(eye)
scene.camera = eye

r = scene.render
r.engine = 'CYCLES'
r.resolution_x, r.resolution_y, r.resolution_percentage = 2560, 1600, args.percent
r.film_transparent = True
c = scene.cycles
c.samples, c.use_adaptive_sampling, c.adaptive_threshold, c.use_denoising, c.max_bounces = args.samples, True, .03, True, 4
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
c.device = 'GPU'
r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'OPEN_EXR', 'RGBA', '16'
r.filepath = str(OUT / 'land.exr')
bpy.ops.render.render(write_still=True)

# --- the sky, painted behind it ---------------------------------------------------------------------------------------
land = bpy.data.images.load(r.filepath)
w, h = land.size
pixels = np.empty(w * h * 4, np.float32)
land.pixels.foreach_get(pixels)
land = pixels.reshape(h, w, 4)[::-1]
v, u = np.mgrid[0:h, 0:w].astype(np.float32)
u, v = u / w, v / h
t = np.clip(v / .72, 0, 1)[..., None]
top, middle, low = (np.array(linear(x)[:3], np.float32) for x in ('#060b1f', '#0e1d45', '#1e3b70'))
sky = np.where(t < .55, top + (middle - top) * (t / .55), middle + (low - middle) * ((t - .55) / .45) ** 1.4)
dice = np.random.default_rng(5)
# Northern lights: a few curtains, bright at the hem and fading upwards.
for hem, sway, ripple, colour, strong in ((.47, .05, 3.1, '#2fae8a', .11), (.38, .045, 4.4, '#5b62d8', .1), (.53, .03, 2.3, '#28a0a8', .06)):
    line = hem + sway * np.sin(u * ripple * 2.1 + hem * 40) + sway * .45 * np.sin(u * ripple * 5.3 + 1)
    above = line - v
    folds = .55 + .45 * np.sin(u * 95 + 7 * np.sin(u * 9 + hem * 20)) * np.sin(u * 31 + 2)
    veil = np.where(above > 0, np.exp(-above / .15), np.exp(above / .012)) * folds * (.5 + .5 * np.sin(u * 5 + hem * 30))
    sky += veil[..., None] * strong * np.array(linear(colour)[:3], np.float32)
for _ in range(1700):
    x, y = int(dice.random() * w), int(dice.random() ** 1.3 * h * .72)
    bright = dice.random() ** 5 * .8 + .05
    size = 1 if bright < .35 else 2
    sky[y:y + size, x:x + size] += bright * np.array([.8, .9, 1.0])
a = np.clip(land[..., 3:], 0, 1)
out = np.clip(land[..., :3] + sky * (1 - a), 0, 1)
out = np.where(out <= .0031308, out * 12.92, 1.055 * out ** (1 / 2.4) - .055)
image = bpy.data.images.new('night', w, h, alpha=False)
image.pixels.foreach_set(np.dstack([out, np.ones((h, w))]).astype(np.float32)[::-1].ravel())
image.filepath_raw, image.file_format = str(OUT / 'night.png'), 'PNG'
image.save()
print('PHOTOGRAPHED the night', w, h)
