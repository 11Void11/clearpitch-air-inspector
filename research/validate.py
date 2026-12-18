import json, heapq, math
from datetime import datetime
from statistics import mean, median, pstdev

K, HALF_DIST_KM = 5, 5

def haversine_km(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(a))

with open("snapshot.json") as f:
    stations = json.load(f)["stations"]

print("Stations flagged as non-monitor (name | provider):")
for s in stations:
    if not s["is_monitor"]:
        print("  ", s["name"], "|", s["provider"])

def predict(target, others, trust):
    pairs = [(haversine_km(target["lat"], target["lon"], s["lat"], s["lon"]), s) for s in others]
    near = heapq.nsmallest(K, pairs, key=lambda p: p[0])
    ws = [(0.5 ** (d / HALF_DIST_KM)) * (1.0 if s["is_monitor"] else trust) for d, s in near]
    vals = [s["pm25"] for _, s in near]
    est = sum(w * v for w, v in zip(ws, vals)) / sum(ws)
    return est, near[0][0], pstdev(vals) / mean(vals), near[0][1]["pm25"]

rows = []
for i, t in enumerate(stations):
    others = [s for j, s in enumerate(stations) if j != i]
    est06, nd, spread, nearest_val = predict(t, others, 0.6)
    est10, _, _, _ = predict(t, others, 1.0)
    rows.append({"true": t["pm25"], "k5_06": est06, "k5_10": est10, "nearest": nearest_val,
                 "city": mean(s["pm25"] for s in others), "nd": nd, "spread": spread})

def mae(key):
    return mean(abs(r[key] - r["true"]) for r in rows)

print(f"\nLeave-one-station-out error over {len(rows)} stations (average absolute error, ug/m3):")
print(f"  5 nearest, sensors x0.6: {mae('k5_06'):.1f}")
print(f"  5 nearest, all equal:    {mae('k5_10'):.1f}")
print(f"  nearest station only:    {mae('nearest'):.1f}")
print(f"  city-wide average:       {mae('city'):.1f}")

def bucket(title, key, cuts, names):
    print(f"\nError by {title}:")
    lo = float("-inf")
    for hi, name in zip(cuts + [float("inf")], names):
        g = [r for r in rows if lo < r[key] <= hi]
        if g:
            print(f"  {name}: n={len(g)}, average error {mean(abs(r['k5_10'] - r['true']) for r in g):.1f}, "
                  f"median {median(abs(r['k5_10'] - r['true']) for r in g):.1f}")
        lo = hi

bucket("neighbor spread", "spread", [0.15, 0.30, 0.50], ["<=15%", "15-30%", "30-50%", ">50%"])
bucket("distance to nearest other station", "nd", [1.0, 2.0, 4.0], ["<=1 km", "1-2 km", "2-4 km", ">4 km"])