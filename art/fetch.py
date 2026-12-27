"""Downloads the models and materials listed in assets.json into art/cache/. Usage: python3 art/fetch.py"""
import concurrent.futures
import json
import pathlib
import urllib.request

HERE = pathlib.Path(__file__).parent
WANTED = json.loads((HERE / 'assets.json').read_text())
SIZE = WANTED['size']
MAPS = {'Diffuse': 'jpg', 'nor_gl': 'jpg', 'Rough': 'jpg'}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'house-model-build'}), timeout=60) as r:
        return r.read()


def save(url, path):
    if not path.resolve().is_relative_to((HERE / 'cache').resolve()):
        raise ValueError(f'{path} is outside the cache')
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(get(url))


def model(name):
    f = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['gltf'][SIZE]['gltf']
    folder = HERE / 'cache' / 'models' / name
    for path, part in f['include'].items():
        save(part['url'], folder / path)
    save(f['url'], folder / f'{name}.gltf')


def texture(name):
    f = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    for kind, ext in MAPS.items():
        if kind in f:
            save(f[kind][SIZE][ext]['url'], HERE / 'cache' / 'textures' / name / f'{kind}.{ext}')


with concurrent.futures.ThreadPoolExecutor(8) as pool:
    jobs = {pool.submit(model, n): n for n in WANTED['models']} | {pool.submit(texture, n): n for n in WANTED['textures']}
    for job in concurrent.futures.as_completed(jobs):
        if job.exception():
            print('failed', jobs[job], job.exception())
