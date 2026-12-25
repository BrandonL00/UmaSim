"""Fit the screenshot rank classifier, without storing private screenshots.

Input JSONL: {group: opaque build ID, rank: 1 or 2, png: base64 PNG of the
binary ink tile (from extractSkillTiles)}. Rank labels must be visually
verified. Requires NumPy and Pillow. Run with a private labeled dataset;
prints model thresholds and leave-one-build-out evaluation.
"""
import base64
import io
import json
import sys

import numpy as np
from PIL import Image


def features(png):
    a = np.asarray(Image.open(io.BytesIO(base64.b64decode(png))).convert("L")) < 128
    h, w = a.shape
    rr = a.sum(1)
    ys = np.flatnonzero(rr >= 2)
    if not ys.size:
        return None
    y0 = y1 = int(ys[-1])
    while y0 > 0 and any(y0-j >= 0 and rr[y0-j] >= 2 for j in (1, 2, 3)):
        y0 -= 1
    if y1-y0 < 12:
        return None
    cc = a[y0:y1+1].sum(0)
    xs = np.flatnonzero(cc >= 2)
    if not xs.size:
        return None
    x0 = x1 = int(xs[-1])
    while x0 > 0 and any(x0-j >= 0 and cc[x0-j] >= 2 for j in (1, 2, 3, 4)):
        x0 -= 1
    gw = x1-x0+1
    if gw < 12 or gw > h*.75:
        return None
    glyph = a[y0:y1+1, x0:x1+1]
    ys = np.flatnonzero(glyph.any(1))
    if not ys.size:
        return None
    glyph = glyph[ys[0]:ys[-1]+1]
    gh = glyph.shape[0]
    if gh < 12 or not .65 <= gw/gh <= 1.4:
        return None
    y, x = np.mgrid[:gh, :gw]
    radius = np.hypot((x-(gw-1)/2)/(gw/2), (y-(gh-1)/2)/(gh/2))
    return [glyph[(radius >= lo) & (radius < hi)].mean()
            for lo, hi in ((0,.30),(.48,.70),(.85,1.05),(1.05,1.4))]


def fit(rows):
    single = max(f[1] for _, rank, f in rows if rank == 1 and f is not None)
    double = min(f[1] for _, rank, f in rows if rank == 2 and f is not None)
    gap = double-single
    if gap <= 0:
        raise ValueError("Classes overlap; do not publish these thresholds")
    return single+.15*gap, double-.15*gap


def predict(f, limits):
    if f is None or f[0] > .10 or f[2] < .25 or f[3] > .25:
        return 0
    return 1 if f[1] <= limits[0] else 2 if f[1] >= limits[1] else 0


def main(path):
    with open(path, encoding="utf-8") as source:
        rows = [(r["group"], r["rank"], features(r["png"]))
                for r in map(json.loads, source)]
    limits = fit(rows)
    cv = []
    for group in {r[0] for r in rows}:
        fold_limits = fit([r for r in rows if r[0] != group])
        cv.extend((rank, predict(f, fold_limits))
                  for g, rank, f in rows if g == group)
    print(json.dumps({"singleMax": limits[0], "doubleMin": limits[1],
                      "glyphs": len(rows), "groups": len({r[0] for r in rows}),
                      "cvCorrect": sum(a == b for a,b in cv),
                      "cvWrong": sum(b != 0 and a != b for a,b in cv),
                      "cvAbstained": sum(b == 0 for _,b in cv)}))


if __name__ == "__main__":
    main(sys.argv[1])
