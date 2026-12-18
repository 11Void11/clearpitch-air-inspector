# CLEARPITCH
## Product Vision & Engineering Blueprint

- **Project:** ClearPitch
- **Category:** Environmental Intelligence · Sports Technology · Decision Support
- **Platform:** Web Application
- **Primary Market:** India
- **Mission:** Help cricket teams make more informed decisions about when and where to practise during periods of poor air quality.

---

## 1. The Vision

ClearPitch is an air-quality intelligence platform designed to help cricket teams make informed practice decisions during winter pollution.

Choosing a practice ground should not depend on a single air-quality reading, an outdated sensor, or a city-wide average. Conditions can vary across locations, and the reliability of available observations matters just as much as the reported pollution level.

ClearPitch brings these signals together in one decision-support experience.

It helps users understand:
- What air-quality conditions are being reported around a ground.
- How recently nearby monitoring stations have reported.
- Whether available observations provide sufficient geographic coverage.
- How conditions may change during upcoming practice hours.
- Which available ground and time window is the more informed choice.

**The objective is not to promise perfectly safe conditions. It is to make the decision more transparent, evidence-based, and practical.**

## 2. The Problem

During winter, cricket teams face a recurring scheduling challenge.

A captain may have several grounds available, but choosing the right one is difficult when:
- Pollution levels vary between nearby locations.
- The nearest monitoring station has stopped reporting.
- Available readings are old or geographically sparse.
- Current conditions differ from expected conditions later in the day.
- Different data sources provide inconsistent levels of coverage.

A single AQI number cannot adequately communicate all of these factors.

ClearPitch addresses this decision gap by combining environmental observations, data freshness, geographic coverage, and time-window intelligence.

## 3. The ClearPitch Solution

ClearPitch provides one unified workflow for comparing grounds and identifying potentially better practice windows.

### Ground Intelligence

Users can select a location on the map or choose from supported city locations.

The platform evaluates available monitoring stations around the selected ground and presents:
- Estimated PM2.5 conditions.
- Nearby monitoring-station coverage.
- Reading freshness.
- Data confidence.
- Current condition classification.

### Ground Comparison

Users can save and compare multiple grounds.

Each ground is evaluated using the available environmental information, with its data coverage and freshness made visible.

The comparison experience is designed to help users understand not only which ground appears preferable, but also how reliable the underlying information is.

### Practice Window Intelligence

For supported regions with validated hourly patterns, ClearPitch evaluates upcoming practice windows.

The system considers typical hourly pollution behaviour and adjusts the expected pattern using recent observations.

It identifies a potentially preferable two-hour practice window and communicates the associated conditions and uncertainty.

A recommended window is decision support, not a guarantee of safe air quality.

### Trust and Transparency

ClearPitch treats data quality as a first-class product feature.

It communicates:
- Good, Limited, or Poor coverage.
- Live, delayed, or stale station status where applicable.
- The age of the observations.
- Forecast availability.
- Uncertainty around estimated conditions.

When data is insufficient, the application must communicate that limitation instead of presenting an unsupported recommendation.

## 4. Core Intelligence Engine

The ClearPitch intelligence engine combines four important capabilities.

### A. Spatial Air-Quality Estimation

The platform evaluates nearby monitoring stations rather than relying exclusively on the closest station.

It uses geographic distance and available observation quality to estimate conditions around a selected ground.

### B. Observation Freshness

Every observation retains its source timestamp.

A recently refreshed application or database must never make an old environmental reading appear new.

The platform evaluates observation age and uses freshness when communicating confidence.

### C. Hourly Pattern Forecasting

For supported regions, the forecasting engine uses historical hourly patterns and a fading adjustment based on recent observed conditions.

The live adjustment decays over time, with a six-hour half-life.

The objective is to combine typical daily behaviour with the most relevant available recent information.

### D. Calibrated Uncertainty

Forecasts communicate calibrated 80% prediction ranges where validation supports them.

The application must not present a point estimate as certainty.

Forecast availability and reliability are evaluated separately from the current-condition assessment.

## 5. Product Scope

### Supported City Experience

The application currently provides six city presets:

- Delhi NCR
- Mumbai
- Bengaluru
- Chennai
- Kolkata
- Lucknow

Nationwide station availability does not imply nationwide forecast validation.

Validated practice-window forecasts are currently available for Delhi, Mumbai, and Bengaluru. Other supported cities provide latest-reading assessments until equivalent forecast validation is established.

### Primary User

The initial user is a campus cricket captain, sports coordinator, or practice organiser who needs to choose a ground and practice time.

### Core User Journey

1. Open ClearPitch and select a city.
2. Choose a ground on the map or use an available location.
3. Review nearby air-quality conditions and station freshness.
4. Add grounds to the comparison list.
5. Compare environmental conditions and confidence.
6. Inspect an available practice-window forecast.
7. Make an informed scheduling decision.

## 6. Technology Architecture

### Application Layer

**Frontend**
- React
- TypeScript
- Vite
- TanStack application routing
- Leaflet map integration
- Responsive interface

**Backend**
- Python
- Spatial station assessment
- Data freshness evaluation
- Forecasting and calibration logic
- REST API

### Environmental Data Layer

The platform integrates air-quality observations from supported monitoring data providers.

The processing layer normalises station information, preserves observation timestamps, evaluates geographic coverage, and prepares data for assessment.

### AWS Cloud Architecture

The target deployment architecture uses the AWS services required for the project.

| AWS Service | Responsibility |
|---|---|
| Amazon EventBridge | Schedule periodic data-ingestion workflows |
| AWS Lambda | Retrieve, validate, and process incoming observations |
| Amazon DynamoDB | Store processed station observations and application data |
| AWS Amplify | Host and deploy the frontend |

The intended data flow is:

**EventBridge â†’ Lambda â†’ Data validation and processing â†’ DynamoDB â†’ Application API â†’ ClearPitch frontend**

The deployment must preserve original observation timestamps and data-quality metadata throughout the pipeline.

Cloud deployment and production readiness are implementation milestones, not claims of already-completed infrastructure.

## 7. Reliability and Responsible Decision Support

ClearPitch is designed around the principle that unreliable information should never be presented as reliable.

The platform must:
- Preserve the timestamp of the original observation.
- Distinguish current readings from forecasts.
- Identify delayed and stale observations.
- Communicate geographic coverage.
- Show uncertainty where applicable.
- Avoid generating forecasts where validation is unavailable.
- Avoid describing a recommendation as a guarantee of safety.

The system is intended to support practice scheduling decisions. It does not replace official health guidance, regulatory air-quality information, or on-ground judgement.

## 8. Engineering Roadmap

### Phase 1 â€” Product Foundation
- Establish the application architecture.
- Build the responsive ClearPitch interface.
- Integrate the interactive map.
- Implement ground selection and saved-ground workflows.

### Phase 2 â€” Environmental Intelligence
- Integrate monitoring-station data.
- Implement geographic station assessment.
- Introduce observation freshness and coverage classification.
- Build current-condition assessments.

### Phase 3 â€” Forecasting and Confidence
- Implement hourly pattern forecasting.
- Incorporate recent-condition adjustments.
- Introduce calibrated uncertainty ranges.
- Validate forecast availability by region.
- Ensure unsupported regions do not display unvalidated forecasts.

### Phase 4 â€” Comparison and Decision Experience
- Implement multi-ground comparison.
- Present freshness and confidence consistently.
- Improve practice-window explanations.
- Ensure every recommendation is traceable to its underlying data.

### Phase 5 â€” AWS Deployment
- Configure the AWS environment.
- Implement scheduled ingestion with EventBridge.
- Deploy processing workflows through Lambda.
- Integrate DynamoDB.
- Deploy the frontend using Amplify.
- Verify end-to-end data freshness and application reliability.

### Phase 6 â€” Quality and Release
- Test supported locations and boundary conditions.
- Verify API failure handling.
- Test stale and missing data scenarios.
- Validate frontend and backend integration.
- Document deployment and operational procedures.

## 9. Definition of Success

ClearPitch succeeds when a user can confidently understand the information behind a ground comparison and make a more informed practice-scheduling decision.

The product will be evaluated on:

- Accuracy and transparency of environmental assessments.
- Correct handling of observation freshness.
- Geographic relevance of station selection.
- Reliability of validated practice-window forecasts.
- Clarity of confidence and uncertainty communication.
- Consistency of the ground-comparison experience.
- Reliability of the deployed application.

## 10. Product Principle

**ClearPitch does not simply display air-quality numbers. It explains how much those numbers can be trusted and turns the available evidence into a practical scheduling decision.**

That is the foundation of the product: better environmental intelligence for better-informed cricket practice decisions.
