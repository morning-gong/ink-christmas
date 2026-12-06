"""Fit the design studies with overlapping oriented ink strokes, offline (Pillow + NumPy).

The binary contains one pair of brush records per tree vertex, never raster pixels.
Every prefix ending at a quality budget is a complete composition.

Three things decide how the result reads on screen:

1. **Elongation.** Ink on paper is laid down by a brush, so a stroke is long and thin
   along the local structure, never a round dab. Round footprints are what turn a wet
   mass into cauliflower clumps.
2. **Direction.** Roof lines, arches and banks give a crisp structure tensor; open cloud
   and mist do not, and their gradient is noise. Where the fine tensor is weak or
   incoherent the stroke follows a broad-scale sweep instead, which keeps the cloud
   reading as a flowing ribbon rather than a lumpy blob.
3. **Residual, not source.** Weights come from the *remaining* optical depth, so the
   budget goes where the ink is still missing instead of re-painting the darkest core.

The stroke budget is spent in three passes (broad wash, structure, detail). The passes
differ only by a *bias* on stroke size, not by a restriction: a coarse pass can still
reach for a thin stroke where a roof edge demands one. Restricting the sizes instead
smears every eave into a soft blob on the first pass, and no later pass can get the
edge back.
"""
from functools import lru_cache
from pathlib import Path
import sys

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "src/three/art"

BUDGETS = (7000, 12000, 18000)
# 一笔的长度与宽度是两件事：σ 是笔长的一半，ratio 决定笔锋有多窄。
# 又短又圆的一笔铺不出连续的墨面，只会在纸上留下一颗颗墨粒（絮状团聚的根源）；
# 又长又圆的笔会糊掉轮廓。所以只给「长而窄」的笔形：靠长度铺面、靠窄锋出细节。
SCALES = (2.0, 2.8, 3.8, 5.4, 8.0, 12.0, 16.0)
RATIOS = (0.26, 0.38)
# 三次落笔对笔形的偏好：先铺大墨，再找结构，最后提细节。
# 若让程序自己挑，它会一直挑最小的笔（小笔的残差拟合增益最高），
# 一万八千笔全落成芝麻点，浓处永远补不满 —— 纸上只剩一层毛。
BAND_BIAS = (
    (0.16, 0.22, 0.34, 0.62, 1.0, 1.0, 1.0),
    (0.55, 0.75, 1.0, 1.0, 0.9, 0.7, 0.45),
    (1.0, 1.0, 1.0, 0.85, 0.55, 0.3, 0.18),
)
DAMPING = (0.68, 0.78, 0.95)
CUTOFF = 2.6
TEXTURE_W = 1400
MIN_MASS = 0.015


@lru_cache(None)
def footprint(scale, ratio, direction):
    angle = direction * np.pi / 16
    extent = int(np.ceil(CUTOFF * scale))
    y, x = np.mgrid[-extent:extent+1, -extent:extent+1]
    along = x * np.cos(angle) + y * np.sin(angle)
    across = y * np.cos(angle) - x * np.sin(angle)
    radius2 = (along / scale)**2 + (across / (scale * ratio))**2
    shape = np.where(radius2 < CUTOFF**2, np.exp(-0.5 * radius2), 0).astype("f")
    return shape, extent


def blur(field, sigma):
    """FFT Gaussian; reflect padding keeps the paper border from bleeding black."""
    if sigma < 0.35:
        return field
    pad = int(np.ceil(3.0 * sigma)) + 1
    padded = np.pad(field, pad, mode="reflect")
    fy = np.fft.fftfreq(padded.shape[0])[:, None]
    fx = np.fft.rfftfreq(padded.shape[1])[None, :]
    kernel = np.exp(-2.0 * np.pi**2 * sigma**2 * (fx * fx + fy * fy))
    out = np.fft.irfft2(np.fft.rfft2(padded) * kernel, s=padded.shape)
    return out[pad:pad + field.shape[0], pad:pad + field.shape[1]]


def tangent(gx, gy, window):
    """Principal tangent of the structure tensor, plus its coherence."""
    jxx = blur(gx * gx, window)
    jyy = blur(gy * gy, window)
    jxy = blur(gx * gy, window)
    angle = 0.5 * np.arctan2(2.0 * jxy, jxx - jyy) + np.pi / 2
    coherence = np.hypot(jxx - jyy, 2.0 * jxy) / (jxx + jyy + 1e-9)
    return angle, coherence


def fit(name, verbose=True):
    rng = np.random.default_rng(251225)
    img = Image.open(ART / name).convert("RGB")
    img.thumbnail((TEXTURE_W, TEXTURE_W), Image.Resampling.LANCZOS)
    rgb = np.asarray(img, dtype="f") / 255
    gray = np.asarray(img.convert("L"), dtype="f") / 255
    # Optical depth adds when successive transparent strokes land on the same paper.
    light = np.clip((gray - 0.12) / (0.91 - 0.12), 0.065, 1)
    target = -np.log(light)
    h, w = target.shape
    density_scale = w / 1024.0
    pad = int(np.ceil(CUTOFF * max(SCALES)))
    residual = np.pad(target, pad)
    # A stroke crossing a paper gap (bridge arch, tower window) is expensive.
    # Fit broad underwashes below full strength; the remaining ink defines their edges.
    paper_cost = np.pad(1 + 18 * np.exp(-target * 18), pad, constant_values=19)
    interior = residual[pad:pad+h, pad:pad+w]

    # ---- direction field -------------------------------------------------
    smoothed = blur(gray, 1.05 * density_scale)
    gy, gx = np.gradient(smoothed)
    fine_angle, fine_coherence = tangent(gx, gy, 1.15 * density_scale)
    broad_scale = 9.0 * density_scale
    broad_angle, _ = tangent(blur(gx, broad_scale), blur(gy, broad_scale), broad_scale)
    magnitude = np.hypot(gx, gy)
    # Trust the fine tensor only where an actual edge exists and it is coherent;
    # elsewhere the broad sweep carries the stroke, which is what keeps clouds flowing.
    trust = np.clip(magnitude / 0.085, 0.0, 1.0) * np.clip(fine_coherence * 1.6, 0.0, 1.0)
    blended = trust * np.exp(2j * fine_angle) + (1.0 - trust) * np.exp(2j * broad_angle)
    angle = 0.5 * np.angle(blended)
    directions = np.round(angle * 16 / np.pi).astype(int) % 16
    edges = np.clip(magnitude / 0.075, 0.0, 1.0)

    records = []
    for band, budget in enumerate(BUDGETS):
        bias = BAND_BIAS[band]
        stalled = 0
        while len(records) < budget:
            # Recompute the distribution in small batches as the unpainted ink diminishes.
            weights = np.maximum(interior, 0) ** 1.15 * (1 + 1.7 * edges)
            cdf = np.cumsum(weights.ravel(), dtype=float)
            batch = min(96, budget-len(records))
            samples = (np.arange(batch) + rng.random(batch)) * cdf[-1] / batch
            before = len(records)
            for y, x in zip(*np.unravel_index(np.searchsorted(cdf, samples), (h, w))):
                if interior[y, x] < 0.010:
                    continue
                d = int(directions[y, x])
                cy, cx = y + pad, x + pad
                best_gain = -1.0
                for si, scale in enumerate(SCALES):
                    for ratio in RATIOS:
                        shape, r = footprint(scale, ratio, d)
                        patch = residual[cy-r:cy+r+1, cx-r:cx+r+1]
                        cost = paper_cost[cy-r:cy+r+1, cx-r:cx+r+1]
                        norm = float(np.sum(shape * shape * cost))
                        dot = float(np.sum(shape * patch * cost))
                        # 最小二乘的墨量，再乘一个松弛系数：一笔只补掉覆盖范围内
                        # 七成左右的平均亏空。取满额时笔与笔的重叠会让残墨过冲成负值，
                        # 之后的取样落在「已经画过头」的地方，只能记下一笔空墨 ——
                        # 大半预算花在空笔上，画面自然又稀又毛。
                        mass = np.clip(DAMPING[band] * dot / norm, 0, 2.8)
                        gain = mass * (2 * dot - mass * norm) * bias[si]
                        if gain > best_gain:
                            best_gain = gain
                            chosen = scale, ratio, d, mass, shape, patch
                scale, ratio, d, mass, shape, patch = chosen
                # 一笔落不在墨上就是浪费名额：宁可从别处重取，也不记一笔空墨
                if mass < MIN_MASS:
                    continue
                patch -= mass * shape
                red = rgb[y, x, 0] - rgb[y, x, 1] > 0.062
                # sigma measured in source widths, quantized logarithmically in ten bits.
                width_code = int(np.clip(round(np.log2(scale / w * 8192) * 128), 0, 1023))
                shape_code = width_code * 64 + round(ratio * 63)
                ink_code = int(red) * 32768 + d * 2048 + round(mass / 2.8 * 2047)
                records.append(((x+0.5)/w*65535, (1-(y+0.5)/h)*65535, shape_code, ink_code))
            stalled = stalled + 1 if len(records) == before else 0
            # 残墨已经补不动了：记满剩下的名额（空笔在画面上不可见）
            if stalled >= 3:
                while len(records) < budget:
                    records.append((0.5 / w * 65535, 0.5 * 65535, 0, 0))
                break
        if verbose:
            arr = np.asarray(records, dtype=float)
            mm = np.mod(arr[:, 3], 2048) * (2.8 / 2047.0)
            print(name, budget, 'zero %.1f%%' % (100 * (mm < MIN_MASS).mean()),
                  'resid<0 %.0f%%' % (100 * (interior < 0).mean()),
                  'resid mean %.3f' % interior.mean(), flush=True)
    return np.asarray(records, dtype=float), target, (h, w)


def reconstruct(records, shape, pad):
    """Sum the recorded brush footprints the way the shader will, for a quick look."""
    h, w = shape
    acc = np.zeros((h + 2*pad, w + 2*pad), dtype="f")
    for x, y, shape_code, ink_code in records:
        shape_code = int(round(shape_code))
        ink_code = int(round(ink_code))
        sigma = np.exp2((shape_code // 64) / 128.0) / 8192.0
        ratio = max((shape_code % 64) / 63.0, 0.03)
        direction = (ink_code % 32768) // 2048
        mass = (ink_code % 2048) * (2.8 / 2047.0)
        if mass <= 0:
            continue
        shape_arr, extent = footprint(max(sigma * w, 1e-3), ratio, direction)
        cx = int(round(x / 65535 * w))
        cy = int(round((1 - y / 65535) * h))
        px, py = cx + pad, cy + pad
        patch = acc[py-extent:py+extent+1, px-extent:px+extent+1]
        if patch.shape != shape_arr.shape:
            continue
        patch += mass * shape_arr
    return acc[pad:pad+h, pad:pad+w]


if __name__ == "__main__":
    preview = "--preview" in sys.argv
    wide, wide_target, wide_shape = fit("three-cities.jpg")
    tall, tall_target, tall_shape = fit("west-lake.jpg")
    rng = np.random.default_rng(731)
    chunks = []
    start = 0
    for end in BUDGETS:
        # Pair like heights on rotation, but launch each wave from all over the tree.
        a, b = wide[start:end], tall[start:end]
        paired = np.column_stack((a[np.argsort(a[:, 1])], b[np.argsort(b[:, 1])]))
        chunks.append(paired[rng.permutation(len(paired))])
        start = end
    np.rint(np.vstack(chunks)).astype("<u2").tofile(ART / "landscape-points.bin")

    if preview:
        pad = int(np.ceil(CUTOFF * max(SCALES)))
        for name, records, target, shape in (
            ("three-cities.jpg", wide, wide_target, wide_shape),
            ("west-lake.jpg", tall, tall_target, tall_shape),
        ):
            depth = reconstruct(records, shape, pad)
            light = np.exp(-depth)
            gray = 0.12 + light * (0.91 - 0.12)
            Image.fromarray(np.uint8(np.clip(gray, 0, 1) * 255)).save(
                ROOT / "artifacts" / f"fit-{Path(name).stem}.png"
            )
            err = np.abs(depth - target).mean()
            print(name, "mean |fit - target| = %.4f" % err, flush=True)
