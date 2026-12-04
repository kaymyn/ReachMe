# Build the transparent colorway photos (5 models x 8 colors) from the
# "All cars — 8 color collection" frame in the ReachMe Figma file.
#
#   py -3 build_colorways.py <raw-dir> <map.txt> <car-silver.png> <out-dir>
#
# raw-dir   Figma source images, each saved under its image hash
# map.txt   lines of "<model> <Color> <imageHash>" (model: sedan suv coupe truck van)
# out-dir   receives <model>-<color>.webp on a 1584x672 transparent canvas,
#           fitted to the Figma sedan photo's frame (same ground line and width)
#
# Sedans come on white and line up pixel-for-pixel with car-silver.png, so they
# reuse its alpha (white edge fringe removed). The other models come on green;
# every colorway of a model shares one alignment, so the cut-out is keyed once
# from a non-green reference colorway and applied to all colors (keying the
# green car directly would eat its paint).
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

raw_dir, map_path, sedan_path, out_dir = map(Path, sys.argv[1:5])
out_dir.mkdir(parents=True, exist_ok=True)

entries = {}
for line in map_path.read_text().splitlines():
    if line.strip():
        model, color, image_hash = line.split()
        entries.setdefault(model, {})[color] = raw_dir / image_hash

sedan = np.array(Image.open(sedan_path).convert('RGBA')).astype(np.float32)
sedan_alpha = sedan[..., 3] / 255
ys, xs = np.where(sedan_alpha > 0.16)
S_TOP, S_BOT, S_LEFT, S_RIGHT = ys.min(), ys.max(), xs.min(), xs.max()
CANVAS = (sedan.shape[1], sedan.shape[0])


def load_rgb(path):
    return np.array(Image.open(path).convert('RGB')).astype(np.float32)


def green_alpha(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dominance = g - np.maximum(r, b)          # ~230 on the backdrop, ~0 on paint
    alpha = np.clip(1 - (dominance - 28) / (110 - 28), 0, 1)
    a = np.array(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)))
    a = a.astype(np.float32) / 255
    a[a < 0.05] = 0
    return a


def dominance(rgb):
    return rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2])


def see_through(rgb, alpha):
    """Backdrop seen through the windows: holes inside the car's outline.
    Returns (window mask, alpha with the holes filled)."""
    solid = Image.fromarray(((alpha > 0.5) * 255).astype(np.uint8))
    outside = solid.copy()
    ImageDraw.floodfill(outside, (0, 0), 128)
    outside = np.array(outside) == 128
    inside = ~outside
    # stay a few px inside the outline: real edges are handled by despill
    core = np.array(Image.fromarray((inside * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(7))) > 0
    # any green inside the car is backdrop showing through (partly clear) glass;
    # `rgb` is a non-green colorway, so green paint is never matched
    window = core & (dominance(rgb) > 10)
    filled = np.where(core, 1.0, alpha)
    return window, filled


def tint_glass(rgb, window):
    # green backdrop behind the glass -> neutral dark glass
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    neutral = (r + b) / 2 * 0.85 + 12
    out = rgb.copy()
    for ch in range(3):
        out[..., ch] = np.where(window, neutral, rgb[..., ch])
    return out


def despill(rgb, alpha):
    # only edge pixels pick up the green backdrop; solid paint (incl. green cars) is kept
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    edge = alpha < 0.98
    g = np.where(edge, np.minimum(g, np.maximum(r, b) + 4), g)
    return np.stack([r, g, b], -1)


def unmatte_white(rgb, alpha):
    # edge pixels were blended over white: recover the car color
    a = np.maximum(alpha, 1e-3)[..., None]
    return np.clip((rgb - (1 - a) * 255) / a, 0, 255)


def fit(rgba):
    """Crop to the car and place it in the sedan photo's frame."""
    a = rgba[..., 3]
    ys, xs = np.where(a > 200)
    pad = 4
    top, left = max(ys.min() - pad, 0), max(xs.min() - pad, 0)
    bot, right = min(ys.max() + pad, a.shape[0] - 1), min(xs.max() + pad, a.shape[1] - 1)
    car = Image.fromarray(rgba[top:bot + 1, left:right + 1], 'RGBA')
    scale = (S_RIGHT - S_LEFT) / car.width
    max_h = S_BOT - 20
    if car.height * scale > max_h:
        scale = max_h / car.height
    size = (round(car.width * scale), round(car.height * scale))
    car = car.resize(size, Image.LANCZOS)
    canvas = Image.new('RGBA', CANVAS, (0, 0, 0, 0))
    canvas.alpha_composite(car, (round((S_LEFT + S_RIGHT) / 2 - size[0] / 2), S_BOT - size[1] + pad))
    return canvas


def save(img, model, color):
    out = out_dir / f'{model}-{color.lower()}.webp'
    img.save(out, 'WEBP', quality=86, method=6)
    print(f'{out.name:22} {out.stat().st_size // 1024:4} KB')


for model, colors in entries.items():
    if model == 'sedan':
        save(Image.fromarray(sedan.astype(np.uint8), 'RGBA'), model, 'Silver')
        for color, path in colors.items():
            rgb = unmatte_white(load_rgb(path), sedan_alpha)
            rgba = np.dstack([rgb, sedan_alpha * 255]).clip(0, 255).astype(np.uint8)
            save(Image.fromarray(rgba, 'RGBA'), model, color)
        continue

    # shared cut-out for every colorway of this model (Silver is a separate,
    # differently framed source and keys itself)
    reference = next(c for c in ('Gray', 'Red', 'Blue', 'Black') if c in colors)
    ref_rgb = load_rgb(colors[reference])
    shared = see_through(ref_rgb, green_alpha(ref_rgb))
    for color, path in colors.items():
        rgb = load_rgb(path)
        if color == 'Silver':
            window, alpha = see_through(rgb, green_alpha(rgb))
        else:
            window, alpha = shared
        rgb = tint_glass(despill(rgb, alpha), window)
        rgba = np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8)
        save(fit(rgba), model, color)
