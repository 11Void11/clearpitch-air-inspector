import csv
import numpy as np
from datetime import datetime, timedelta
from statistics import median

HALF_LIFE_H = 6
rows = []
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        rows.append((datetime.fromisoformat(r["start_local"]).replace(tzinfo=None), float(r["pm25"])))
rows.sort()
obs = dict(rows)
end = rows[-1][0]
test_start = (end - timedelta(days=14)).replace(hour=0, minute=0, second=0, microsecond=0)
pattern = {h: median([v for t, v in rows if t < test_start and t.hour == h]) for h in range(24)}

days = []   # per day: {start_hour: (forecast_avg, observed_avg)}
for day in sorted({t.date() for t in obs if t >= test_start}):
    midnight = datetime.combine(day, datetime.min.time())
    issue = midnight - timedelta(hours=3)
    if issue not in obs:
        continue
    off = obs[issue] - pattern[21]
    w = {}
    for s in range(6, 18):
        hrs = [midnight + timedelta(hours=s), midnight + timedelta(hours=s + 1)]
        if not all(h in obs for h in hrs):
            continue
        pf = np.mean([pattern[h.hour] + 0.5 ** (((h - issue).total_seconds() / 3600) / HALF_LIFE_H) * off
                      for h in hrs])
        w[s] = (pf, np.mean([obs[h] for h in hrs]))
    if len(w) >= 10:
        days.append(w)

def summarize(name, pick):
    vals, ranks = [], []
    for w in days:
        s = pick(w)
        if s not in w:
            continue
        order = sorted(w, key=lambda k: w[k][1])
        vals.append(w[s][1])
        ranks.append(order.index(s) + 1)
    print(f"{name:24s} days={len(vals)}  avg observed={np.mean(vals):.0f}  avg rank={np.mean(ranks):.1f}  "
          f"in cleanest 3: {sum(r <= 3 for r in ranks)}")

print(f"days evaluated: {len(days)}")
summarize("model (pattern + offset)", lambda w: min(w, key=lambda k: w[k][0]))
summarize("always 14:00", lambda w: 14)
summarize("always 15:00", lambda w: 15)
summarize("always 16:00", lambda w: 16)
print(f"{'random slot (expected)':24s} avg observed={np.mean([np.mean([v[1] for v in w.values()]) for w in days]):.0f}")