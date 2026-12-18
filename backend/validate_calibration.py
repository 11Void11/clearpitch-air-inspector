"""validate_calibration.py - chronological validation of ClearPitch's temporal 80% ranges.

PRE-REGISTERED SETTINGS (change only BEFORE looking at results, then commit the change):
  PATTERN_DAYS 21 (in logic.py) | CAL_DAYS 21 | TEST_DAYS 7 | horizons 3/6/12/24 h
  practice hours only (6 AM to 7 PM) | claim rule: coverage >= 75% AND 95% CI upper bound >= 80%

Every forecast uses only data available at its origin (trailing pattern, no look-ahead).
Calibration quantiles come only from the CAL_DAYS before each test window. Test data never
feeds back into any setting.

Modes
  python validate_calibration.py                        development: rolling 7-day folds (NOT a claim)
  python validate_calibration.py --freeze 2026-12-18    final holdout: only days from that date on
  python validate_calibration.py --write-calibration    refit calibration.json on the latest 21 days
  add --all-hours to include night hours
"""
import argparse
import csv
import json
import math
import os
import random
import sys
from datetime import datetime, timedelta
from statistics import median

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from logic import (PATTERN_DAYS, PRACTICE_END, PRACTICE_START,  # noqa: E402
                   build_pattern_trailing, forecast_range, pattern_forecast)

CSV_FILE = os.path.join(HERE, "..", "history_pm25.csv")
CAL_FILE = os.path.join(HERE, "calibration.json")
REPORT_FILE = os.path.join(HERE, "validation_report.json")

HORIZONS = (3, 6, 12, 24)
CAL_DAYS, TEST_DAYS = 21, 7
OUT_PCTS = (5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95)
NOMINAL, PASS_POINT_MIN, MIN_HOLDOUT_DAYS = 80.0, 75.0, 3


def load_rows():
    rows = []
    with open(CSV_FILE, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            rows.append((datetime.fromisoformat(r["start_local"]).replace(tzinfo=None), float(r["pm25"])))
    rows.sort()
    if len(rows) < 24 * (PATTERN_DAYS + CAL_DAYS + TEST_DAYS):
        print("Warning: little history; folds may be empty.")
    return rows


def quantiles(values, ps):
    v = sorted(values)
    out = []
    for p in ps:
        pos = (len(v) - 1) * p / 100
        lo, hi = math.floor(pos), math.ceil(pos)
        out.append(v[lo] if lo == hi else v[lo] + (v[hi] - v[lo]) * (pos - lo))
    return out


_PATTERNS = {}


def pattern_at(rows, origin):
    if origin not in _PATTERNS:
        _PATTERNS[origin] = build_pattern_trailing(rows, origin)
    return _PATTERNS[origin]


def pairs_for(rows, obs, horizon, t_from, t_to, practice_only):
    """Forecast every target in [t_from, t_to) from data available at origin = target - horizon."""
    out = []
    for target, y in rows:
        if not (t_from <= target < t_to):
            continue
        if practice_only and not (PRACTICE_START <= target.hour < PRACTICE_END):
            continue
        origin = target - timedelta(hours=horizon)
        if origin not in obs:
            continue
        pattern = pattern_at(rows, origin)
        if pattern is None:
            continue
        out.append({"target": target, "observed": y,
                    "forecast": pattern_forecast(pattern, origin, obs[origin], target)})
    return out


def evaluate_fold(rows, obs, test_start, test_end, practice_only):
    out = {}
    cal_from = test_start - timedelta(days=CAL_DAYS)
    for H in HORIZONS:
        cal_pairs = pairs_for(rows, obs, H, cal_from, test_start, practice_only)
        test_pairs = pairs_for(rows, obs, H, test_start, test_end, practice_only)
        if len(cal_pairs) < 100 or len(test_pairs) < 20:
            continue
        cal_ratios = [p["observed"] / p["forecast"] for p in cal_pairs]
        cal = {"horizons": [H], "percentiles": list(OUT_PCTS),
               "ratios": {str(H): quantiles(cal_ratios, OUT_PCTS)}}
        recs = []
        for p in test_pairs:
            lo, hi = forecast_range(cal, p["forecast"], H, "Good")   # the production function
            recs.append((
                p["target"].date(),
                lo <= p["observed"] <= hi,
                p["observed"] < lo,
                p["observed"] > hi,
                hi - lo
            ))
        out[H] = {"recs": recs, "cal_median": median(cal_ratios),
                  "test_median": median(p["observed"] / p["forecast"] for p in test_pairs)}
    return out


def bootstrap_ci(day_flags, b=2000, seed=42):
    """95% interval, resampling whole days (hourly errors within a day are not independent)."""
    by_day = {}
    for day, flag in day_flags:
        by_day.setdefault(day, []).append(flag)
    days, rng, stats = list(by_day), random.Random(seed), []
    for _ in range(b):
        hits = n = 0
        for _ in days:
            d = by_day[rng.choice(days)]
            hits += sum(d)
            n += len(d)
        stats.append(hits / n * 100)
    stats.sort()
    return stats[int(0.025 * b)], stats[int(0.975 * b)]


def report(label, fold_results, final, meta):
    pooled = {H: {"recs": [], "cal": [], "test": []} for H in HORIZONS}
    for fr in fold_results:
        for H, r in fr.items():
            pooled[H]["recs"] += r["recs"]
            pooled[H]["cal"].append(r["cal_median"])
            pooled[H]["test"].append(r["test_median"])
    print("\n" + "=" * 78)
    print(label)
    print("=" * 78)
    print(f"{'h':>3} {'n':>5} {'days':>4} {'coverage':>9} {'95% CI':>13} {'below':>6} {'above':>6}"
          f" {'median ratio cal->test':>24}  rule")
    summary, all_pass = {}, True
    for H in HORIZONS:
        recs = pooled[H]["recs"]
        if not recs:
            print(f"{H:>3}  insufficient data")
            all_pass = False
            continue
        n, days = len(recs), len({r[0] for r in recs})
        cov = sum(r[1] for r in recs) / n * 100
        ci_lo, ci_hi = bootstrap_ci([(r[0], r[1]) for r in recs])
        below, above = sum(r[2] for r in recs) / n * 100, sum(r[3] for r in recs) / n * 100
        cm, tm = median(pooled[H]["cal"]), median(pooled[H]["test"])
        width = sum(r[4] for r in recs) / n
        ok = cov >= PASS_POINT_MIN and ci_hi >= NOMINAL
        all_pass &= ok
        print(f"{H:>3} {n:>5} {days:>4} {cov:>8.1f}% {ci_lo:>5.1f}-{ci_hi:<5.1f}% {below:>5.1f}% {above:>5.1f}%"
        f" {cm:>10.2f} -> {tm:<8.2f}  {'meets' if ok else 'does NOT mee      t'}"
        f" width {width:.0f}")
        summary[str(H)] = {"n": n, "days": days, "coverage_pct": round(cov, 1),
                   "ci95_pct": [round(ci_lo, 1), round(ci_hi, 1)],
                   "below_pct": round(below, 1), "above_pct": round(above, 1),
                   "median_ratio_cal": round(cm, 3), "median_ratio_test": round(tm, 3),
                   "mean_width_ugm3": round(width), "meets_rule": ok}
    print("\nHow to read: misses mostly below -> level shift (observed lower than forecast); mostly one side")
    print("with a changed median ratio -> bias, not spread; balanced misses -> spread too narrow.")
    if final:
        print("\nFINAL: " + ("rule met on every horizon." if all_pass else
              "rule NOT met. Report the measured coverage above; do not claim 80%."))
    else:
        print("\nDEVELOPMENT result: diagnostic only. It is not a claim and must not be used to tune on a holdout.")
    with open(REPORT_FILE, "w", encoding="utf-8") as f:
        json.dump({"label": label, "final": final, "rule": f"coverage>={PASS_POINT_MIN} and ci_hi>={NOMINAL}",
                   "meta": meta, "results": summary}, f, indent=2)
    print(f"Report saved: {REPORT_FILE}")


def write_calibration(rows, obs, practice_only):
    end = rows[-1][0] + timedelta(hours=1)
    ratios = {}
    for H in HORIZONS:
        pairs = pairs_for(rows, obs, H, end - timedelta(days=CAL_DAYS), end, practice_only)
        if len(pairs) < 100:
            sys.exit(f"Not enough data to calibrate {H} h.")
        ratios[str(H)] = quantiles([p["observed"] / p["forecast"] for p in pairs], OUT_PCTS)
    with open(CAL_FILE, "w", encoding="utf-8") as f:
        json.dump({"horizons": list(HORIZONS), "percentiles": list(OUT_PCTS), "ratios": ratios,
                   "meta": {"fitted_through": end.isoformat(), "cal_days": CAL_DAYS,
                            "pattern_days": PATTERN_DAYS, "practice_hours_only": practice_only}}, f, indent=2)
    print(f"Wrote {CAL_FILE} (fit on the last {CAL_DAYS} days).")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--freeze", help="YYYY-MM-DD: final holdout starts here")
    ap.add_argument("--all-hours", action="store_true")
    ap.add_argument("--write-calibration", action="store_true")
    a = ap.parse_args()
    practice_only = not a.all_hours
    rows = load_rows()
    obs = dict(rows)
    last_end = rows[-1][0] + timedelta(hours=1)
    meta = {"first_obs": rows[0][0].isoformat(), "last_obs": rows[-1][0].isoformat(),
            "practice_hours_only": practice_only, "cal_days": CAL_DAYS, "test_days": TEST_DAYS,
            "pattern_days": PATTERN_DAYS}

    if a.write_calibration:
        return write_calibration(rows, obs, practice_only)

    if a.freeze:
        start = datetime.fromisoformat(a.freeze)
        if (last_end - start).days < MIN_HOLDOUT_DAYS:
            sys.exit(f"Need at least {MIN_HOLDOUT_DAYS} full days after {a.freeze}; data ends {rows[-1][0]}.")
        meta["freeze"] = a.freeze
        return report(f"FINAL HOLDOUT from {a.freeze} (calibrated on the {CAL_DAYS} days before)",
                      [evaluate_fold(rows, obs, start, last_end, practice_only)], True, meta)

    t = rows[0][0] + timedelta(days=PATTERN_DAYS + 1 + CAL_DAYS)
    folds = []
    while t + timedelta(days=TEST_DAYS) <= last_end:
        folds.append((t, t + timedelta(days=TEST_DAYS)))
        t += timedelta(days=TEST_DAYS)
    if not folds:
        sys.exit("Not enough history for even one fold.")
    print("Folds:", ", ".join(f"{s.date()}..{e.date()}" for s, e in folds))
    report(f"DEVELOPMENT rolling-origin, {len(folds)} folds", [evaluate_fold(rows, obs, s, e, practice_only)
           for s, e in folds], False, meta)


if __name__ == "__main__":
    main()