# Generates public/backdrops/valley.jpg, the dashboard background: an
# original, procedurally drawn mountain valley at dusk (no stock photo).
# Run: python3 scripts/generate-dashboard-backdrop.py  (needs numpy + Pillow)
import numpy as np
from PIL import Image, ImageFilter
rng = np.random.default_rng(2027)
W, H = 2400, 1400
y = np.linspace(0, 1, H)[:, None]
x = np.linspace(0, 1, W)[None, :]

def lerp(a, b, t): return a + (b - a) * t
def col(h): return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], float)

# Sky: deep navy at top to a soft lavender-blue glow near the horizon.
top, mid, hor = col('0b1230'), col('2a3a6b'), col('9aa6cf')
t = np.clip(y / 0.62, 0, 1)
img = np.zeros((H, W, 3))
for c in range(3):
    img[:, :, c] = np.where(t < 0.6, lerp(top[c], mid[c], t / 0.6), lerp(mid[c], hor[c], (t - 0.6) / 0.4))[:, 0][:, None]
# Warm glow low on the horizon, off-center.
glow = np.exp(-(((x - 0.62) / 0.35) ** 2 + ((y - 0.6) / 0.16) ** 2))
img += glow[..., None] * col('3a2e45') * 0.6

# Faint stars in the upper sky.
n = 420
sx, sy = rng.integers(0, W, n), (rng.random(n) ** 2 * H * 0.42).astype(int)
for a, b, s in zip(sx, sy, rng.random(n)):
    img[b, a] = np.minimum(255, img[b, a] + 120 * s)

def ridge(base, amp, rough, seed, octaves=9):
    r = np.random.default_rng(seed)
    xs = np.linspace(0, 1, W)
    h = np.zeros(W)
    for o in range(octaves):
        f = 2 ** o * 1.6
        k = int(f) + 3
        pts = r.random(k)
        h += np.interp(xs * (k - 1), np.arange(k), pts) * (rough ** o)
    h = (h - h.min()) / (h.max() - h.min())
    return base - amp * h  # fraction of height

layers = [
    # base y, amplitude, roughness, color, fog strength above
    (0.60, 0.16, 0.55, '4a5787', 0.0),
    (0.68, 0.22, 0.52, '34406c', 0.35),
    (0.78, 0.24, 0.50, '222b4f', 0.45),
    (0.92, 0.30, 0.48, '141a33', 0.55),
]
rows = np.arange(H)[:, None]
for i, (base, amp, rough, c, fog) in enumerate(layers):
    hline = ridge(base, amp, rough, 100 + i) * H
    mask = rows >= hline[None, :]
    # soften the edge a touch
    edge = np.clip((rows - hline[None, :]) / 2.5 + 0.5, 0, 1)
    # slight vertical shading on the mountain face
    shade = np.clip((rows - hline[None, :]) / (H * 0.25), 0, 1)
    face = col(c)[None, None, :] * (1 - 0.25 * shade[..., None])
    img = img * (1 - edge[..., None]) + face * edge[..., None]
    # Fog band sitting at the foot of this ridge.
    if fog:
        fy = (base + 0.02) * H
        band = np.exp(-(((rows - fy) / (H * 0.055)) ** 2))
        wob = 0.75 + 0.25 * np.sin(x * 9 + i * 1.7) * np.cos(x * 23 + i)
        img = img * (1 - fog * band[..., None] * wob[..., None]) + col('c9d0e8') * fog * band[..., None] * wob[..., None]

# Valley fog at the bottom.
vf = np.clip((y - 0.8) / 0.2, 0, 1) ** 1.5
img = img * (1 - 0.45 * vf[..., None]) + col('8e98bd') * 0.45 * vf[..., None]

# Film grain.
img += rng.normal(0, 3.2, img.shape)
im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
im = im.filter(ImageFilter.GaussianBlur(0.8))
im.save('public/backdrops/valley.jpg', quality=80, optimize=True, progressive=True)

print('ok')
