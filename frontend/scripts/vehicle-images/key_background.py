# chroma-key the generated cars and fit them to the Figma sedan's frame
import sys
from pathlib import Path
from PIL import Image, ImageFilter, ImageChops
import numpy as np

raw_dir, out_dir, sedan_path = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
out_dir.mkdir(parents=True, exist_ok=True)

sedan = np.array(Image.open(sedan_path).convert('RGBA'))
ys, xs = np.where(sedan[..., 3] > 40)
s_top, s_bot, s_left, s_right = ys.min(), ys.max(), xs.min(), xs.max()
canvas_w, canvas_h = sedan.shape[1], sedan.shape[0]
print('sedan bbox', s_left, s_top, s_right, s_bot)

for name in ['suv', 'coupe', 'truck', 'van']:
    rgb = np.array(Image.open(raw_dir / f'{name}.png').convert('RGB')).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dominance = g - np.maximum(r, b)                 # ~255 on pure green, ~0 on grey paint
    alpha = np.clip(1 - (dominance - 28) / (110 - 28), 0, 1)
    # remove green spill from edges and reflections
    g2 = np.minimum(g, np.maximum(r, b) + 4)
    rgb = np.stack([r, g2, b], -1)
    a_img = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
    a = np.array(a_img).astype(np.float32)
    a[a < 12] = 0
    # keep only the largest connected region area: drop stray specks via bbox of solid alpha
    ys, xs = np.where(a > 200)
    top, bot, left, right = ys.min(), ys.max(), xs.min(), xs.max()
    pad = 4
    top, left = max(top - pad, 0), max(left - pad, 0)
    bot, right = min(bot + pad, a.shape[0] - 1), min(right + pad, a.shape[1] - 1)
    car = np.dstack([rgb, a]).clip(0, 255).astype(np.uint8)[top:bot + 1, left:right + 1]
    car_img = Image.fromarray(car, 'RGBA')

    # fit: same width as the sedan, bottom on the sedan's ground line,
    # shrink if it would rise above the canvas top margin
    target_w = s_right - s_left
    scale = target_w / car_img.width
    max_h = s_bot - 20
    if car_img.height * scale > max_h:
        scale = max_h / car_img.height
    new_size = (round(car_img.width * scale), round(car_img.height * scale))
    car_img = car_img.resize(new_size, Image.LANCZOS)
    canvas = Image.new('RGBA', (canvas_w, canvas_h), (0, 0, 0, 0))
    x = round((s_left + s_right) / 2 - new_size[0] / 2)
    y = s_bot - new_size[1] + pad
    canvas.alpha_composite(car_img, (x, y))
    out = out_dir / f'car-{name}.png'
    canvas.save(out, optimize=True)
    print(name, 'scale %.3f' % scale, 'size', new_size, out.stat().st_size // 1024, 'KB')
