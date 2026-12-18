import heapq
import json
import math
from statistics import mean

K, HALF = 5, 5


def hav(a, b, c, d):
    R = 6371.0
    p1, p2 = math.radians(a), math.radians(c)
    x = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    )
    return 2 * R * math.asin(math.sqrt(x))


def wmedian(vals, ws):
    pairs = sorted(zip(vals, ws))
    half = sum(ws) / 2
    acc = 0.0
    for v, w in pairs:
        acc += w
        if acc >= half:
            return v
    return pairs[-1][0]


with open("snapshot.json") as f:
    st = json.load(f)["stations"]

rows = []
for i, t in enumerate(st):
    others = st[:i] + st[i + 1 :]
    pairs = [(hav(t["lat"], t["lon"], o["lat"], o["lon"]), o) for o in others]
    near = heapq.nsmallest(K, pairs, key=lambda p: p[0])
    v = [o["pm25"] for _, o in near]
    w = [0.5 ** (d / HALF) for d, _ in near]
    m = wmedian(v, w)
    mad = wmedian([abs(x - m) for x in v], w)
    scale = max(5.0, 1.4826 * mad)
    hw = [wi * min(1.0, 1.5 * scale / max(abs(x - m), 1e-9)) for x, wi in zip(v, w)]
    rows.append({
        "true": t["pm25"],
        "mean": sum(a * b for a, b in zip(v, w)) / sum(w),
        "median": m,
        "huber": sum(a * b for a, b in zip(v, hw)) / sum(hw),
    })

print("stations tested:", len(rows))
for k in ("mean", "median", "huber"):
    print(f"{k:7s} average error: {mean(abs(r[k] - r['true']) for r in rows):.1f}")