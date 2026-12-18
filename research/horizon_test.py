import csv
from datetime import datetime, timedelta
from statistics import median, mean

HALF_LIFE_H = 6   # how fast the "offset from normal" fades (assumption, tested below)

rows = []
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        rows.append({"t": datetime.fromisoformat(r["start_local"]), "v": float(r["pm25"])})
rows.sort(key=lambda r: r["t"])
by_time = {r["t"]: r["v"] for r in rows}

cut = rows[-1]["t"] - timedelta(days=14)
train = [r for r in rows if r["t"] < cut]
test = [r for r in rows if r["t"] >= cut]
pattern = {h: median([r["v"] for r in train if r["t"].hour == h]) for h in range(24)}

names = ["persistence", "pattern only", "pattern + full offset", "pattern + fading offset"]
print("Average error by forecast horizon (ug/m3), last 14 days:")
for H in (3, 6, 12, 24):
    errs = {n: [] for n in names}
    for r in test:
        t0 = r["t"] - timedelta(hours=H)
        if t0 not in by_time:
            continue
        last, truth = by_time[t0], r["v"]
        p, p0 = pattern[r["t"].hour], pattern[t0.hour]
        off = last - p0
        fade = 0.5 ** (H / HALF_LIFE_H)
        errs["persistence"].append(abs(last - truth))
        errs["pattern only"].append(abs(p - truth))
        errs["pattern + full offset"].append(abs(p + off - truth))
        errs["pattern + fading offset"].append(abs(p + fade * off - truth))
    n = len(errs["persistence"])
    print(f"\n  {H} h ahead (n={n}):")
    for name in names:
        print(f"    {name}: {mean(errs[name]):.1f}")