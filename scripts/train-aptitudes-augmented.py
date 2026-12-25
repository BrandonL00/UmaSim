"""Train the aptitude model with deterministic resize, JPEG and padding variants.

Usage: python scripts/train-aptitudes-augmented.py PRIVATE_MANIFEST OUTPUT_JSON
The manifest schema is the same as train-aptitudes.py. No images, source paths,
or labels are written to model output. Each original build is a single CV group,
including all duplicate screenshots and augmented descendants. Require all
eight grade classes and verify labels visually before fitting.
"""
import argparse
import importlib.util
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import LeaveOneGroupOut

spec = importlib.util.spec_from_file_location("base", Path(__file__).with_name("train-aptitudes.py"))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

# Reserve distinct corruptions for scoring; never train on them.
VARIANTS = [
    ("original", 1, 0, 0),
    ("train", .55, 65, 0), ("train", .7, 75, .04),
    ("train", .9, 50, 0), ("train", 1.25, 75, .08),
    ("test", .5, 50, 0), ("test", .65, 35, .07),
    ("test", .8, 70, .10), ("test", 1.33, 90, .07),
]
THRESHOLD, MAX_DISTANCE = .80, .09


def augment(image, scale, quality, pad):
    image = image.resize(tuple(round(v * scale) for v in image.size), Image.Resampling.LANCZOS)
    if pad:
        w, h = image.size
        dx, dy = round(w * pad), round(h * pad / 2)
        canvas = Image.new("RGB", (w + 2 * dx, h + 2 * dy), (40, 40, 40))
        canvas.paste(image, (dx, dy))
        image = canvas
    if quality:
        buf = io.BytesIO()
        image.save(buf, "JPEG", quality=quality)
        buf.seek(0)
        image = Image.open(buf).convert("RGB")
    return image


def locate_padded(a):
    bounds = base.locate(a)
    if bounds:
        return bounds
    h, w, _ = a.shape
    r, g, b = a.transpose(2, 0, 1).astype(int)
    green = (g > 130) & (g > r + 25) & (g > b + 60)
    ys = np.flatnonzero((green[:, ::4].sum(axis=1) * 4 >= w * .42) &
                        (np.arange(h) >= int(h * .12)) & (np.arange(h) < h * .65))
    for group in np.split(ys, np.where(np.diff(ys) > 1)[0] + 1):
        if not len(group):
            continue
        top, bottom = int(group[0]), int(group[-1]) + 1
        xs = np.flatnonzero(green[(top + bottom) // 2])
        if not len(xs):
            continue
        width = xs[-1] - xs[0]
        if width >= w * .52 and width * .018 <= bottom - top <= width * .065 and bottom + width * .265 < h:
            return int(xs[0]), bottom, int(width)
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest")
    parser.add_argument("output")
    args = parser.parse_args()
    data = json.loads(Path(args.manifest).read_text())
    features, labels, groups, kinds = [], [], [], []
    missing = {"original": 0, "train": 0, "test": 0}
    for entry in data:
        apt = entry["labels"]["aptitudes"]
        grades = {**apt["surface"], **apt["distance"], **apt["strategy"]}
        for file in entry["images"]:
            image = Image.open(file).convert("RGB")
            for kind, scale, quality, pad in VARIANTS:
                pixels = np.array(augment(image, scale, quality, pad))
                bounds = locate_padded(pixels)
                for key, center in zip(base.KEYS, base.CENTERS):
                    crop = base.crop(pixels, bounds, center) if bounds else None
                    feat = base.features(crop) if crop is not None else None
                    if feat is None:
                        missing[kind] += 1
                        continue
                    features.append(feat)
                    labels.append(grades[key])
                    groups.append(entry["groupKey"])
                    kinds.append(kind)
    X, Y, groups, kinds = map(np.array, (features, labels, groups, kinds))
    if set(Y) != set("ABCDEFGS"):
        raise ValueError("Training data must contain all eight grade classes")

    def fit(train):
        model = LogisticRegression(C=30, max_iter=2000).fit(X[train], Y[train])
        centroids = np.array([X[train][Y[train] == label].mean(axis=0) for label in model.classes_])
        return model, centroids

    def score(train, val):
        model, centroids = fit(train)
        prob = model.predict_proba(X[val])
        top = prob.argmax(axis=1)
        dist = np.sqrt(np.mean((X[val] - centroids[top]) ** 2, axis=1))
        accept = (prob.max(axis=1) >= THRESHOLD) & (dist <= MAX_DISTANCE)
        return list(zip(kinds[val], Y[val], model.classes_[top], accept))

    print("groups", len(set(groups)), "real images", sum(len(e["images"]) for e in data), "available crops", len(X), "unread crops", missing)
    for mode in ("original", "augmented"):
        results = []
        for tr, va in LeaveOneGroupOut().split(X, Y, groups):
            tr = tr[kinds[tr] == "original"] if mode == "original" else tr[kinds[tr] != "test"]
            va = va[kinds[va] != "train"]
            results += score(tr, va)
        for kind in ("original", "test"):
            rows = [r for r in results if r[0] == kind]
            correct = sum(r[3] and r[1] == r[2] for r in rows)
            wrong = sum(r[3] and r[1] != r[2] for r in rows)
            total = len(rows) + missing[kind]
            print(mode, kind, "total", total, "correct", correct, "wrong", wrong, "abstain", total - correct - wrong)
            for grade in sorted(set(Y)):
                subset = [r for r in rows if r[1] == grade]
                print(grade, "n", len(subset), "correct", sum(r[3] and r[1] == r[2] for r in subset), "wrong", sum(r[3] and r[1] != r[2] for r in subset))
    model, centroids = fit(np.where(kinds != "test")[0])
    Path(args.output).write_text(json.dumps(dict(
        classes=model.classes_.tolist(), weights=model.coef_.round(6).tolist(),
        bias=model.intercept_.round(6).tolist(), threshold=THRESHOLD,
        centroids=centroids.round(6).tolist(), maxDistance=MAX_DISTANCE,
    ), separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
