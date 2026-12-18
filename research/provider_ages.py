import os, json, urllib.request
from datetime import datetime, timezone, timedelta
from collections import defaultdict
from statistics import median

KEY = os.environ["OPENAQ_KEY"]
req = urllib.request.Request(
    "https://api.openaq.org/v3/locations?countries_id=9&parameters_id=2&limit=1000&page=1",
    headers={"X-API-Key": KEY, "User-Agent": "clearpitch/0.1"})
with urllib.request.urlopen(req) as r:
    locs = json.load(r)["results"]

now = datetime.now(timezone.utc)
IST = timezone(timedelta(hours=5, minutes=30))
print("Now:", now.astimezone(IST).strftime("%a %d %b %I:%M %p IST"))

by = defaultdict(list)
for l in locs:
    last = l.get("datetimeLast")
    if not last:
        continue
    age = (now - datetime.fromisoformat(last["utc"].replace("Z", "+00:00"))).total_seconds() / 3600
    by[(l.get("provider") or {}).get("name")].append((age, l["name"]))

print("\nReading age by provider (hours):")
for p, v in sorted(by.items(), key=lambda kv: -len(kv[1])):
    ages = [a for a, _ in v]
    print(f"  {p}: n={len(v)} | freshest {min(ages):.1f} | median {median(ages):.1f} | "
          f"oldest {max(ages):.0f} | within 6 h: {sum(a <= 6 for a in ages)} | within 24 h: {sum(a <= 24 for a in ages)}")

print("\nFreshest CPCB stations:")
for a, n in sorted(by.get("CPCB", []))[:5]:
    print(f"  {n}: {a:.1f} h ago")