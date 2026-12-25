"""Calibrate the fallback rank classifier using private, visually labeled crops.

Input JSONL fields: group (opaque build key), rank (1 or 2), png (base64 soft
grayscale crop from softInk), primaryRank (rank if strict classifier accepted,
null otherwise), scale (original or augmentation strength). Original and
augmented versions of one build MUST share the group ID. Requires NumPy/Pillow.
"""
import base64
import io
import json
import sys

import numpy as np
from PIL import Image


def profile(png, threshold):
    image = np.asarray(Image.open(io.BytesIO(base64.b64decode(png))).convert("L"))
    a = image < threshold
    h,w = a.shape
    rr = a.sum(1)
    ys = np.flatnonzero(rr >= 2)
    if not ys.size:
        return None
    y0 = y1 = int(ys[-1])
    while y0 > 0 and any(y0-j >= 0 and rr[y0-j] >= 2 for j in (1,2,3,4)):
        y0 -= 1
    if y1-y0 < 12:
        return None
    cc = a[y0:y1+1].sum(0)
    xs = np.flatnonzero(cc >= 2)
    if not xs.size:
        return None
    x0=x1=int(xs[-1])
    while x0 > 0 and any(x0-j >= 0 and cc[x0-j] >= 2 for j in (1,2,3,4,5,6)):
        x0 -= 1
    gw=x1-x0+1
    if gw < 8 or gw > h*.75:
        return None
    glyph=a[y0:y1+1,x0:x1+1]
    ys=np.flatnonzero(glyph.any(1))
    if not ys.size:
        return None
    glyph=glyph[ys[0]:ys[-1]+1]
    gh=glyph.shape[0]
    if gh < 8 or not .65 <= gw/gh <= 1.4:
        return None
    gray=image[y0+ys[0]:y0+ys[-1]+1,x0:x1+1]
    y,x=np.mgrid[:gh,:gw]
    r=np.hypot((x-(gw-1)/2)/(gw/2),(y-(gh-1)/2)/(gh/2))
    masks=[(r>=lo)&(r<hi) for lo,hi in ((0,.30),(.48,.70),(.85,1.05),(1.05,1.4))]
    if not all(mask.any() for mask in masks):
        return None
    return ([glyph[m].mean() for m in masks], [(255-gray[m]).mean()/255 for m in masks])


def fit(rows):
    negatives=[r["double"][1][1] for r in rows if r["rank"]==1 and r["double"] is not None]
    # Leave a fixed conservative margin above the strongest single-ring
    # observation before accepting a double-ring fallback.
    return max(negatives)+.075


def predict(row, threshold):
    d,s=row["double"],row["single"]
    double=d and d[0][0]<=.22 and d[0][3]<=.35 and d[0][2]>=.4 and d[0][1]>=.6 and d[1][1]>=threshold
    single=s and s[0][0]<=.10 and s[0][3]<=.20 and s[0][1]<=.05 and s[1][1]<=.005 and s[0][2]>=.35 and s[1][2]>=.025
    return 2 if double and not single else 1 if single and not double else 0


def main(path):
    with open(path,encoding="utf-8") as source:
        rows=[dict(r,double=profile(r["png"],245),single=profile(r["png"],252))
              for r in map(json.loads,source)]
    cv=[]
    groups={row["group"] for row in rows}
    for g in groups:
        threshold=fit([row for row in rows if row["group"]!=g])
        cv.extend((row["scale"],row["rank"],predict(row,threshold))
                  for row in rows if row["group"]==g and not row["primaryRank"])
    print(json.dumps({"doubleMin":fit(rows),"glyphs":len(rows),"groups":len(groups),
                      "cvAbstentionsEvaluated":len(cv),"cvCorrect":sum(a==b for _,a,b in cv),
                      "cvWrong":sum(b!=0 and a!=b for _,a,b in cv),
                      "cvAbstained":sum(b==0 for _,_,b in cv)}))


if __name__=="__main__":
    main(sys.argv[1])
