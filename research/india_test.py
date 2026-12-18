import os, json, time, urllib.request
from datetime import datetime, timezone
from collections import Counter

KEY = os.environ["OPENAQ_KEY"]

def api(path):
    req = urllib.request.Request("https://api.openaq.org" + path,
                                 headers={"X-API-Key": KEY, "User-Agent": "clearpitch/0.1"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)

now = datetime.now(timezone.utc)
locs = []
for page in range(1, 8):
    res = api(f"/v3/locations?countries_id=9&parameters_id=2&limit=1000&page={page}")["results"]
    locs += res
    print(f"page {page}: {len(res)} locations")
    if len(res) < 1000:
        break
    time.sleep(1.5)

def age_h(loc):
    last = loc.get("datetimeLast")
    if not last:
        return None
    return (now - datetime.fromisoformat(last["utc"].replace("Z", "+00:00"))).total_seconds() / 3600

ages = [age_h(l) for l in locs]
print("\nIndia PM2.5 locations:", len(locs))
for h in (3, 6, 24, 24 * 7):
    print(f"  reported within {h} h: {sum(1 for a in ages if a is not None and a <= h)}")
print("  never reported / unknown:", sum(1 for a in ages if a is None))

live = [l for l, a in zip(locs, ages) if a is not None and a <= 6]
print("\nLive within 6 h:", len(live))
print("  providers:", Counter((l.get("provider") or {}).get("name") for l in live).most_common(8))
print("  reference monitors:", sum(1 for l in live if l.get("isMonitor")))
cells = Counter((round(l["coordinates"]["latitude"] / 2) * 2, round(l["coordinates"]["longitude"] / 2) * 2)
                for l in live)
print("  busiest 2-degree cells (lat, lon) -> count:", cells.most_common(10))
print("  number of 2-degree cells with live stations:", len(cells))