import os, json, csv, time, urllib.request
from datetime import datetime

key = os.environ["OPENAQ_KEY"]
SENSOR_ID = 12234787  # R K Puram, PM2.5
BASE = f"https://api.openaq.org/v3/sensors/{SENSOR_ID}/hours"
FROM, TO = "2026-10-14T00:00:00Z", "2026-12-13T00:00:00Z"
LIMIT = 1000

rows = []
for page in range(1, 6):
    url = f"{BASE}?datetime_from={FROM}&datetime_to={TO}&limit={LIMIT}&page={page}"
    req = urllib.request.Request(url, headers={"X-API-Key": key, "User-Agent": "clearpitch/0.1"})
    with urllib.request.urlopen(req) as r:
        results = json.load(r)["results"]
    for x in results:
        rows.append({
            "start_local": x["period"]["datetimeFrom"]["local"],
            "start_utc": x["period"]["datetimeFrom"]["utc"],
            "pm25": x["value"],
            "coverage_pct": x["coverage"]["percentCoverage"],
        })
    print(f"page {page}: {len(results)} records")
    if len(results) < LIMIT:
        break
    time.sleep(1.5)  # stay far below the rate limit

rows.sort(key=lambda r: r["start_utc"])

with open("history_pm25.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=rows[0].keys())
    w.writeheader()
    w.writerows(rows)

starts = [datetime.fromisoformat(r["start_utc"]) for r in rows]
span_hours = int((starts[-1] - starts[0]).total_seconds() // 3600) + 1
vals = [r["pm25"] for r in rows]
low_cov = sum(1 for r in rows if r["coverage_pct"] < 75)

print("rows:", len(rows))
print("first:", rows[0]["start_local"], "| last:", rows[-1]["start_local"])
print("expected hours in span:", span_hours, "| missing:", span_hours - len(set(starts)))
print(f"PM2.5 min {min(vals):.0f}, max {max(vals):.0f}, mean {sum(vals)/len(vals):.0f}")
print("records with coverage < 75%:", low_cov)