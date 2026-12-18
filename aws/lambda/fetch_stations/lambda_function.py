import json
import math
import os
import random
import time
import urllib.error
import urllib.request
import uuid

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import boto3


REGION = os.environ.get("AWS_REGION", "ap-southeast-2")
TABLE_STATIONS = os.environ["TABLE_STATIONS"]
TABLE_META = os.environ["TABLE_META"]
SSM_PARAMETER = os.environ.get(
    "OPENAQ_SSM_PARAMETER",
    "/clearpitch/openaq/api-key",
)

MAX_AGE_HOURS = int(os.environ.get("MAX_AGE_HOURS", "168"))
MIN_STATIONS = int(os.environ.get("MIN_STATIONS", "100"))
MIN_MATCH_RATE = float(os.environ.get("MIN_MATCH_RATE", "0.50"))
MAX_FALLBACK_SENSORS = int(
    os.environ.get("MAX_FALLBACK_SENSORS", "40")
)

dynamodb = boto3.resource("dynamodb", region_name=REGION)
ssm = boto3.client("ssm", region_name=REGION)

stations_table = dynamodb.Table(TABLE_STATIONS)
meta_table = dynamodb.Table(TABLE_META)


def get_api_key():
    response = ssm.get_parameter(
        Name=SSM_PARAMETER,
        WithDecryption=True,
    )
    return response["Parameter"]["Value"]


def parse_utc(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)

    return parsed.astimezone(timezone.utc)


def api(path, key, context, tries=4):
    url = "https://api.openaq.org" + path

    for attempt in range(tries):
        if context.get_remaining_time_in_millis() < 35000:
            raise TimeoutError("Insufficient Lambda time for OpenAQ request")

        request = urllib.request.Request(
            url,
            headers={
                "X-API-Key": key,
                "User-Agent": "clearpitch/1.0",
                "Accept": "application/json",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.load(response)

        except urllib.error.HTTPError as error:
            retryable = error.code in (429, 500, 502, 503, 504)

            if not retryable or attempt == tries - 1:
                raise

            retry_after = error.headers.get("Retry-After")

            try:
                delay = int(retry_after) if retry_after else 0
            except (TypeError, ValueError):
                delay = 0

            delay = min(delay or (2 ** (attempt + 2)), 30)
            delay += random.uniform(0, 0.5)

            if context.get_remaining_time_in_millis() < (delay + 35) * 1000:
                raise TimeoutError("Insufficient time for OpenAQ retry")

            time.sleep(delay)

        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1:
                raise

            delay = 2 ** (attempt + 1)

            if context.get_remaining_time_in_millis() < (delay + 35) * 1000:
                raise TimeoutError("Insufficient time for OpenAQ retry")

            time.sleep(delay)


def collect_stations(key, context, now):
    cutoff = now - timedelta(hours=MAX_AGE_HOURS)

    # Discover Indian locations that have a recent PM2.5 observation.
    locations = []

    for page in range(1, 5):
        response = api(
            f"/v3/locations?countries_id=9&parameters_id=2"
            f"&limit=1000&page={page}",
            key,
            context,
        )

        batch = response.get("results", [])
        locations.extend(batch)

        time.sleep(1.1)

        if len(batch) < 1000:
            break

    sensor_map = {}

    for location in locations:
        coordinates = location.get("coordinates") or {}
        latitude = coordinates.get("latitude")
        longitude = coordinates.get("longitude")

        if latitude is None or longitude is None:
            continue

        last = location.get("datetimeLast") or {}
        last_utc = last.get("utc")

        if not last_utc:
            continue

        try:
            if parse_utc(last_utc) < cutoff:
                continue
        except (TypeError, ValueError):
            continue

        sensor_id = next(
            (
                sensor.get("id")
                for sensor in location.get("sensors", [])
                if sensor.get("parameter", {}).get("id") == 2
            ),
            None,
        )

        if sensor_id is None:
            continue

        sensor_map[str(sensor_id)] = {
            "location_id": str(location["id"]),
            "name": location.get("name") or "Unnamed station",
            "lat": float(latitude),
            "lon": float(longitude),
            "is_monitor": bool(location.get("isMonitor")),
            "provider": (
                (location.get("provider") or {}).get("name")
                or "OpenAQ"
            ),
        }

    if not sensor_map:
        raise RuntimeError("OpenAQ returned no eligible Indian PM2.5 sensors")

    stations = []
    seen_ids = set()
    remaining = set(sensor_map)

    def add_station(sensor_id, measurement):
        sensor_id = str(sensor_id)

        if sensor_id not in remaining:
            return False

        datetime_string = (measurement.get("datetime") or {}).get("utc")
        value = measurement.get("value")

        if not datetime_string or value is None:
            return False

        try:
            pm25 = float(value)
            measured_at = parse_utc(datetime_string)
        except (TypeError, ValueError):
            return False

        if not math.isfinite(pm25) or not (0 <= pm25 <= 1500):
            return False

        if measured_at < cutoff or measured_at > now + timedelta(hours=1):
            return False

        if sensor_id in seen_ids:
            return False

        station = sensor_map[sensor_id]

        stations.append({
            **station,
            "sensor_id": sensor_id,
            "time_utc": datetime_string,
            "pm25": pm25,
        })

        seen_ids.add(sensor_id)
        remaining.discard(sensor_id)
        return True

    for page in range(1, 40):
        bulk_path = f"/v3/parameters/2/latest?limit=1000&page={page}"

        try:
            response = api(bulk_path, key, context)
        except urllib.error.HTTPError as error:
            print(json.dumps({
                "event": "bulk_page_error",
                "page": page,
                "code": error.code,
                "path": bulk_path,
            }))

            if error.code == 404 and page > 1:
                break

            raise

        results = response.get("results", [])

        if not results:
            break

        for measurement in results:
            sensor_id = measurement.get("sensorsId")

            if sensor_id is not None:
                add_station(sensor_id, measurement)

        if not remaining:
            break

        if context.get_remaining_time_in_millis() < 45000:
            break

        time.sleep(1.1)

    # Bounded individual fallback.
    # A sensor is removed from remaining only after a valid reading is added.
    fallback_ids = sorted(remaining)[:MAX_FALLBACK_SENSORS]

    for sensor_id in fallback_ids:
        if context.get_remaining_time_in_millis() < 45000:
            break

        station = sensor_map[sensor_id]

        response = api(
            f"/v3/locations/{station['location_id']}/latest",
            key,
            context,
        )

        for measurement in response.get("results", []):
            if str(measurement.get("sensorsId")) == sensor_id:
                add_station(sensor_id, measurement)

        if context.get_remaining_time_in_millis() < 45000:
            break

        time.sleep(1.1)

    return stations, len(sensor_map)


def publish_snapshot(stations, expected, now):
    matched = len(stations)
    match_rate = matched / expected if expected else 0

    required = max(
        MIN_STATIONS,
        math.ceil(expected * MIN_MATCH_RATE),
    )

    if matched < required:
        raise RuntimeError(
            f"Snapshot rejected: {matched}/{expected} valid readings; "
            f"minimum required is {required}"
        )

    snapshot_id = str(uuid.uuid4())
    fetched_utc = now.isoformat()
    expires_at = int((now + timedelta(days=7)).timestamp())

    # Write the new generation first. The active pointer is unchanged here.
    with stations_table.batch_writer(
        overwrite_by_pkeys=["snapshot_id", "sensor_id"]
    ) as batch:
        for station in stations:
            batch.put_item(Item={
                "snapshot_id": snapshot_id,
                "sensor_id": station["sensor_id"],
                "expires_at": expires_at,
                "location_id": station["location_id"],
                "name": station["name"],
                "lat": Decimal(str(station["lat"])),
                "lon": Decimal(str(station["lon"])),
                "pm25": Decimal(str(station["pm25"])),
                "time_utc": station["time_utc"],
                "is_monitor": station["is_monitor"],
                "provider": station["provider"],
            })

    # Publish only after every station write has completed.
    # A failed run before this point leaves the old ACTIVE pointer untouched.
    meta_table.put_item(Item={
        "id": "ACTIVE",
        "snapshot_id": snapshot_id,
        "fetched_utc": fetched_utc,
        "stations": matched,
        "sensors_expected": expected,
        "sensors_matched": matched,
        "match_rate": Decimal(str(round(match_rate, 5))),
        "status": "active",
    })

    return {
        "snapshot_id": snapshot_id,
        "stations": matched,
        "sensors_expected": expected,
        "match_rate": round(match_rate, 5),
        "fetched_utc": fetched_utc,
    }


def lambda_handler(event, context):
    now = datetime.now(timezone.utc)
    key = get_api_key()

    stations, expected = collect_stations(key, context, now)

    result = publish_snapshot(stations, expected, now)

    print(json.dumps({
        "event": "snapshot_published",
        **result,
    }))

    return {
        "statusCode": 200,
        "body": json.dumps({
            "ok": True,
            **result,
        }),
    }

