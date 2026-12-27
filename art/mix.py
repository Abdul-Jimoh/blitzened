"""
Adds the photographs up into a finished picture. Usage:
blender -b --python-exit-code 1 -P art/mix.py -- <folder of photographs> <picture.png> moon=1 day=0 way-in=1 ... (a lamp left out is off)
"""
import pathlib
import sys

import bpy
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from photographs import photograph  # noqa: E402

folder, out, *levels = sys.argv[sys.argv.index('--') + 1:]
rgb = 0
for level in levels:
    key, amount = level.split('=')
    rgb = rgb + photograph(pathlib.Path(folder).resolve(), key) * float(amount)
h, w = rgb.shape[:2]
# Bright parts roll off instead of clipping, on each colour's own curve, so lamps stay warm. The page does the same sum.
rgb = rgb * (1 + rgb / 9) / (1 + rgb)
srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-8), 1 / 2.4) - 0.055)
result = bpy.data.images.new('mix', w, h)
result.colorspace_settings.name = 'Non-Color'
result.pixels.foreach_set(np.dstack([np.clip(srgb, 0, 1), np.ones((h, w))]).astype(np.float32)[::-1].ravel())
result.filepath_raw, result.file_format = str(pathlib.Path(out).resolve()), 'PNG'
result.save()
