"""Bereitet den gemalten Startbildschirm für die Website vor.

Eingabe (Originale, werden nicht veröffentlicht):
  quellbilder/startbildschirm/Tisch.jpeg  – quadratisches Bild ohne Steine
  quellbilder/startbildschirm/Start.png   – nur die START-Steine, transparent, gleiche Größe
Ausgabe:
  assets/start/tisch.jpg, assets/start/start.png
  assets/start/layout.json  – Position der Steine, Klickfläche und Randfarbe

Aufruf:  py tools/prepare_start.py
"""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "quellbilder" / "startbildschirm"
OUT = ROOT / "assets" / "start"
SIZE = 1800  # Kantenlänge des Quadrats auf der Website
PAD = 12     # Rand um die Steine (in Original-Pixeln)
# Die Steine werden automatisch mittig auf die freie grüne Tischfläche gesetzt.
# Feinkorrektur in Original-Pixeln (+x = rechts, +y = runter), falls gewünscht:
NUDGE_X, NUDGE_Y = 35, -80
TABLE_SAMPLE = (1491, 1553)  # ein Punkt mitten auf der grünen Tischfläche
TOLERANCE = 14


def table_center(img):
    """Mitte (Begrenzungsrahmen) der sichtbaren grünen Tischfläche."""
    n = img.size[0]
    ref = img.getpixel(TABLE_SAMPLE)
    small = img.resize((600, 600))
    px = small.load()
    xs, ys = [], []
    for y in range(600):
        for x in range(600):
            r, g, b = px[x, y]
            if abs(r - ref[0]) < TOLERANCE and abs(g - ref[1]) < TOLERANCE and abs(b - ref[2]) < TOLERANCE:
                xs.append(x)
                ys.append(y)
    k = n / 600
    return (min(xs) + max(xs)) / 2 * k, (min(ys) + max(ys)) / 2 * k


def convex_hull(points):
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    tisch = Image.open(SRC / "Tisch.jpeg").convert("RGB")
    start = Image.open(SRC / "Start.png").convert("RGBA")
    assert tisch.size == start.size and tisch.size[0] == tisch.size[1], "Beide Bilder müssen gleich groß und quadratisch sein"
    n = tisch.size[0]
    bg = "#%02x%02x%02x" % tisch.getpixel((3, 3))

    # Hintergrund verkleinern
    tisch.resize((SIZE, SIZE), Image.LANCZOS).save(OUT / "tisch.jpg", quality=86, optimize=True, progressive=True)

    # Steine auf ihren Bereich zuschneiden
    alpha = start.getchannel("A")
    x0, y0, x1, y1 = alpha.getbbox()
    x0, y0 = max(0, x0 - PAD), max(0, y0 - PAD)
    x1, y1 = min(n, x1 + PAD), min(n, y1 + PAD)
    crop = start.crop((x0, y0, x1, y1))
    k = SIZE / n
    crop.resize((round(crop.width * k), round(crop.height * k)), Image.LANCZOS).save(OUT / "start.png", optimize=True)

    # Klickfläche: konvexe Hülle der sichtbaren Steine (damit leere Ecken nicht reagieren)
    a = crop.getchannel("A").point(lambda v: 255 if v > 40 else 0)
    w, h = a.size
    px = a.load()
    pts = []
    for y in range(0, h, 2):
        xs = [x for x in range(w) if px[x, y]]
        if xs:
            pts += [(xs[0], y), (xs[-1], y)]
    hull = convex_hull(pts)
    poly = ", ".join(f"{x / w * 100:.1f}% {y / h * 100:.1f}%" for x, y in hull)

    # Steine verschieben: Mitte der Steine → Mitte der Tischfläche
    cx, cy = table_center(tisch)
    left = cx - (x1 - x0) / 2 + NUDGE_X
    top = cy - (y1 - y0) / 2 + NUDGE_Y
    print(f"Steine von ({x0}, {y0}) nach ({left:.0f}, {top:.0f}) verschoben (Tischmitte {cx:.0f}, {cy:.0f})")

    layout = {
        "background": bg,
        "left": round(left / n * 100, 3),
        "top": round(top / n * 100, 3),
        "width": round((x1 - x0) / n * 100, 3),
        "height": round((y1 - y0) / n * 100, 3),
        "clip": f"polygon({poly})",
    }
    (OUT / "layout.json").write_text(json.dumps(layout, indent=2), encoding="utf-8")
    for f in ("tisch.jpg", "start.png"):
        print(f, (OUT / f).stat().st_size // 1024, "KB")
    print(json.dumps(layout, indent=2))


if __name__ == "__main__":
    main()
