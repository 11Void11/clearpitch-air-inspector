import base64
import json
import os
import sys
from datetime import datetime

import boto3
from boto3.dynamodb.conditions import Key

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "backend"))

import server  # backend/server.py, copied into the zip by aws/build.py

REGION = os.environ.get("AWS_REGION", "ap-southeast-2")
dynamodb = boto3.resource("dynamodb", region_name=REGION)
stations_table = dynamodb.Table(os.environ["TABLE_STATIONS"])
meta_table = dynamodb.Table(os.environ["TABLE_META"])

_loaded = {"snapshot_id": None}


def respond(code, payload):
    return {
        "statusCode": code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(payload),
    }


def load_active_snapshot():
    item = meta_table.get_item(Key={"id": "ACTIVE"}).get("Item")
    if not item:
        raise RuntimeError("no active snapshot")

    snapshot_id = item["snapshot_id"]
    if _loaded["snapshot_id"] == snapshot_id:
        return

    rows = []
    kwargs = {"KeyConditionExpression": Key("snapshot_id").eq(snapshot_id)}
    while True:
        resp = stations_table.query(**kwargs)
        rows.extend(resp["Items"])
        last = resp.get("LastEvaluatedKey")
        if not last:
            break
        kwargs["ExclusiveStartKey"] = last

    stations = []
    for r in rows:
        stations.append({
            "id": r["sensor_id"],
            "name": r["name"],
            "lat": float(r["lat"]),
            "lon": float(r["lon"]),
            "pm25": float(r["pm25"]),
            "time_utc": r["time_utc"],
            "is_monitor": bool(r["is_monitor"]),
            "provider": r.get("provider", "OpenAQ"),
            "t": datetime.fromisoformat(r["time_utc"].replace("Z", "+00:00")),
        })

    if not stations:
        raise RuntimeError("active snapshot has no stations")

    server.STATIONS = stations
    server.SNAP = {"fetched_utc": item["fetched_utc"], "stations": stations}
    _loaded["snapshot_id"] = snapshot_id


def health():
    now = server.refresh_ages()
    states = {}
    for s in server.STATIONS:
        k = server.freshness_state(s["age_min"])
        states[k] = states.get(k, 0) + 1
    return {
        "ok": True,
        "stations": len(server.STATIONS),
        "as_of": now.isoformat(),
        "clock": "live",
        "snapshot_fetched_utc": server.SNAP["fetched_utc"],
        "newest_reading_age_min": round(min(s["age_min"] for s in server.STATIONS)),
        "by_state": states,
    }


def lambda_handler(event, context):
    http = (event.get("requestContext") or {}).get("http") or {}
    method = http.get("method", "GET")
    path = event.get("rawPath", "/")

    if method == "OPTIONS":
        return respond(200, {"ok": True})

    try:
        load_active_snapshot()
    except Exception as exc:
        print(json.dumps({"event": "snapshot_load_failed", "type": type(exc).__name__}))
        return respond(503, {"error": "station data temporarily unavailable"})

    if method == "GET" and path == "/api/health":
        return respond(200, health())

    if method == "GET" and path == "/api/stations":
        return respond(200, server.station_list())

    if method == "GET" and path == "/api/assess":
        q = event.get("queryStringParameters") or {}
        try:
            lat = float(q["lat"])
            lon = float(q["lon"])
            assert 6 <= lat <= 38 and 68 <= lon <= 98
        except Exception:
            return respond(400, {
                "error": "need lat and lon inside India, e.g. ?lat=28.61&lon=77.20"
            })
        return respond(200, server.assess(lat, lon))

    if method == "POST" and path == "/api/compare":
        try:
            raw = event.get("body") or "{}"
            if event.get("isBase64Encoded"):
                raw = base64.b64decode(raw).decode()
            body = json.loads(raw or "{}")
            return respond(200, server.compare_grounds(body.get("grounds", [])))
        except Exception as exc:
            return respond(400, {"error": f"invalid request: {exc}"})

    return respond(404, {"error": "not found"})