import csv, json
import numpy as np
from datetime import datetime, timedelta
from statistics import median

HALF_LIFE_H = 6
WINDOW_DAYS = 21
HORIZONS = (3, 6, 12, 24)
PCTS = list(range(5, 100, 5))

rows = []
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        rows.append((datetime.fromisoformat(r["start_local"]).replace(tzinfo=None), float(r["pm25"])))
rows.sort()
obs = dict(rows)
end = rows[-1][0]
start = end - timedelta(days=WINDOW_DAYS)
pattern = {h: median([v for t, v in rows if t < start and t.hour == h]) for h in range(24)}

out = {"horizons": list(HORIZONS), "percentiles": PCTS,
       "window": [start.isoformat(), end.isoformat()], "ratios": {}}
print(f"pattern from data before {start:%Y-%m-%d}; ratios from {start:%Y-%m-%d} to {end:%Y-%m-%d}")

for H in HORIZONS:
    ratios = []
    for t, v in rows:
        if t < start:
            continue
        t0 = t - timedelta(hours=H)
        if t0 not in obs:
            continue
        f = max(5.0, pattern[t.hour] + (0.5 ** (H / HALF_LIFE_H)) * (obs[t0] - pattern[t0.hour]))
        ratios.append(v / f)
    out["ratios"][str(H)] = [round(float(x), 3) for x in np.percentile(ratios, PCTS)]
    p10, p50, p90 = np.percentile(ratios, [10, 50, 90])
    print(f"{H:>2} h: n={len(ratios)} | observed/forecast: 10th {p10:.2f}, median {p50:.2f}, 90th {p90:.2f}")

with open("calibration.json", "w") as f:
    json.dump(out, f)
print("saved calibration.json")