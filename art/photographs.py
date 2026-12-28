"""Reads the photographs back as whole pictures, joining strips and filling in the dark round a lamp's own part."""
import json

import bpy
import numpy as np


def photograph(folder, light, matte=False):
    """Linear light, top row first. With `matte`, how much of each pixel the house covers, three times over."""
    whole = None
    parts = sorted(folder.glob(f'{light}.*.json'), key=lambda f: int(f.name.split('.')[-2]))
    for i, note in enumerate(parts):
        about = json.loads(note.read_text())
        (w, h), (x0, y0, x1, y1) = about['whole'], about['part']
        image = bpy.data.images.load(str(note.with_suffix('.exr')))
        iw, ih = image.size
        if (iw, ih) != (x1 - x0, y1 - y0):
            raise ValueError(f'{note.name} is {iw} by {ih}, not {x1 - x0} by {y1 - y0}')
        pixels = np.empty(iw * ih * 4, dtype=np.float32)
        image.pixels.foreach_get(pixels)
        bpy.data.images.remove(image)
        rgba = pixels.reshape(ih, iw, 4)[::-1]
        rgb = np.repeat(rgba[:, :, 3:], 3, axis=2) if matte else np.maximum(rgba[:, :, :3], 0)
        if whole is None:
            whole = np.zeros((h, w, 3), dtype=np.float32)
            whole[y0:y1, x0:x1] = rgb
            end = y1
            continue
        # Fade from one strip to the next where they overlap.
        shared = end - y0
        fade = np.linspace(0, 1, shared, dtype=np.float32)[:, None, None]
        whole[y0:end, x0:x1] = whole[y0:end, x0:x1] * (1 - fade) + rgb[:shared] * fade
        whole[end:y1, x0:x1] = rgb[shared:]
        end = y1
    if whole is None:
        raise FileNotFoundError(f'no photograph of {light} in {folder}')
    return whole
