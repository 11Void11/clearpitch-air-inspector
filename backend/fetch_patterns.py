
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from logic import build_pattern_trailing, PATTERN_DAYS

KEY = os.environ.get("OPENAQ_KEY") or os.environ.get("OPENAQ_API_KEY")
if not KEY:
    raise RuntimeError("Set OPENAQ_KEY or OPENAQ_API_KEY before running.")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

RADIUS_M = 25000
HISTORY_DAYS = 45
MAX_SENSORS_PER_CITY = 20
MIN_COVERAGE_PCT = 75
MIN_PER_HOUR = 7
LIMIT = 1000

CITIES = {
    "Delhi NCR": (28.6139, 77.209),
    "Mumbai": (19.076, 72.8777),
    "Bengaluru": (12.9716, 77.5946),
    "Chennai": (13.0827, 80.2707),
    "Kolkata": (22.5726, 88.3639),
    "Lucknow": (26.8467, 80.9462),
}


def api(path, tries=4):
    """OpenAQ request with bounded retries."""
    for attempt in range(tries):
        try:
            request = urllib.request.Request(
                "https://api.openaq.org" + path,
                headers={
                    "X-API-Key": KEY,
                    "User-Agent": "clearpitch/0.3",
                    "Accept": "application/json",
                },
            )

            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)

        except urllib.error.HTTPError as error:
            if error.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                retry_after = error.headers.get("Retry-After")

                try:
                    delay = int(retry_after) if retry_after else 0
                except (TypeError, ValueError):
                    delay = 0

                time.sleep(min(delay or 2 ** (attempt + 2), 60))
                continue

            raise

        except (urllib.error.URLError, TimeoutError):
            if attempt < tries - 1:
                time.sleep(2 ** (attempt + 1))
                continue

            raise


def parse_datetime(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def fetch_city_sensors(city, lat, lon):
    query = urllib.parse.urlencode({
        "coordinates": f"{lat:.4f},{lon:.4f}",
        "radius": RADIUS_M,
        "parameters_id": 2,
        "limit": LIMIT,
    })

    locations = []

    for page in range(1, 4):
        batch = api(
            f"/v3/locations?{query}&page={page}"
        ).get("results", [])

        locations.extend(batch)

        if len(batch) < LIMIT:
            break

    sensors = {}

    for location in locations:
        last = location.get("datetimeLast")

        if not last or not last.get("utc"):
            continue

        try:
            last_seen = parse_datetime(last["utc"])
        except (TypeError, ValueError):
            continue

        coordinates = location.get("coordinates") or {}

        for sensor in location.get("sensors", []):
            if sensor.get("parameter", {}).get("id") != 2:
                continue

            sensor_id = sensor.get("id")

            if sensor_id is None:
                continue

            sensors[sensor_id] = {
                "sensor_id": sensor_id,
                "location_id": location["id"],
                "location_name": location.get("name", "Unknown"),
                "is_monitor": bool(location.get("isMonitor")),
                "last_seen": last_seen,
                "lat": coordinates.get("latitude"),
                "lon": coordinates.get("longitude"),
            }

    selected = sorted(
        sensors.values(),
        key=lambda item: (
            not item["is_monitor"],
            -item["last_seen"].timestamp(),
        ),
    )[:MAX_SENSORS_PER_CITY]

    print(
        f"{city}: {len(locations)} locations found, "
        f"{len(sensors)} PM2.5 sensors, "
        f"{len(selected)} selected"
    )

    return selected


def fetch_sensor_hours(sensor_id, start_utc, end_utc):
    query = urllib.parse.urlencode({
        "datetime_from": start_utc,
        "datetime_to": end_utc,
        "limit": LIMIT,
    })

    rows = []

    for page in range(1, 4):
        results = api(
            f"/v3/sensors/{sensor_id}/hours?{query}&page={page}"
        ).get("results", [])

        for item in results:
            value = item.get("value")
            period = item.get("period") or {}
            start = period.get("datetimeFrom") or {}
            coverage = item.get("coverage") or {}

            local_time = start.get("local")
            coverage_pct = coverage.get("percentCoverage")

            if value is None or not local_time:
                continue

            if (
                coverage_pct is not None
                and coverage_pct < MIN_COVERAGE_PCT
            ):
                continue

            try:
                timestamp = parse_datetime(local_time)
                value = float(value)
            except (TypeError, ValueError):
                continue

            if not (0 <= value <= 1500):
                continue

            rows.append((timestamp, value))

            if timestamp.hour in (0, 23):
                print(
                    f"    Midnight diagnostic sensor {sensor_id}: "
                    f"{timestamp.isoformat()} = {value}"
                )

        if len(results) < LIMIT:
            break

        time.sleep(0.5)

    return rows


def main():
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=HISTORY_DAYS)

    start_utc = start.isoformat()
    end_utc = now.isoformat()

    output = {
        "generated_utc": now.isoformat(),
        "pattern_days": PATTERN_DAYS,
        "history_days_requested": HISTORY_DAYS,
        "cities": {},
    }

    for city, (lat, lon) in CITIES.items():
        print(f"\nFetching {city}...")

        sensors = fetch_city_sensors(city, lat, lon)

        hourly = []
        successful_sensors = 0

        for index, sensor in enumerate(sensors, start=1):
            try:
                rows = fetch_sensor_hours(
                    sensor["sensor_id"],
                    start_utc,
                    end_utc,
                )

                hourly.extend(rows)

                if rows:
                    successful_sensors += 1

                print(
                    f"  Sensor {index}/{len(sensors)}: "
                    f"{sensor['sensor_id']} — "
                    f"{len(rows)} hourly records"
                )

            except Exception as error:
                print(
                    f"  Sensor {sensor['sensor_id']} failed: {error}"
                )

            time.sleep(1.1)

        hourly.sort(key=lambda item: item[0])

        if not hourly:
            output["cities"][city] = {
                "available": False,
                "reason": "No usable historical hourly readings",
                "pattern": None,
                "sensors_used": successful_sensors,
                "records": 0,
            }

            print(f"  {city}: NO PATTERN — no usable readings")
            continue

        latest_time = max(timestamp for timestamp, _ in hourly)

        # Diagnose observation counts in the trailing window.
        window_start = latest_time - timedelta(days=PATTERN_DAYS)

        hour_counts = {
            hour: 0
            for hour in range(24)
        }

        for timestamp, value in hourly:
            if window_start < timestamp <= latest_time:
                hour_counts[timestamp.hour] += 1

        failing_hours = {
            hour: count
            for hour, count in hour_counts.items()
            if count < MIN_PER_HOUR
        }

        print(
            f"  Trailing window: {window_start} to {latest_time}"
        )
        print(
            f"  Records in trailing window: "
            f"{sum(hour_counts.values())}"
        )
        print(f"  Hourly observation counts: {hour_counts}")
        print(
            f"  Hours below minimum of {MIN_PER_HOUR}: "
            f"{failing_hours}"
        )

        # Build the pattern before checking whether it is available.
        pattern = build_pattern_trailing(
            hourly,
            latest_time,
            days=PATTERN_DAYS,
            min_per_hour=MIN_PER_HOUR,
        )

        if pattern is None:
            output["cities"][city] = {
                "available": False,
                "reason": (
                    "Insufficient observations in the trailing "
                    f"{PATTERN_DAYS}-day window"
                ),
                "pattern": None,
                "latest_observation_local": latest_time.isoformat(),
                "sensors_used": successful_sensors,
                "records": len(hourly),
                "trailing_window_records": sum(hour_counts.values()),
                "hourly_counts": {
                    str(hour): count
                    for hour, count in hour_counts.items()
                },
                "failing_hours": {
                    str(hour): count
                    for hour, count in failing_hours.items()
                },
            }

            print(
                f"  {city}: NO PATTERN — "
                "insufficient hourly coverage"
            )
            continue

        output["cities"][city] = {
            "available": True,
            "pattern": {
                str(hour): round(value, 2)
                for hour, value in pattern.items()
            },
            "latest_observation_local": latest_time.isoformat(),
            "sensors_used": successful_sensors,
            "records": len(hourly),
            "trailing_window_records": sum(hour_counts.values()),
            "hourly_counts": {
                str(hour): count
                for hour, count in hour_counts.items()
            },
        }

        print(
            f"  {city}: PATTERN READY — "
            f"{successful_sensors} sensors, "
            f"{len(hourly)} records"
        )

    final_path = os.path.join(ROOT, "city_patterns.json")
    temporary_path = final_path + ".tmp"

    with open(temporary_path, "w", encoding="utf-8") as file:
        json.dump(
            output,
            file,
            indent=2,
            ensure_ascii=False,
        )

    os.replace(temporary_path, final_path)

    print("\nSaved:", final_path)

    for city, data in output["cities"].items():
        status = "READY" if data["available"] else "UNAVAILABLE"
        print(f"{city}: {status}")


if __name__ == "__main__":
    main()
