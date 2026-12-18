
import json
from datetime import datetime, timezone
from collections import Counter

with open("../snapshot.json", encoding="utf-8") as f:
    data = json.load(f)

fetched = datetime.fromisoformat(
    data["fetched_utc"].replace("Z", "+00:00")
)

stations = data["stations"]

ages = []
providers = Counter()
missing = Counter()

for s in stations:
    providers[s.get("provider", "Unknown")] += 1

    for field in ("id", "name", "lat", "lon", "time_utc", "pm25"):
        if field not in s or s[field] is None:
            missing[field] += 1

    observed = datetime.fromisoformat(
        s["time_utc"].replace("Z", "+00:00")
    )

    age_hours = (
        fetched - observed
    ).total_seconds() / 3600

    ages.append((age_hours, s["name"], s["provider"]))

ages.sort(reverse=True)

print("SNAPSHOT DIAGNOSTIC")
print("-" * 45)
print("Fetched:", fetched)
print("Total stations:", len(stations))
print("Provider counts:", dict(providers))
print("Missing fields:", dict(missing))

print("\nAGE DISTRIBUTION")
for limit in (1, 3, 6, 12, 24, 72, 168):
    count = sum(1 for a, _, _ in ages if a <= limit)
    print(f"Within {limit:3} hours: {count}/{len(ages)}")

print("\nOLDEST 10 READINGS")
for age, name, provider in ages[:10]:
    print(f"{age:7.1f} h | {provider:12} | {name}")

print("\nFUTURE-DATED READINGS:", sum(1 for a, _, _ in ages if a < 0))
print("Negative PM2.5:", sum(1 for s in stations if s["pm25"] < 0))
