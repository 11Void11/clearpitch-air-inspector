
import csv
import json
import os
import sys
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from logic import *

IST = timezone(timedelta(hours=5, minutes=30))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAX_SILENT_MIN = 7 * 1440


def path(name):
    return os.path.join(ROOT, name)


# Load historical PM2.5 data
with open(path("history_pm25.csv"), encoding="utf-8") as f:
    hourly = [
        (
            datetime.fromisoformat(r["start_local"]).replace(tzinfo=None),
            float(r["pm25"])
        )
        for r in csv.DictReader(f)
    ]

_latest = max(t for t, _ in hourly)
PATTERN = build_pattern_trailing(hourly, _latest) or build_pattern(hourly)

# Load forecast calibration
CAL = load_calibration(path("calibration.json"))

# Load station snapshot
with open(path("snapshot.json"), encoding="utf-8") as f:
    SNAP = json.load(f)


# Use the real system clock by default.
# Set CLEARPITCH_DEV=1 only when you intentionally want the snapshot timestamp.
DEV_SNAPSHOT = os.environ.get("CLEARPITCH_DEV", "0") == "1"

SNAP_TIME = datetime.fromisoformat(
    SNAP["fetched_utc"]
).astimezone(IST)

STATIONS = SNAP["stations"]

for s in STATIONS:
    s["t"] = datetime.fromisoformat(
        s["time_utc"].replace("Z", "+00:00")
    )


def now_ist():
    return SNAP_TIME if DEV_SNAPSHOT else datetime.now(IST)


def refresh_ages():
    now = now_ist()

    for s in STATIONS:
        s["age_min"] = (
            now - s["t"]
        ).total_seconds() / 60

    return now


def freshness_state(age_min):
    return (
        "Live" if age_min < 120
        else "Delayed" if age_min <= 1440
        else "Stale"
    )


def assess(lat, lon):
    now = refresh_ages()

    # Keep only stations with observations younger than seven days.
    pool = [
        s for s in STATIONS
        if s["age_min"] < MAX_SILENT_MIN
    ]

    if not pool:
        return {"error": "no stations available"}

    # Prefer readings no older than 24 hours. If none are available,
    # fall back to the seven-day pool rather than returning no estimate.
    usable = [s for s in pool if s["age_min"] <= USABLE_MAX_AGE_MIN] or pool

    # Build the grid from exactly the same pool used by the estimator.
    eligible_grid = build_spatial_grid(usable)

    info = estimate_now(
        lat,
        lon,
        usable,
        grid=eligible_grid
    )

    if info is None:
        return {"error": "no stations available"}

    validated = in_validated_region(lat, lon)

    if validated:
        cur, basis = current_estimate(info, PATTERN, now)
    else:
        cur, basis = info["pm25"], "last reported readings (no regional daily pattern yet)"

    aqi, cat = pm25_aqi(cur)
    cov = coverage_label(info)

    if basis == "live":
        now_lo, now_hi = nowcast_range(cur, cov)
    else:
        now_lo, now_hi = forecast_range(CAL, cur, 3, cov)

    validated = in_validated_region(lat, lon)

    result = {
        "forecast_validated": validated,
        "location": {
            "lat": lat,
            "lon": lon
        },

        "as_of": now.isoformat(),

        "now": {
            "pm25": round(cur),
            "pm25_range": [now_lo, now_hi],
            "aqi": aqi,
            "aqi_label": "PM2.5 AQI (CPCB scale)",
            "category": cat,
            "verdict": verdict(cur),
            "basis": basis,
        },

        "coverage": {
            "label": cov,
            "live_within_5km": info["within_5km"],
            "nearest_km": round(info["nearest_km"], 1),
            "median_age_min": round(info["median_age_min"]),
        },

        "stations": [
            {
                "name": s["name"],
                "distance_km": round(d, 1),
                "pm25": round(s["pm25"], 1),
                "age_min": round(s["age_min"]),
                "state": freshness_state(s["age_min"]),
                "is_monitor": s["is_monitor"],
            }
            for d, s in info["near"]
        ],
    }

    # Generate hourly forecast
    fc = hourly_forecast(info, PATTERN, now)

    reading_time = now - timedelta(
        minutes=info["median_age_min"]
    )

    eligible_fc = [
        (t, value)
        for t, value in fc
        if (t - reading_time).total_seconds() / 3600 <= 24
    ]

    slot = best_slot(eligible_fc) if validated else None

    if slot:
        t0, avg = slot

        reading_time = now - timedelta(
            minutes=info["median_age_min"]
        )

        horizon = max(
            1.0,
            (t0 - reading_time).total_seconds() / 3600
        )

        probs = category_probs(
            CAL, avg, horizon
        )

        fc_lo, fc_hi = forecast_range(
            CAL, avg, horizon, cov
        )

        slot_verdict = decide(probs, cov)
        if not validated and slot_verdict == "Go":
            slot_verdict = "Caution"

        result["best_slot"] = {
            "start": t0.isoformat(),

            "end": (
                t0 + timedelta(hours=WINDOW_H)
            ).isoformat(),

            "forecast_pm25": round(avg),

            "forecast_range": [
                fc_lo,
                fc_hi
            ],

            "horizon_h": round(horizon),

            "chances": {
                k: round(v * 100)
                for k, v in probs.items()
            },

            "verdict": slot_verdict,
            "note": (
                None if validated
                else "Daily pattern validated for Delhi NCR only; treat this window as indicative."
            ),

            "playability": check_playability_guard(
                lat,
                lon,
                t0.isoformat()
            ),
        }

        result["hourly"] = [
            {
                "time": t.isoformat(),
                "pm25": round(v)
            }
            for t, v in fc
            if PRACTICE_START <= t.hour < PRACTICE_END
        ]

    return result


RANK = {"Go": 0, "Caution": 1, "Avoid": 2}
TRUST_CAP = {"Good": 100, "Limited": 69, "Poor": 39}


def _pick_key(item):
    best = item["best_slot"]
    pm = best.get("forecast_pm25", 999)
    return (
        RANK.get(best.get("verdict", "Avoid"), 2),
        1 if item["coverage"]["label"] == "Poor" else 0,
        pm // 10,
        -item["trust_score"],
        pm,
    )



def compare_grounds(grounds):
    grounds = grounds[:4]

    with ThreadPoolExecutor(max_workers=4) as executor:
        results = list(
            executor.map(
                lambda g: assess(float(g["lat"]), float(g["lon"])),
                grounds
            )
        )

    items = []

    for ground, res in zip(grounds, results):
        if "error" in res:
            continue

        cov = res["coverage"]
        trust = (
            100
            - min(45, cov["nearest_km"] * 3.5)
            - min(45, (cov["median_age_min"] / 60.0) * 6.0)
        )
        trust = min(trust, TRUST_CAP.get(cov["label"], 39))

        items.append({
            "name": ground.get("name", "Ground"),
            "lat": float(ground["lat"]),
            "lon": float(ground["lon"]),
            "now": res["now"],
            "coverage": cov,
            "forecast_validated": res.get("forecast_validated") is True,
            "best_slot": res.get("best_slot") or {},
            "trust_score": max(10, round(trust)),
            "recommended": False,
            "reason": "",
        })

    # Only grounds with a validated forecast slot can be ranked or recommended.
    ranked = [
        item for item in items
        if item["forecast_validated"] and item["best_slot"]
    ]

    for item in items:
        if item["forecast_validated"] and item["best_slot"]:
            continue

        if item["forecast_validated"]:
            item["reason"] = (
                "No practice slot available in the current forecast window."
            )
        else:
            item["reason"] = (
                "Current readings only. No daily pattern or forecast is "
                "available for this location yet."
            )

    if ranked:
        ordered = sorted(ranked, key=_pick_key)
        winner = ordered[0]
        winner["recommended"] = True

        winner_slot = winner["best_slot"]
        winner_pm = winner_slot.get("forecast_pm25", 0)
        winner_cov = winner["coverage"]

        if len(ordered) > 1:
            next_item = ordered[1]
            next_pm = next_item["best_slot"].get("forecast_pm25", 999)
            same_verdict = (
                winner_slot.get("verdict")
                == next_item["best_slot"].get("verdict")
            )
        else:
            next_item, next_pm, same_verdict = None, 999, False

        if next_item and same_verdict and abs(next_pm - winner_pm) < 10:
            winner["reason"] = (
                f"Within 10 µg/m³ of {next_item['name']}; chosen for stronger "
                f"sensor coverage ({winner_cov['nearest_km']} km, "
                f"{round(winner_cov['median_age_min'])} min old)."
            )
        else:
            winner["reason"] = (
                f"Lowest forecast PM2.5 (about {winner_pm} µg/m³) with "
                f"{winner_cov['label'].lower()} sensor coverage "
                f"({winner_cov['nearest_km']} km, "
                f"{round(winner_cov['median_age_min'])} min old)."
            )

        for item in ordered[1:]:
            rng = item["best_slot"].get("forecast_range", [0, 0])
            if (
                item["coverage"]["label"] != "Good"
                and item["coverage"]["nearest_km"] > 5
            ):
                item["reason"] = (
                    f"Higher uncertainty ({rng[0]}–{rng[1]} µg/m³) — "
                    f"nearest sensor is {item['coverage']['nearest_km']} km away."
                )
            else:
                item["reason"] = (
                    f"Higher expected smog ({rng[0]}–{rng[1]} µg/m³) "
                    f"during practice hours."
                )

    return {
        "as_of": now_ist().isoformat(),
        "grounds": items
    }



def station_list():
    refresh_ages()

    out = []

    for s in STATIONS:
        if s["age_min"] >= MAX_SILENT_MIN:
            continue

        aqi, cat = pm25_aqi(s["pm25"])

        out.append({
            "name": s["name"],
            "lat": s["lat"],
            "lon": s["lon"],
            "pm25": round(s["pm25"], 1),
            "aqi": aqi,
            "category": cat,
            "age_min": round(s["age_min"]),
            "state": freshness_state(s["age_min"]),
        })

    return out


# Sliding-window per-IP rate limiter
RATE_WINDOW_SEC = 15
RATE_MAX_REQ = 30

_IP_HITS = defaultdict(deque)


def check_rate_limit(client_ip):
    now_ts = time.monotonic()

    q = _IP_HITS[client_ip]

    while q and now_ts - q[0] > RATE_WINDOW_SEC:
        q.popleft()

    if len(q) >= RATE_MAX_REQ:
        retry_after = max(
            1,
            int(RATE_WINDOW_SEC - (now_ts - q[0])) + 1
        )

        return False, retry_after

    q.append(now_ts)

    return True, 0


class Handler(BaseHTTPRequestHandler):

    def _send(self, code, payload):
        body = json.dumps(payload).encode()

        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header(
            "Access-Control-Allow-Methods",
            "GET, POST, OPTIONS"
        )
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type"
        )
        self.send_header("Content-Length", str(len(body)))

        self.end_headers()
        self.wfile.write(body)

    def _send_html(self):
        with open(
            os.path.join(ROOT, "frontend", "index.html"),
            "rb"
        ) as fh:
            body = fh.read()

        self.send_response(200)
        self.send_header(
            "Content-Type",
            "text/html; charset=utf-8"
        )
        self.send_header("Content-Length", str(len(body)))

        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(200, {"ok": True})


    def do_GET(self):
        if not self._enforce_rate_limit():
            return

        u = urlparse(self.path)
        q = parse_qs(u.query)

        if u.path in ("/", "/index.html"):
            return self._send_html()

        if u.path == "/api/health":
            now = refresh_ages()
            states = {}

            for s in STATIONS:
                k = freshness_state(s["age_min"])
                states[k] = states.get(k, 0) + 1

            return self._send(200, {
                "ok": True,
                "stations": len(STATIONS),
                "as_of": now.isoformat(),
                "clock": "snapshot" if DEV_SNAPSHOT else "live",
                "snapshot_fetched_utc": SNAP["fetched_utc"],
                "newest_reading_age_min": round(
                    min(s["age_min"] for s in STATIONS)
                ),
                "by_state": states
            })

        if u.path == "/api/stations":
            return self._send(200, station_list())

        if u.path == "/api/assess":
            try:
                lat = float(q["lat"][0])
                lon = float(q["lon"][0])

                assert 6 <= lat <= 38 and 68 <= lon <= 98

            except Exception:
                return self._send(
                    400,
                    {
                        "error": (
                            "need lat and lon inside India, "
                            "e.g. ?lat=28.61&lon=77.20"
                        )
                    }
                )

            return self._send(
                200,
                assess(lat, lon)
            )

        return self._send(
            404,
            {"error": "not found"}
        )


    def do_POST(self):
        if not self._enforce_rate_limit():
            return

        u = urlparse(self.path)

        if u.path == "/api/compare":
            try:
                length = int(
                    self.headers.get("Content-Length", 0)
                )

                body = json.loads(
                    self.rfile.read(length).decode() or "{}"
                )

                return self._send(
                    200,
                    compare_grounds(body.get("grounds", []))
                )

            except Exception as e:
                return self._send(
                    400,
                    {"error": f"invalid request: {e}"}
                )

        return self._send(
            404,
            {"error": "not found"}
        )

    def _enforce_rate_limit(self):
        ip = self.client_address[0]

        allowed, retry_after = check_rate_limit(ip)

        if not allowed:
            body = json.dumps({
                "error": (
                    "Too many pitch checks. "
                    "Please wait before trying again."
                ),
                "retry_after": retry_after,
            }).encode()

            self.send_response(429)
            self.send_header("Content-Type", "application/json")
            self.send_header("Retry-After", str(retry_after))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))

            self.end_headers()
            self.wfile.write(body)

            return False

        return True


if __name__ == "__main__":

    mode = (
        "DEV: snapshot clock"
        if DEV_SNAPSHOT
        else "live clock"
    )

    print(
        f"ClearPitch API listening on http://0.0.0.0:8000 "
        f"({mode}, now = {now_ist().isoformat()})"
    )

    ThreadingHTTPServer(
        ("0.0.0.0", 8000),
        Handler
    ).serve_forever()
