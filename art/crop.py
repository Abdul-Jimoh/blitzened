"""
Turns the photographs into 16-bit pictures the page can use: light squeezed into 0 to 1 with x / (1 + x), then a curve, so that
nothing clips and the dark parts keep their detail. Each is cropped to where its light reaches.
Usage: blender -b --python-exit-code 1 -P art/crop.py -- <folder of photographs> <folder for the pictures>
"""
import json
import pathlib
import sys

import bpy
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from photographs import photograph  # noqa: E402

source, target = (pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:])
target.mkdir(parents=True, exist_ok=True)
CURVE = 2.2
DARK = 0.0015      # light weaker than this can't be seen once it is added to the rest
ROUND = 8          # crops sit on whole pixels at every size the page uses
boxes = {}
for key in sorted({f.name.split('.')[0] for f in source.glob('*.*.json')}):
    light = photograph(source, key)
    h, w = light.shape[:2]
    seen = light.max(axis=2) > DARK
    # A few stray bright dots would stretch the crop to the whole picture, so a row or column needs a run of light to count.
    rows, cols = np.where(seen.sum(axis=1) > w * .004)[0], np.where(seen.sum(axis=0) > h * .004)[0]
    x0, x1 = int(cols[0]) // ROUND * ROUND, min(w, -(-int(cols[-1] + 1) // ROUND) * ROUND)
    y0, y1 = int(rows[0]) // ROUND * ROUND, min(h, -(-int(rows[-1] + 1) // ROUND) * ROUND)
    part = light[y0:y1, x0:x1]
    packed = np.power(part / (1 + part), 1 / CURVE)
    out = bpy.data.images.new(key, x1 - x0, y1 - y0, float_buffer=True)
    out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(np.dstack([packed, np.ones(part.shape[:2])]).astype(np.float32)[::-1].ravel())
    settings = bpy.context.scene.render.image_settings
    settings.file_format, settings.color_mode, settings.color_depth = 'PNG', 'RGB', '16'
    bpy.context.scene.view_settings.view_transform = 'Raw'
    out.save_render(str(target / f'{key}.png'))
    boxes[key] = {'x': x0 / w, 'y': y0 / h, 'w': (x1 - x0) / w, 'h': (y1 - y0) / h}
places = json.loads((source / 'places.json').read_text())
places['picture'] |= {'pixels': [w, h], 'curve': CURVE}
places['lights'] = boxes
(target / 'places.json').write_text(json.dumps(places, indent=1) + '\n')
if w < 1000:
    # Found on a small set: where to photograph each lamp at full size.
    lamps = {k: b for k, b in boxes.items() if k in places['lamps']}
    (pathlib.Path(__file__).resolve().parent / 'regions.json').write_text(json.dumps(lamps, indent=1) + '\n')
print('CROPPED', {k: [round(v, 2) for v in b.values()] for k, b in boxes.items()})
