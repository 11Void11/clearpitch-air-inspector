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

results = []
for day in sorted({t.date() for t in obs if t >= test_start}):
    midnight = datetime.combine(day, datetime.min.time())
    issue = midnight - timedelta(hours=3)          # 9 PM the evening before
    if issue not in obs:
        continue
    off = obs[issue] - pattern[21]
    windows = {}
    for s in range(6, 18):                          # 2-hour slots starting 6:00 to 17:00
        hrs = [midnight + timedelta(hours=s), midnight + timedelta(hours=s + 1)]
        if not all(h in obs for h in hrs):
            continue
        pf = np.mean([pattern[h.hour] + 0.5 ** (((h - issue).total_seconds() / 3600) / HALF_LIFE_H) * off
                      for h in hrs])
        windows[s] = (pf, np.mean([obs[h] for h in hrs]))
    if len(windows) < 10:
        continue
    chosen = min(windows, key=lambda s: windows[s][0])
    ranked = sorted(windows, key=lambda s: windows[s][1])
    results.append((day, chosen, windows[chosen][1], np.mean([w[1] for w in windows.values()]),
                    ranked.index(chosen) + 1, len(windows)))

print("day         chosen  observed_in_chosen  avg_all_slots  rank")
for day, s, ob, avg, rank, n in results:
    print(f"{day}   {s:02d}:00   {ob:16.0f}   {avg:12.0f}   {rank}/{n}")

print(f"\ndays evaluated: {len(results)}")
print(f"average observed PM2.5 in chosen slot: {np.mean([r[2] for r in results]):.0f}")
print(f"average observed PM2.5 over all slots:  {np.mean([r[3] for r in results]):.0f}")
print(f"chosen slot cleaner than the day's average slot: {sum(r[2] < r[3] for r in results)} of {len(results)} days")
print(f"chosen slot in the cleanest 3 slots: {sum(r[4] <= 3 for r in results)} of {len(results)} days")
print(f"average rank: {np.mean([r[4] for r in results]):.1f}")