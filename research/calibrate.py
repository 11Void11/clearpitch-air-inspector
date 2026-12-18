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
cut2 = end - timedelta(days=14)    # test starts
cut1 = cut2 - timedelta(days=14)   # calibration starts
pattern = {h: median([v for t, v in rows if t < cut1 and t.hour == h]) for h in range(24)}

def forecast(t_target, H):
    t0 = t_target - timedelta(hours=H)
    if t0 not in obs:
        return None
    off = obs[t0] - pattern[t0.hour]
    return max(5.0, pattern[t_target.hour] + (0.5 ** (H / HALF_LIFE_H)) * off)

def pairs(start, stop, H):
    out = []
    for t, v in rows:
        if start <= t < stop:
            f = forecast(t, H)
            if f is not None:
                out.append((f, v))
    return np.array([f for f, _ in out]), np.array([v for _, v in out])

print(f"pattern: before {cut1.date()} | calibration: {cut1.date()} to {cut2.date()} | test: {cut2.date()} to {end.date()}")
for H in (3, 6, 12, 24):
    cf, cv = pairs(cut1, cut2, H)
    tf, tv = pairs(cut2, end + timedelta(hours=1), H)
    a_lo, a_hi = np.percentile(cv - cf, [10, 90])
    a_cov = np.mean((tv >= tf + a_lo) & (tv <= tf + a_hi))
    m_lo, m_hi = np.percentile(cv / cf, [10, 90])
    m_cov = np.mean((tv >= tf * m_lo) & (tv <= tf * m_hi))
    print(f"\n{H} h ahead (calibration n={len(cf)}, test n={len(tf)}):")
    print(f"  fixed:      forecast {a_lo:+.0f} to {a_hi:+.0f} | test coverage {a_cov * 100:.0f}% | width {a_hi - a_lo:.0f}")
    print(f"  percentage: forecast x{m_lo:.2f} to x{m_hi:.2f} | test coverage {m_cov * 100:.0f}% | avg width {np.mean(tf * (m_hi - m_lo)):.0f}")