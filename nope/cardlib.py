"""Shared helpers: find cards in a photo, rectify them, trace masks to SVG.

Pure numpy/PIL -- no OpenCV on this machine. Used by both the Nope special
card job and the Dobble symbol extraction.
"""
from collections import deque

import numpy as np
from PIL import Image


# --------------------------------------------------------------- masks ----
def components(mask, min_area):
    """Connected components of a boolean mask -> list of (ys, xs) arrays."""
    h, w = mask.shape
    seen = np.zeros((h, w), bool)
    out = []
    for sy in range(h):
        row = mask[sy]
        for sx in np.flatnonzero(row):
            if seen[sy, sx]:
                continue
            q = deque([(sy, sx)])
            seen[sy, sx] = True
            pix = []
            while q:
                y, x = q.popleft()
                pix.append((y, x))
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            if len(pix) >= min_area:
                a = np.array(pix)
                out.append((a[:, 0], a[:, 1]))
    return out


def fill_holes(mask):
    """Flood the outside, everything left unvisited is interior."""
    h, w = mask.shape
    out = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not mask[y, x] and not out[y, x]:
                out[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if not mask[y, x] and not out[y, x]:
                out[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and not mask[ny, nx] and not out[ny, nx]:
                out[ny, nx] = True
                q.append((ny, nx))
    return ~out


# ---------------------------------------------------------- rectifying ----
def quad_from_mask(ys, xs):
    """Corners of a rotated rectangle, found by extremes of x+y and x-y."""
    s, d = xs + ys, xs - ys
    pts = {
        "tl": (xs[s.argmin()], ys[s.argmin()]),
        "br": (xs[s.argmax()], ys[s.argmax()]),
        "tr": (xs[d.argmax()], ys[d.argmax()]),
        "bl": (xs[d.argmin()], ys[d.argmin()]),
    }
    return [pts["tl"], pts["tr"], pts["br"], pts["bl"]]


def homography(src, dst):
    """Solve the 8-parameter projective transform mapping src -> dst."""
    a, b = [], []
    for (x, y), (u, v) in zip(src, dst):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        b.append(v)
    h = np.linalg.solve(np.array(a, float), np.array(b, float))
    return np.append(h, 1.0).reshape(3, 3)


def warp(img, quad, out_w, out_h):
    """Rectify the quad (tl, tr, br, bl) to an out_w x out_h image."""
    dst = [(0, 0), (out_w - 1, 0), (out_w - 1, out_h - 1), (0, out_h - 1)]
    hm = np.linalg.inv(homography(quad, dst))
    yy, xx = np.mgrid[0:out_h, 0:out_w]
    ones = np.ones_like(xx)
    src = hm @ np.stack([xx, yy, ones]).reshape(3, -1).astype(float)
    sx = (src[0] / src[2]).reshape(out_h, out_w)
    sy = (src[1] / src[2]).reshape(out_h, out_w)
    a = np.asarray(img).astype(np.float32)
    x0 = np.clip(np.floor(sx).astype(int), 0, a.shape[1] - 2)
    y0 = np.clip(np.floor(sy).astype(int), 0, a.shape[0] - 2)
    fx, fy = (sx - x0)[..., None], (sy - y0)[..., None]
    top = a[y0, x0] * (1 - fx) + a[y0, x0 + 1] * fx
    bot = a[y0 + 1, x0] * (1 - fx) + a[y0 + 1, x0 + 1] * fx
    return np.clip(top * (1 - fy) + bot * fy, 0, 255).astype(np.uint8)


# ------------------------------------------------------------- tracing ----
def _contours(mask):
    """Boundary loops of a boolean mask, walked on the pixel grid.

    Every filled pixel contributes its exposed sides as directed segments,
    wound clockwise in image coordinates (y down). Chaining them end to
    start yields closed loops: outer boundaries clockwise, holes the other
    way round, which is exactly what SVG's evenodd fill rule wants.
    """
    h, w = mask.shape
    pad = np.zeros((h + 2, w + 2), bool)
    pad[1:-1, 1:-1] = mask
    ys, xs = np.nonzero(pad)

    edges = {}

    def add(p, q):
        edges.setdefault(p, []).append(q)

    for y, x in zip(ys.tolist(), xs.tolist()):
        if not pad[y - 1, x]:
            add((x, y), (x + 1, y))              # top, left to right
        if not pad[y, x + 1]:
            add((x + 1, y), (x + 1, y + 1))      # right, down
        if not pad[y + 1, x]:
            add((x + 1, y + 1), (x, y + 1))      # bottom, right to left
        if not pad[y, x - 1]:
            add((x, y + 1), (x, y))              # left, up

    loops = []
    while edges:
        start = next(iter(edges))
        loop, cur = [start], start
        while True:
            nxt = edges.get(cur)
            if not nxt:
                break
            n = nxt.pop()
            if not nxt:
                del edges[cur]
            if n == start:
                break
            loop.append(n)
            cur = n
        if len(loop) > 8:
            loops.append([(x - 1, y - 1) for x, y in loop])
    return loops


def _rdp(pts, eps):
    """Ramer-Douglas-Peucker simplification."""
    if len(pts) < 3:
        return pts
    p0, p1 = np.array(pts[0], float), np.array(pts[-1], float)
    seg = p1 - p0
    n = np.hypot(*seg)
    arr = np.array(pts, float)
    if n < 1e-9:
        d = np.hypot(*(arr - p0).T)
    else:
        d = np.abs(np.cross(seg, arr - p0)) / n
    i = int(d.argmax())
    if d[i] > eps:
        left = _rdp(pts[:i + 1], eps)
        right = _rdp(pts[i:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def trace_to_path(mask, eps=1.2, scale=1.0, offset=(0, 0)):
    """Mask -> SVG path data, one subpath per boundary loop."""
    ox, oy = offset
    out = []
    for loop in _contours(mask):
        pts = _rdp(loop + [loop[0]], eps)
        if len(pts) < 4:
            continue
        d = " ".join(
            f"{'M' if i == 0 else 'L'} {(x + ox) * scale:.2f} {(y + oy) * scale:.2f}"
            for i, (x, y) in enumerate(pts))
        out.append(d + " Z")
    return " ".join(out)


def load(path):
    return Image.open(path).convert("RGB")
