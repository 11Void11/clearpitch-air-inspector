import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

KEY = os.environ.get("OPENAQ_KEY") or os.environ.get("OPENAQ_API_KEY")
if not KEY:
    raise RuntimeError("Set OPENAQ_KEY or OPENAQ_API_KEY before running this script.")

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_AGE_H = 7 * 24


def api(path, tries=4):
    """OpenAQ request with bounded retries for rate limits and transient failures."""
    for attempt in range(tries):
        try:
            request = urllib.request.Request(
                "https://api.openaq.org" + path,
                headers={
                    "X-API-Key": KEY,
                    "User-Agent": "clearpitch/0.2",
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


def parse_utc(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def main():
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=MAX_AGE_H)

    # 1. Fetch Indian PM2.5 locations.
    locations = []
    for page in range(1, 5):
        batch = api(
            f"/v3/locations?countries_id=9&parameters_id=2&limit=1000&page={page}"
        ).get("results", [])
        locations.extend(batch)
        if len(batch) < 1000:
            break

    sensor_map = {}
    for location in locations:
        coordinates = location.get("coordinates") or {}
        if (
            coordinates.get("latitude") is None
            or coordinates.get("longitude") is None
        ):
            continue

        last = location.get("datetimeLast")
        if not last or parse_utc(last["utc"]) < cutoff:
            continue

        sensor_id = next(
            (
                sensor["id"]
                for sensor in location.get("sensors", [])
                if sensor.get("parameter", {}).get("id") == 2
            ),
            None,
        )
        if sensor_id is None:
            continue

        sensor_map[sensor_id] = {
            "id": location["id"],
            "name": location["name"],
            "lat": coordinates["latitude"],
            "lon": coordinates["longitude"],
            "is_monitor": bool(location.get("isMonitor")),
            "provider": (location.get("provider") or {}).get("name", "OpenAQ"),
        }

    # 2. Bulk latest values. Stop when all expected sensor IDs are found.
    stations = []
    seen_ids = set()
    remaining = set(sensor_map)

    def add_station(station, measurement):
        datetime_string = (measurement.get("datetime") or {}).get("utc")
        value = measurement.get("value")

        if (
            station["id"] in seen_ids
            or not datetime_string
            or value is None
            or not (0 <= value <= 1500)
        ):
            return

        measured_at = parse_utc(datetime_string)
        if measured_at < cutoff or measured_at > now + timedelta(hours=1):
            return

        seen_ids.add(station["id"])
        stations.append({
            **station,
            "time_utc": datetime_string,
            "pm25": float(value),
        })

    for page in range(1, 40):
        results = api(
            f"/v3/parameters/2/latest?limit=1000&page={page}"
        ).get("results", [])

        if not results:
            break

        for measurement in results:
            sensor_id = measurement.get("sensorsId")
            station = sensor_map.get(sensor_id)
            if station:
                remaining.discard(sensor_id)
                add_station(station, measurement)

        if not remaining:
            break

        time.sleep(0.4)

    # 3. Fetch a bounded number of remaining sensors individually.
    # The delay keeps this fallback below roughly 60 calls/minute.
    for sensor_id in list(remaining)[:40]:
        station = sensor_map[sensor_id]
        results = api(
            f"/v3/locations/{station['id']}/latest"
        ).get("results", [])

        for measurement in results:
            if measurement.get("sensorsId") == sensor_id:
                add_station(station, measurement)

        time.sleep(1.1)

    # 4. Atomic write: a failed write won't replace the previous snapshot.
    snapshot = {
        "fetched_utc": now.isoformat(),
        "center": [22.5, 79.0],
        "stations": stations,
        "sensors_expected": len(sensor_map),
        "sensors_matched": len(stations),
    }

    temporary_path = os.path.join(HERE, "snapshot.json.tmp")
    final_path = os.path.join(HERE, "..", "snapshot.json")

    with open(temporary_path, "w", encoding="utf-8") as file:
        json.dump(snapshot, file, ensure_ascii=False)

    os.replace(temporary_path, final_path)

    expected = len(sensor_map)
    matched = len(stations)
    percentage = (matched / expected * 100) if expected else 0.0

    print(
        f"India locations: {len(locations)} | "
        f"active PM2.5 sensors expected: {expected}"
    )
    print(
        f"Sensors matched: {matched}/{expected} ({percentage:.1f}%)"
    )
    print(
        "reference monitors:", sum(1 for station in stations if station["is_monitor"]),
        "| other sensors:", sum(1 for station in stations if not station["is_monitor"])
    )
    print("Snapshot saved:", final_path)


if __name__ == "__main__":
    main()
