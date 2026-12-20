# ClearPitch

**Should we practise today, and when? A smog-aware cricket practice planner for India that shows how far to trust its own numbers.**

> **Live demo:** https://clearpitch.amplify.app/  |  **Demo video:** https://youtu.be/RExsBa6fbak
>
> Built for the AWS hackathon problem statement **Clear Air Window**: a nearby sensor with fresh readings can be more trustworthy than a distant sensor with stale ones. ClearPitch makes that trade-off visible.

<!-- Add 2-3 screenshots here:
![Ground detail with best window](docs/screenshot-detail.png)
![Compare grounds](docs/screenshot-compare.png)
![Sensor freshness table](docs/screenshot-sensors.png) -->

---

## The problem

A cricket captain on a winter morning asks one question: *is the air safe to train in, and is there a better window later?*

Public air-quality data makes that hard to answer. The closest sensor may be several kilometres away, or may not have reported for hours. A single AQI number hides all of that, so nobody can tell whether it deserves trust.

## What ClearPitch does differently

Most air-quality apps show a number. ClearPitch shows the number, **how old and how far away its evidence is**, and **whether a forecast has earned the right to exist** for that location.

| Feature | Coverage | What you get |
|---|---|---|
| **Pick any ground** | All India | Tap the map, search a place, or choose a saved ground |
| **Trust-weighted estimate** | All India | Nearby sensors combined, weighted by distance and by how recently each reported |
| **Visible trust** | All India | Coverage rating, nearest-sensor distance, median reading age, per-station freshness table (Live / Delayed / Stale) |
| **Plain verdict** | All India | Go / Caution / Avoid for current readings, with an uncertainty range instead of a single number |
| **Best practice window** | Delhi NCR only | Best 2-hour slot between 6 AM and 7 PM, with outcome chances |
| **Compare grounds** | All India | Rank up to four saved grounds by forecast, sensor coverage and trust |

## A 60-second tour for judges

1. Open the live demo. It starts with three saved grounds.
2. **DU North Campus (Delhi):** a validated forecast, a best 2-hour window, and outcome chances (Go / Caution / Avoid).
3. **IIT Madras (Chennai):** current readings only. The card says "Forecast not available for this city" and the ground is **not recommended**, even though its current reading looks fine.
4. Open any ground's **Nearby Sensors and Freshness** table to see exactly which stations the estimate rests on and how old each reading is.
5. Use **Compare**: it ranks grounds, and skips any ground without a validated forecast.

## Honest by design

ClearPitch separates **what is measured now** from **what is forecast**, and only forecasts where it has validated the method.

| Location | What the app shows |
|---|---|
| **Delhi NCR** | Current readings, forecast curve, best practice window, outcome chances |
| **Everywhere else in India** | Current readings and sensor trust only. No forecast, no practice window, no recommendation |

- Delhi's daily pattern is **never** reused for another city.
- A ground with no validated forecast is **never** recommended in the comparison.
- Missing data is marked unavailable. It is never filled in.
- The cloud API enforces the same rules as the local one. Example from a live call to the deployed API:

| Ground | `forecast_validated` | Trust score | Recommended | Reason shown |
|---|---|---:|---|---|
| Delhi (28.61, 77.21) | true | 80 | yes | Lowest forecast PM2.5 with good sensor coverage (1.7 km) |
| Chennai (13.08, 80.27) | false | 69 | no | Current readings only. No daily pattern or forecast is available for this location yet |

## Validation (Delhi NCR)

Rolling-origin temporal validation: 21-day trailing patterns, a calibration period before each test fold, rolling 7-day test folds, practice hours 6 AM to 7 PM, and bootstrap confidence intervals that resample whole days (so correlated hours within a day are not counted as independent).

| Horizon | Observations | Days | Interval coverage | 95% CI |
|---|---:|---:|---:|---:|
| 3 h | 152 | 13 | 78.3% | 64.5-90.3% |
| 6 h | 150 | 13 | 84.0% | 71.5-94.4% |
| 12 h | 145 | 13 | 82.8% | 68.0-93.9% |
| 24 h | 140 | 12 | 84.3% | 72.9-94.6% |

**How to read this.** These are development results from two folds, not an independent holdout, and they cover Delhi NCR only. The intervals are wide, especially at 12 to 24 hours, so long-range forecasts are indicative. Forecasts and ranges are not guarantees of future air quality.

The `research/` folder also contains the model experiments that were tried and rejected.

## Architecture on AWS

Region: `ap-southeast-2`.

```mermaid
flowchart LR
  A[OpenAQ API] --> B[Fetch Lambda]
  EB[EventBridge rule: every 60 min] --> B
  B -->|publish after match-rate check| D[(DynamoDB: snapshots, ACTIVE pointer)]
  D --> F[API Lambda via Function URL]
  H[Delhi history and pattern data bundled in the API package] --> F
  F --> G[React + TypeScript web app on Amplify]
```

| Service | Role |
|---|---|
| **Amazon EventBridge** | Triggers the fetch Lambda every 60 minutes |
| **AWS Lambda (fetch)** | Pulls the India-wide OpenAQ snapshot and publishes it only if enough expected sensors matched |
| **Amazon DynamoDB** | Stores snapshots and an ACTIVE pointer, so the API always reads one complete snapshot |
| **AWS Lambda (API)** | `/api/health`, `/api/stations`, `/api/assess`, `/api/compare` behind a Function URL |
| **AWS Amplify** | Hosts the web app |

Engineering details worth knowing:

- **Snapshot publish gate.** A snapshot goes live only after a match-rate check. A recent run published 575 stations against 578 expected sensors (match rate 0.995).
- **Least-privilege API role.** The API's IAM role can only `GetItem` on the metadata table and `Query` on the stations table. It cannot write.
- **Same logic, local and cloud.** The Lambda uses the same estimation and forecast logic as the local server, so the safeguards above hold in both.
- **Tested.** `aws/tests/` covers the fetch Lambda.

## How it works

1. **Intake.** An India-wide snapshot of PM2.5 readings (OpenAQ), each station tagged with its reading age.
2. **Estimate now.** Nearby stations are combined, weighted by distance and freshness. Stations silent for more than seven days are excluded, and readings older than 24 hours are used only if nothing fresher exists.
3. **Trust.** Coverage is rated Good, Limited or Poor, and caps the trust score.
4. **Verdict.** PM2.5 maps to a CPCB-band category and a Go / Caution / Avoid verdict.
5. **Forecast (Delhi NCR only).** A 21-day trailing hourly median pattern, blended with a live-data adjustment that fades with horizon, produces a best 2-hour window and outcome probabilities.
6. **Compare.** Saved grounds are ranked on forecast verdict, coverage and trust.

## Extending beyond Delhi

`backend/fetch_patterns.py` builds city-specific hourly patterns from OpenAQ for six cities. A city's pattern is accepted only if **every hour of the day has at least 7 observations** in the trailing 21-day window. The threshold was deliberately not relaxed to make more cities pass.

| City | Result | Reason |
|---|---|---|
| Delhi NCR | Pattern ready | all 24 hours covered |
| Mumbai | Pattern ready | all 24 hours covered |
| Bengaluru | Pattern ready | all 24 hours covered |
| Chennai | **Unavailable** | 3 observations at 00:00 and 23:00 |
| Kolkata | **Unavailable** | 0 observations at 00:00 and 23:00 |
| Lucknow | **Unavailable** | 0 observations at 00:00 and 23:00 |

The gap is in the sensors: most stations in those cities do not report overnight. Passing this coverage check is **not** validation. These patterns are groundwork and do not drive any recommendation today.

## Tech stack

- **Frontend:** React, TypeScript, Vite, TanStack, Leaflet
- **Backend:** Python (`backend/logic.py`), AWS Lambda, plus a local HTTP server for development
- **Data:** OpenAQ v3 (PM2.5)
- **Cloud:** EventBridge, Lambda, DynamoDB, Amplify

## Project structure

```text
Clearpitch/
├── aws/
│   ├── build.py             # builds Lambda zips
│   ├── lambda/
│   │   ├── fetch_stations/  # scheduled snapshot fetch
│   │   └── api/             # health / stations / assess / compare API
│   └── tests/
├── backend/
│   ├── server.py            # local HTTP API
│   ├── logic.py             # estimation, patterns, forecast, ranges
│   ├── fetch_snapshot.py    # current India-wide snapshot
│   └── fetch_patterns.py    # city-specific hourly patterns
├── clearpitch-web/          # React + TypeScript frontend
├── research/                # validation and rejected-model experiments
├── history_pm25.csv         # Delhi historical dataset (R K Puram sensor)
├── snapshot.json            # sample air-quality snapshot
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

To point the frontend at a deployed API, set `VITE_API_BASE_URL` to the API base URL (no trailing slash needed).

## Limitations

- Forecasts exist for Delhi NCR only. Everywhere else shows current readings and trust only.
- Validation is a development result from two folds, not an independent holdout.
- Forecast ranges at 12 to 24 hours are wide.
- Readings reflect when each sensor last reported, not when ClearPitch last checked. Many stations report one to three hours late, so "Delayed" is common and is shown honestly.
- Readings come from a mix of regulatory monitors and low-cost sensors, and quality varies.
- Several cities have no overnight sensor data, so a full 24-hour pattern cannot be built for them.
- The public API has no authentication, which is acceptable for a hackathon demo but not for production.
- ClearPitch is a decision aid, not a safety guarantee. Use judgement, especially for children and people with respiratory conditions.

## Roadmap

- Independent holdout validation for Delhi NCR.
- Validate Mumbai and Bengaluru patterns before enabling forecasts there.
- Practice-hours coverage rule for cities without overnight data, tested against its own validation.
- Restrict CORS to the app's domain and add API rate limiting.

## Data sources, licences and acknowledgements

### Air-quality data

Air-quality observations are obtained through [OpenAQ API v3](https://openaq.org/) and its contributing monitoring providers. Attribution and usage are subject to OpenAQ's terms and the applicable original data-provider licences, which may vary between providers.

### AQI reference

PM2.5 concentration bands are based on the Central Pollution Control Board (CPCB) reference scale. ClearPitch's PM2.5-based band is an estimate, not a complete official AQI calculation.

### India boundary outline

The India country outline is based on Natural Earth geographic data, accessed through [PiSpace Maps](https://maps.pispace.eu/data/). Natural Earth data is public domain. The outline is generalized geographic data, not a legal or surveying boundary.

### Map data

Map data: (c) [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). Attribution is also displayed in the map interface.

### AI tools used for development

| Tool | Used for |
|---|---|
| **Claude** (Anthropic) | Code review, frontend changes (forecast-validation safeguards in the detail and compare panels), the AWS deployment steps (DynamoDB, Lambda, EventBridge, IAM, SSM), and README drafting |
| **ChatGPT** (OpenAI) | Earlier project planning and analysis, including the city-pattern and validation work |
| **Google Gemini** | Generated the mascot image (`mascot.gif`) |

I directed the work, ran every command myself, and checked the results before committing. Test and build outputs (`tsc`, `npm run build`, unit tests, Lambda invocations) came from my own machine and AWS account.

### Development tooling

- **AWS CLI** for deploying and checking DynamoDB, Lambda, EventBridge, IAM, SSM and CloudWatch
- **Git** and **GitHub** for version control
- **Python** and **unittest** for the backend and the ingestion tests
- **Node.js**, **npm**, **Vite**, **TypeScript** and **Vitest** for the frontend
- **VS Code** as the editor

---

Built for the AWS hackathon problem statement **Clear Air Window**. Not affiliated with other products named ClearPitch.