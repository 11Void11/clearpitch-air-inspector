import json
import os
import sys
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from logic import coverage_label, estimate_now, haversine_km  # noqa: E402

snap = json.load(open(os.path.join(HERE, "..", "snapshot.json"), encoding="utf-8"))
now = datetime.fromisoformat(snap["fetched_utc"])
stations = snap["stations"]
for s in stations:
    t = datetime.fromisoformat(s["time_utc"].replace("Z", "+00:00"))
    s["age_min"] = (now - t).total_seconds() / 60


def pct(values, p):
    v = sorted(values)
    pos = (len(v) - 1) * p / 100
    lo = int(pos)
    hi = min(lo + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (pos - lo)


rows = []  # (coverage label, observed / estimated, target index)
for r in (0, 3, 6, 10, 15):
    for i, tgt in enumerate(stations):
        pool = [s for j, s in enumerate(stations)
                if j != i and haversine_km(tgt["lat"], tgt["lon"], s["lat"], s["lon"]) > r]
        if len(pool) < 5:
            continue
        info = estimate_now(tgt["lat"], tgt["lon"], pool)
        rows.append((coverage_label(info), tgt["pm25"] / max(info["pm25"], 5.0), i))

print(f"{len(rows)} leave-one-out cases from {len(stations)} stations (one snapshot, one region)\n")
fit = {}
for label in ("Good", "Limited", "Poor"):
    cal = [x[1] for x in rows if x[0] == label and x[2] % 2 == 0]
    test = [x[1] for x in rows if x[0] == label and x[2] % 2 == 1]
    if len(cal) < 15 or len(test) < 10:
        print(f"{label:<8} not enough cases (fit {len(cal)}, test {len(test)}): do not claim a number")
        continue
    lo, hi = pct(cal, 10), pct(cal, 90)
    cover = sum(lo <= x <= hi for x in test) / len(test) * 100
    fit[label] = (lo, hi)
    print(f"{label:<8} fit n={len(cal):>3} test n={len(test):>3} | p10 {lo:.2f}  p90 {hi:.2f} "
          f"| holdout coverage {cover:.0f}% (target 80%)")

if "Good" in fit:
    g_lo, g_hi = fit["Good"]
    print("\nWidening relative to Good (replace the 0.90/1.12 and 0.80/1.25 guesses with these):")
    for label in ("Limited", "Poor"):
        if label in fit:
            print(f"  {label:<8} lower x{fit[label][0] / g_lo:.2f}   upper x{fit[label][1] / g_hi:.2f}")