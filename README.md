# ClearPitch
**Should we practise today, and when? A smog-aware cricket practice planner for India.**



ClearPitch answers the question a cricket captain actually faces on a winter morning: *is the air safe to train in, and is there a better window later?* It does not just show one number from one sensor. It shows **how far to trust that number**.



> **Problem statement: Clear Air Window.** A nearby sensor with fresh readings can be more trustworthy than a distant sensor with stale ones. ClearPitch makes that trade-off visible.



<!-- Add 2-3 screenshots here: ground detail with best window, compare panel, sensor freshness table.

![ClearPitch](docs/screenshot-detail.png) -->



---



## Why it matters



In winter, PM2.5 near Delhi can swing from "fine" to "hazardous" within hours. Public air-quality data is also uneven. The closest sensor may be several kilometres away, or may not have reported since yesterday. A captain looking at a single AQI number has no way to tell whether it deserves trust, so ClearPitch shows that too.



## What it does



| | |

|---|---|

| 📍 **Pick any ground** | Tap anywhere in India, or choose a saved ground |

| ⚖️ **Trust-weighted estimate** | Combines nearby sensors, weighted by distance and by how recently each reported |

| 🔎 **Visible trust** | Coverage rating, nearest-sensor distance, median reading age, and a per-station freshness table |

| 🚦 **Plain verdict** | Go / Caution / Avoid, with an uncertainty range instead of a single-number guess |

| 🕒 **Best practice window** | Best 2-hour slot between 6 AM and 7 PM, with outcome chances (Delhi NCR) |

| ⚖️ **Compare grounds** | Rank up to four saved grounds by forecast, sensor coverage, and trust |



## Honest by design



ClearPitch separates **what is measured now** from **what is forecast**, and it only forecasts where it has earned the right to.



| Location | What the app shows |

|---|---|

| **Delhi NCR** | Current readings, forecast curve, best practice window, outcome chances |

| **Everywhere else in India** | Current readings and sensor trust only. No forecast, no practice window, no recommendation |



- Delhi's daily pattern is **never** reused for another city.

- A ground with no validated forecast is **never** recommended in the comparison.

- Outside Delhi NCR, the interface labels results "current readings only" and does not imply a forecast exists.

- Missing data is marked unavailable. It is never filled in.



## Validation (Delhi NCR)



Rolling-origin temporal validation: 21-day trailing patterns, a calibration period before each test fold, rolling 7-day test folds, practice hours 6 AM–7 PM, and bootstrap confidence intervals that resample whole days (so correlated hours within a day aren't counted as independent).



| Horizon | Observations | Days | Interval coverage | 95% CI |

|---|---:|---:|---:|---:|

| 3 h | 152 | 13 | 78.3% | 64.5–90.3% |

| 6 h | 150 | 13 | 84.0% | 71.5–94.4% |

| 12 h | 145 | 13 | 82.8% | 68.0–93.9% |

| 24 h | 140 | 12 | 84.3% | 72.9–94.6% |



**How to read this.** These are development results from two folds, not an independent holdout, and they cover Delhi NCR only. The intervals are wide, especially at 12 to 24 hours, so long-range forecasts are indicative. Forecasts and ranges are not guarantees of future air quality.



## Extending beyond Delhi



`backend/fetch_patterns.py` builds city-specific hourly patterns from OpenAQ for six cities. A city's pattern is accepted only if **every hour of the day has at least 7 observations** in the trailing 21-day window. The threshold was deliberately not relaxed to make more cities pass.



Latest run:



| City | Result | Reason |

|---|---|---|

| Delhi NCR | Pattern ready | all 24 hours covered |

| Mumbai | Pattern ready | all 24 hours covered |

| Bengaluru | Pattern ready | all 24 hours covered |

| Chennai | **Unavailable** | 3 observations at 00:00 and 23:00 |

| Kolkata | **Unavailable** | 0 observations at 00:00 and 23:00 |

| Lucknow | **Unavailable** | 0 observations at 00:00 and 23:00 |



The gap is in the sensors: most stations in those cities don't report overnight. Passing this coverage check is **not** validation. These patterns are groundwork and do not drive any recommendation today.



## How it works



1. **Intake.** An India-wide snapshot of PM2.5 readings (OpenAQ), each station tagged with its reading age.

2. **Estimate now.** Nearby stations are combined, weighted by distance and freshness. Stations silent for more than seven days are excluded, and readings older than 24 hours are used only if nothing fresher exists.

3. **Trust.** Coverage is rated Good, Limited or Poor, and caps the trust score.

4. **Verdict.** PM2.5 maps to a CPCB-band category and a Go / Caution / Avoid verdict.

5. **Forecast (Delhi NCR only).** A 21-day trailing hourly median pattern, blended with a live-data adjustment that fades with horizon, produces a best 2-hour window and outcome probabilities.

6. **Compare.** Saved grounds are ranked on forecast verdict, coverage, and trust.



## Architecture



**Today (runs locally):**



```mermaid

flowchart LR

&#x20; A[OpenAQ API] --> B[fetch_snapshot.py]

&#x20; A --> C[fetch_patterns.py]

&#x20; B --> D[snapshot.json]

&#x20; C --> E[city_patterns.json]

&#x20; D --> F[Python API · server.py + logic.py]

&#x20; H[history_pm25.csv · Delhi] --> F

&#x20; F --> G[React + TypeScript web app]

```



**Planned AWS deployment** (not yet deployed):



| Service | Planned role |

|---|---|

| **Amazon EventBridge** | Scheduled refresh of the snapshot and 21-day patterns |

| **AWS Lambda** | Fetch jobs and the assess/compare API |

| **Amazon DynamoDB** | Store snapshots, station freshness, and city pattern availability |

| **AWS Amplify** | Host the web app |



## Tech stack



- **Frontend:** React, TypeScript, Vite, TanStack, Leaflet

- **Backend:** Python HTTP server (`backend/server.py`, logic in `backend/logic.py`)

- **Data:** OpenAQ v3 (PM2.5)



## Project structure



```text

Clearpitch/
├── backend/
│   ├── server.py            # HTTP API: /api/assess, /api/compare
│   ├── logic.py             # estimation, patterns, forecast, ranges
│   ├── fetch_snapshot.py    # current India-wide snapshot
│   └── fetch_patterns.py    # city-specific hourly patterns
├── clearpitch-web/          # React + TypeScript frontend
├── history_pm25.csv         # Delhi historical dataset (R K Puram sensor)
├── snapshot.json            # current air-quality snapshot
└── city_patterns.json       # per-city pattern availability and results
```



## Running locally



**Prerequisites:** Python 3, Node.js and npm, and an [OpenAQ API key](https://openaq.org) set as `OPENAQ_KEY` (needed only to refresh data).



**Backend (port 8000), from the project root:**



```powershell

python backend/server.py

```



**Refresh data (optional):**



```powershell

cd backend

python fetch_snapshot.py

python fetch_patterns.py

```



**Frontend:**



```powershell

cd clearpitch-web

npm install

npm run dev

```



## Limitations



- Forecasts exist for Delhi NCR only.

- Validation is a development result from two folds, not an independent holdout.

- Forecast ranges at 12 to 24 hours are wide.

- Readings come from a mix of regulatory monitors and low-cost sensors, and quality varies.

- Several cities have no overnight sensor data, so a full 24-hour pattern can't be built for them.

- ClearPitch is a decision aid, not a safety guarantee. Use judgement, especially for children and people with respiratory conditions.



## Roadmap



- Independent holdout validation for Delhi NCR.

- Validate Mumbai and Bengaluru patterns before enabling forecasts there.

- Practice-hours coverage rule for cities without overnight data, tested against its own validation.

- Deploy the scheduled pipeline on AWS.



## Data sources, licences and acknowledgements



### Air-quality data



Air-quality observations are obtained through [OpenAQ API v3](https://openaq.org/) and its contributing monitoring providers. Attribution and usage are subject to OpenAQ's terms and the applicable original data-provider licences, which may vary between providers.



### AQI reference



PM2.5 concentration bands are based on the Central Pollution Control Board (CPCB) reference scale. ClearPitch's PM2.5-based band is an estimate, not a complete official AQI calculation.



### India boundary outline



The India country outline is based on Natural Earth geographic data, accessed through [PiSpace Maps](https://maps.pispace.eu/data/). Natural Earth data is public domain. The outline is generalized geographic data, not a legal or surveying boundary.



### Map data



Map data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). Attribution is also displayed in the map interface.



---



Built for the AWS hackathon problem statement **"Clear Air Window."**
