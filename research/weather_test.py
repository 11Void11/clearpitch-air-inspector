import csv, json, urllib.request
import numpy as np
from datetime import datetime, timedelta
from statistics import median
from sklearn.linear_model import Ridge

H = 24
HALF_LIFE_H = 6
URL = ("https://api.open-meteo.com/v1/forecast?latitude=28.563262&longitude=77.186937"
       "&hourly=wind_speed_10m,temperature_2m,relative_humidity_2m"
       "&past_days=60&forecast_days=1&timezone=Asia%2FKolkata")
req = urllib.request.Request(URL, headers={"User-Agent": "clearpitch/0.1"})
with urllib.request.urlopen(req) as r:
    w = json.load(r)["hourly"]
wx = {datetime.fromisoformat(t): (a, b, c)
      for t, a, b, c in zip(w["time"], w["wind_speed_10m"], w["temperature_2m"], w["relative_humidity_2m"])
      if None not in (a, b, c)}

rows = []
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        rows.append((datetime.fromisoformat(r["start_local"]).replace(tzinfo=None), float(r["pm25"])))
rows.sort()
obs = dict(rows)
cut = rows[-1][0] - timedelta(days=14)
pattern = {h: median([v for t, v in rows if t < cut and t.hour == h]) for h in range(24)}

def feats(t):
    t0 = t - timedelta(hours=H)
    if t not in obs or t0 not in obs or t not in wx:
        return None
    prev = [t0 - timedelta(hours=k) for k in range(24)]
    got = [x for x in prev if x in obs]
    if len(got) < 18:
        return None
    anom = np.mean([obs[x] - pattern[x.hour] for x in got])      # yesterday's mood
    ws, tp, rh = wx[t]
    base = pattern[t.hour] + (0.5 ** (H / HALF_LIFE_H)) * (obs[t0] - pattern[t0.hour])
    return {"pat": pattern[t.hour], "anom": anom, "wind": ws, "temp": tp, "rh": rh, "base": base}

tr = [(feats(t), obs[t]) for t, _ in rows if t < cut]
te = [(feats(t), obs[t]) for t, _ in rows if t >= cut]
tr = [(f, y) for f, y in tr if f]
te = [(f, y) for f, y in te if f]
print(f"train n={len(tr)} | test n={len(te)} (24 h ahead, test = last 14 days)")

def mae_fitted(names):
    Xtr = np.array([[f[n] for n in names] for f, _ in tr])
    Xte = np.array([[f[n] for n in names] for f, _ in te])
    mu, sd = Xtr.mean(0), Xtr.std(0) + 1e-9
    model = Ridge(alpha=10).fit((Xtr - mu) / sd, [y for _, y in tr])
    pred = model.predict((Xte - mu) / sd)
    return np.mean(np.abs(pred - np.array([y for _, y in te]))), model.coef_

yte = np.array([y for _, y in te])
print(f"pattern only:                         {np.mean(np.abs(np.array([f['pat'] for f, _ in te]) - yte)):.1f}")
print(f"pattern + fading offset:              {np.mean(np.abs(np.array([f['base'] for f, _ in te]) - yte)):.1f}")
m1, _ = mae_fitted(["pat", "anom"])
print(f"fitted: pattern + yesterday's mood:   {m1:.1f}")
names = ["pat", "anom", "wind", "temp", "rh"]
m2, coef = mae_fitted(names)
print(f"fitted: + wind, temperature, humidity: {m2:.1f}")
print("standardized weights:", dict(zip(names, np.round(coef, 1))))