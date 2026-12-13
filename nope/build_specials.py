#!/usr/bin/env python3
"""Build the 11 Nope special cards as SVG, traced from the photos.

Pipeline (see ../README.md): the cards are located in IMG_2286, rectified
to a 560x856 rectangle with a projective transform, split into their
printed materials (dark board / accent colour / white glyph), and each
material is traced to an SVG path. Holes come out right because the tracer
winds outer loops and inner loops in opposite directions and the paths are
filled with fill-rule="evenodd".

The four single-colour variants of a card type are the same traced geometry
with a different accent fill -- exactly how the printed deck is made.

    python3 build_specials.py        # needs ../../ photos + cardlib.py
"""
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cardlib as C  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "svg")
W, H = 560, 856
DARK = "#262626"
WHITE = "#F4F1EA"
TRACE_DOWN = 2

PALETTE = {
    "green": "#64B6A2",
    "blue": "#3D447D",
    "yellow": "#E5C169",
    "red": "#E46B60",
}
HUE_RANGES = {"yellow": (30, 75), "green": (110, 180),
              "blue": (185, 265), "red": (320, 25)}


def smooth(mask, k=3, thresh=0.5):
    a = mask.astype(np.float32)
    pad = np.pad(a, k, mode="edge")
    acc = np.zeros_like(a)
    n = 0
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            acc += pad[k + dy:k + dy + a.shape[0], k + dx:k + dx + a.shape[1]]
            n += 1
    return (acc / n) > thresh


def hue_of(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    h = np.zeros_like(mx)
    m = mx == r
    h[m] = ((g - b)[m] / d[m]) % 6
    m = mx == g
    h[m] = ((b - r)[m] / d[m]) + 2
    m = mx == b
    h[m] = ((r - g)[m] / d[m]) + 4
    return h * 60


def trace(mask, eps=1.1):
    """eps is in half-resolution pixels; raise it for shapes that are
    straight-edged (the colour bands) and keep it low for the glyphs."""
    return C.trace_to_path(mask[::TRACE_DOWN, ::TRACE_DOWN], eps=eps,
                           scale=TRACE_DOWN)


# Corner-disc positions, averaged over the four cleanly measurable special
# cards and then made exactly point-symmetric, as the printed card is.
# Measuring them per card is unreliable on the rainbow ones, where the
# stripes run into the corner window and inflate the radius.
PIP_R = 38.0
PIPS = [(62.0, 67.0), (498.0, 67.0), (62.0, 789.0), (498.0, 789.0)]


def find_pips(_accent=None):
    return [(cx, cy, PIP_R) for cx, cy in PIPS]


def punch(mask, pips, grow=16):
    """Remove the pip discs so they do not end up in the band paths."""
    out = mask.copy()
    yy, xx = np.mgrid[0:mask.shape[0], 0:mask.shape[1]]
    for cx, cy, r in pips:
        out &= np.hypot(xx - cx, yy - cy) > (r + grow)
    return out


def clip_to_card(poly):
    """Sutherland-Hodgman clip of a polygon against the card rectangle."""
    for inside, isect in (
        (lambda p: p[0] >= 0, lambda a, b: (0.0, a[1] + (b[1] - a[1]) * (0 - a[0]) / (b[0] - a[0]))),
        (lambda p: p[0] <= W, lambda a, b: (float(W), a[1] + (b[1] - a[1]) * (W - a[0]) / (b[0] - a[0]))),
        (lambda p: p[1] >= 0, lambda a, b: (a[0] + (b[0] - a[0]) * (0 - a[1]) / (b[1] - a[1]), 0.0)),
        (lambda p: p[1] <= H, lambda a, b: (a[0] + (b[0] - a[0]) * (H - a[1]) / (b[1] - a[1]), float(H))),
    ):
        out, n = [], len(poly)
        for i in range(n):
            a, b = poly[i], poly[(i + 1) % n]
            ina, inb = inside(a), inside(b)
            if ina:
                out.append(a)
            if ina != inb:
                out.append(isect(a, b))
        poly = out
        if not poly:
            return []
    return poly


def fit_stripe(mask):
    """Fit one full-width rainbow stripe as a clean parallelogram.

    The white glyph lies on top of the stripes and chops them up, so fit
    the two long edges only on the columns where the stripe is still at
    full thickness, and let the straight lines bridge the occluded part.
    """
    cols, runs = [], []
    for x in range(0, W, 2):
        ys = np.flatnonzero(mask[:, x])
        if len(ys) < 10:
            continue
        # longest contiguous run in this column
        brk = np.flatnonzero(np.diff(ys) > 4)
        best, start = None, 0
        for end in list(brk) + [len(ys) - 1]:
            seg = ys[start:end + 1]
            if best is None or len(seg) > len(best):
                best = seg
            start = end + 1
        if best is not None and len(best) > 10:
            cols.append(x)
            runs.append((best[0], best[-1]))
    if len(cols) < 12:
        return None
    lens = np.array([b - a for a, b in runs], float)
    full = lens > 0.85 * np.percentile(lens, 80)
    if full.sum() < 8:
        return None
    x = np.array(cols, float)[full]
    top = np.array([r[0] for r in runs], float)[full]
    bot = np.array([r[1] for r in runs], float)[full]
    mt, bt = np.polyfit(x, top, 1)
    mb, bb = np.polyfit(x, bot, 1)
    m = (mt + mb) / 2.0          # the two edges are parallel by design
    # Do not extrapolate across the whole card: the stripes are finite and
    # the corners past their ends are dark on the real card. Use each
    # stripe's own horizontal extent, widened a little so a stripe that the
    # glyph split in two closes up again underneath it.
    x0, x1 = min(cols) - 12.0, max(cols) + 12.0
    quad = [(x0, bt + m * x0), (x1, bt + m * x1),
            (x1, bb + m * x1), (x0, bb + m * x0)]
    return clip_to_card(quad)


def band_angle(accent, dark):
    """The common direction of the colour bands, found Hough-style.

    Every band is interrupted by the white glyph lying on top of it, so
    neither PCA nor a per-band minimum-width search gives the right
    direction. What is unambiguous are the pixels where accent meets the
    dark board: those all sit on the band edges. Projected onto the normal
    of the correct angle they collapse into a few tight clusters, so pick
    the angle whose projection histogram is most concentrated.
    """
    a = smooth(accent, k=2).astype(np.float32)
    gy, gx = np.gradient(a)
    mag = np.hypot(gx, gy)
    strong = mag > 0.15
    # Edge normals point across the band; the band runs 90 degrees to them.
    ang = (np.degrees(np.arctan2(gy[strong], gx[strong])) + 90.0) % 180.0
    hist, edges = np.histogram(ang, bins=360, range=(0, 180),
                               weights=mag[strong])
    # circular smoothing, then take the mode
    k = 5
    hist = np.convolve(np.r_[hist[-k:], hist, hist[:k]],
                       np.ones(2 * k + 1) / (2 * k + 1), "same")[k:-k]
    return np.radians((edges[int(hist.argmax())] + edges[int(hist.argmax()) + 1]) / 2)


def fit_strip(ys, xs, theta):
    """A printed colour band is a straight strip, so fit one.

    The direction comes from band_angle; the 1st/99th percentile of the
    pixels projected onto its normal give the two long edges. Clipping that
    infinite strip to the card yields the printed parallelogram, without
    the waviness a traced photo mask would carry.
    """
    pts = np.stack([xs, ys], 1).astype(float)
    c = pts.mean(0)
    u = np.array([np.cos(theta), np.sin(theta)])
    n = np.array([-np.sin(theta), np.cos(theta)])
    d = (pts - c) @ n
    lo, hi = np.percentile(d, 1.0), np.percentile(d, 99.0)
    far = 2500.0
    quad = [c + u * far + n * lo, c + u * far + n * hi,
            c - u * far + n * hi, c - u * far + n * lo]
    return clip_to_card([tuple(p) for p in quad])


def poly_path(poly):
    if not poly:
        return ""
    return ("M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in poly) + " Z")


def shapes_from(accent, theta, min_area=3000):
    """Split an accent mask into straight bands and round discs.

    An iris is an annulus, not a disc -- the pupil punches a dark hole in
    it -- so the roundness test is run on the hole-filled component, and
    the hole itself is returned so the pupil can be drawn back on top.
    """
    small = accent[::2, ::2]
    bands, discs = [], []
    for ys, xs in C.components(small, min_area=min_area // 4):
        y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
        sub = np.zeros((y1 - y0 + 1, x1 - x0 + 1), bool)
        sub[ys - y0, xs - x0] = True
        solid = C.fill_holes(sub)
        h, w = sub.shape
        area = int(solid.sum())
        if abs(h - w) < 0.30 * max(h, w) and area > 0.62 * h * w:
            sy, sx = np.nonzero(solid)
            cx, cy = (sx.mean() + x0) * 2, (sy.mean() + y0) * 2
            r = np.sqrt(area / np.pi) * 2
            hole = solid & ~sub
            pupil = None
            if hole.sum() > 0.04 * area:
                hy, hx = np.nonzero(hole)
                pupil = ((hx.mean() + x0) * 2, (hy.mean() + y0) * 2,
                         np.sqrt(hole.sum() / np.pi) * 2)
            discs.append((cx, cy, r, pupil))
        else:
            bands.append(fit_strip(ys * 2, xs * 2, theta))
    return bands, discs


def striped_pip(cx, cy, r, colours):
    """A rainbow corner disc: four hard diagonal stripes inside a circle."""
    cid = f"p{int(cx)}{int(cy)}"
    span = 2 * r * 1.45
    step = span / len(colours)
    bars = []
    for i, col in enumerate(colours):
        off = -span / 2 + i * step
        bars.append(
            f'<rect x="{cx - span:.1f}" y="{cy + off:.1f}" '
            f'width="{span * 2:.1f}" height="{step + 0.6:.1f}" fill="{col}" '
            f'transform="rotate(-32 {cx:.1f} {cy:.1f})"/>')
    return (f'<clipPath id="{cid}"><circle cx="{cx:.1f}" cy="{cy:.1f}" '
            f'r="{r:.1f}"/></clipPath>'
            f'<g clip-path="url(#{cid})">{"".join(bars)}</g>')


def materials(path, dark_bg=True):
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float32) / 255.0
    mx, mn = a.max(-1), a.min(-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    # The navy accent is almost as dark as the board, so darkness alone
    # cannot separate them -- the board is dark *and* unsaturated.
    dark = (mx < 0.42) & (sat < 0.32)
    white = (mx > 0.60) & (sat < 0.22)
    accent = (sat > 0.24) & (mx > 0.16) & ~white
    if dark_bg:
        accent &= ~dark
    return smooth(dark), smooth(white), smooth(accent), a


def interior_only(mask):
    """Drop components that touch the border (i.e. the card background)."""
    small = mask[::2, ::2]
    out = np.zeros(small.shape, bool)
    h, w = small.shape
    for ys, xs in C.components(small, min_area=60):
        if ys.min() == 0 or xs.min() == 0 or ys.max() == h - 1 or xs.max() == w - 1:
            continue
        out[ys, xs] = True
    return np.repeat(np.repeat(out, 2, 0), 2, 1)[:mask.shape[0], :mask.shape[1]]


def hue_bands(a, accent):
    h = hue_of(a)
    bands = {}
    for name, (lo, hi) in HUE_RANGES.items():
        sel = (h >= lo) & (h < hi) if lo < hi else (h >= lo) | (h < hi)
        m = smooth(sel & accent, k=4)
        if m.sum() > 1500:
            bands[name] = trace(m, eps=2.6)
    return bands


def svg(parts, bg):
    body = "\n    ".join(parts)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" '
            f'width="{W}" height="{H}">\n'
            f'  <defs><clipPath id="c"><rect width="{W}" height="{H}" rx="46"/>'
            f'</clipPath></defs>\n  <g clip-path="url(#c)">\n'
            f'    <rect width="{W}" height="{H}" fill="{bg}"/>\n'
            f'    {body}\n  </g>\n</svg>\n')


def fill(d, colour):
    return f'<path d="{d}" fill="{colour}" fill-rule="evenodd"/>'


def main():
    os.makedirs(OUT, exist_ok=True)
    written = []

    # --- eye and hand: one traced geometry, four accent colours ----------
    for kind, src in [("eye", "spec_03.png"), ("hand", "spec_09.png")]:
        dark, white, accent, _ = materials(src)
        pips = find_pips()
        # The bands are finite parallelograms whose ends hide behind the
        # glyph, so extrapolating them as full-width strips paints colour
        # into corners that are dark on the real card. Trace the actual
        # mask instead, smoothed hard enough that the straight edges come
        # out straight.
        body = smooth(punch(accent, pips), k=6)
        d_body, d_wht = trace(body, eps=3.0), trace(white)
        discs = []
        print(f"  {kind}: Flächen getract")
        for name, hexv in PALETTE.items():
            parts = [fill(d_body, hexv)]
            for cx, cy, r, pupil in discs:
                parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" '
                             f'r="{r:.1f}" fill="{hexv}"/>')
                if pupil:
                    parts.append(f'<circle cx="{pupil[0]:.1f}" '
                                 f'cy="{pupil[1]:.1f}" r="{pupil[2]:.1f}" '
                                 f'fill="{DARK}"/>')
            parts += [f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" '
                      f'fill="{hexv}"/>' for cx, cy, r in pips]
            parts.append(fill(d_wht, WHITE))
            fn = f"special-{kind}-{name}.svg"
            with open(os.path.join(OUT, fn), "w") as f:
                f.write(svg(parts, DARK))
            written.append(fn)

    # --- rainbow variants: stripes traced per hue ------------------------
    for kind, src, bg in [("hand", "spec_13.png", DARK),
                          ("power", "spec_07.png", DARK),
                          ("wild1", "spec_wild.png", WHITE)]:
        dark_bg = bg == DARK
        dark, white, accent, a = materials(src, dark_bg=dark_bg)
        # Tracing each hue separately shatters the multicoloured corner
        # discs, so cut them out of the bands and redraw them cleanly.
        pips = find_pips()
        hue = hue_of(a)
        clean = punch(accent, pips)
        parts = []
        for cname, (lo, hi) in HUE_RANGES.items():
            sel = (hue >= lo) & (hue < hi) if lo < hi else (hue >= lo) | (hue < hi)
            m = smooth(sel & clean, k=5)
            if m.sum() < 1500:
                continue
            # each hue appears twice on the card (the layout is point
            # symmetric), so fit every stripe separately -- one line
            # through both would cut diagonally across the card
            half = m[::2, ::2]
            for ys, xs in C.components(half, min_area=400):
                sm = np.zeros(half.shape, bool)
                sm[ys, xs] = True
                one = np.repeat(np.repeat(sm, 2, 0), 2, 1)[:m.shape[0], :m.shape[1]]
                poly = fit_stripe(one)
                parts.append(
                    f'<path d="{poly_path(poly)}" fill="{PALETTE[cname]}"/>'
                    if poly else fill(trace(one, eps=3.0), PALETTE[cname]))
        stripe_cols = [PALETTE[k] for k in ("red", "blue", "green", "yellow")]
        parts += [striped_pip(cx, cy, r, stripe_cols) for cx, cy, r in pips]
        glyph = white if dark_bg else interior_only(white)
        parts.append(fill(trace(glyph), WHITE))
        print(f"  {kind}-rainbow: {len(pips)} Pips erkannt")
        fn = f"special-{kind}-rainbow.svg"
        with open(os.path.join(OUT, fn), "w") as f:
            f.write(svg(parts, bg))
        written.append(fn)

    with open(os.path.join(OUT, "specials-manifest.json"), "w") as f:
        json.dump(written, f, indent=2)
    print(f"{len(written)} Spezialkarten → {OUT}")
    for w in written:
        print("   ", w)


if __name__ == "__main__":
    main()
