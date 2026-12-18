import csv, json, urllib.request
from datetime import datetime, timedelta
from statistics import median
import numpy as np

URL = ("https://air-quality-api.open-meteo.com/v1/air-quality"
       "?latitude=28.563262&longitude=77.186937&hourly=pm2_5"
       "&past_days=60&forecast_days=1&timezone=Asia%2FKolkata")
req = urllib.request.Request(URL, headers={"User-Agent": "clearpitch/0.1"})
with urllib.request.urlopen(req) as r:
    d = json.load(r)
cams = {datetime.fromisoformat(t): v
        for t, v in zip(d["hourly"]["time"], d["hourly"]["pm2_5"]) if v is not None}

obs = {}
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        obs[datetime.fromisoformat(r["start_local"]).replace(tzinfo=None)] = float(r["pm25"])

common = sorted(t for t in obs if t in cams)
print("overlapping hours:", len(common))
o = np.array([obs[t] for t in common])
c = np.array([cams[t] for t in common])
print(f"correlation: {np.corrcoef(o, c)[0, 1]:.2f}")
print(f"mean observed {o.mean():.0f} | mean CAMS {c.mean():.0f}")
print(f"CAMS raw average error: {np.abs(c - o).mean():.1f}")

cut = common[-1] - timedelta(days=14)
train = [t for t in common if t < cut]
test = [t for t in common if t >= cut]
pattern = {h: median([obs[t] for t in train if t.hour == h]) for h in range(24)}

def X(ts):
    return np.array([[pattern[t.hour], cams[t], 1.0] for t in ts])

coef, *_ = np.linalg.lstsq(X(train), np.array([obs[t] for t in train]), rcond=None)
y = np.array([obs[t] for t in test])
print(f"\nTest (last 14 days, {len(test)} hours):")
print(f"  pattern only:    {np.abs(X(test)[:, 0] - y).mean():.1f}")
print(f"  pattern + CAMS:  {np.abs(X(test) @ coef - y).mean():.1f}")
print("  fitted weights (pattern, cams, constant):", np.round(coef, 2))