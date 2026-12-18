import csv
import numpy as np
from datetime import datetime, timedelta
from statistics import median
from sklearn.linear_model import Ridge
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error

H = 3
rows = []
with open("history_pm25.csv") as f:
    for r in csv.DictReader(f):
        rows.append({"t": datetime.fromisoformat(r["start_local"]), "v": float(r["pm25"])})
rows.sort(key=lambda r: r["t"])
by_time = {r["t"]: r["v"] for r in rows}

cut = rows[-1]["t"] - timedelta(days=14)
train_rows = [r for r in rows if r["t"] < cut]
pattern = {h: median([r["v"] for r in train_rows if r["t"].hour == h]) for h in range(24)}

def features(t_target):
    t0 = t_target - timedelta(hours=H)
    need = [t0 - timedelta(hours=i) for i in range(4)]
    if any(t not in by_time for t in need):
        return None
    last, l1, l2, l3 = (by_time[t] for t in need)
    p0, p = pattern[t0.hour], pattern[t_target.hour]
    hr = t_target.hour
    return [last, l1, l2, l3, p0, p, last - p0, p + (last - p0),
            np.sin(2 * np.pi * hr / 24), np.cos(2 * np.pi * hr / 24)]

def build(subset):
    X, y = [], []
    for r in subset:
        f = features(r["t"])
        if f is not None:
            X.append(f)
            y.append(r["v"])
    return np.array(X), np.array(y)

Xtr, ytr = build([r for r in rows if r["t"] < cut])
Xte, yte = build([r for r in rows if r["t"] >= cut])
print("train rows:", len(ytr), "| test rows:", len(yte))

print("baseline (pattern + offset):", round(mean_absolute_error(yte, Xte[:, 7]), 1))
ridge = Ridge(alpha=10).fit(Xtr, ytr)
print("Ridge:", round(mean_absolute_error(yte, ridge.predict(Xte)), 1))
gbm = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, max_depth=3, random_state=0).fit(Xtr, ytr)
print("Gradient boosting:", round(mean_absolute_error(yte, gbm.predict(Xte)), 1))