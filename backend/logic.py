
import math
import heapq
import json
import urllib.request
from datetime import timedelta
from statistics import median

# ============================================================
# CORE SETTINGS
# ============================================================

K = 5
HALF_DIST_KM = 5

HALF_LIFE_H = 6
PATTERN_DAYS = 21

FRESHNESS_HALF_LIFE_MIN = 180
COVERAGE_FRESH_MIN = 180
USABLE_MAX_AGE_MIN = 1440

GO_MAX, CAUTION_MAX = 60, 120
PRACTICE_START, PRACTICE_END, WINDOW_H = 6, 19, 2

# ============================================================
# SPATIAL CALIBRATION
# ============================================================

# Observed / estimated PM2.5 ratios.
# Exploratory calibration from one spatial snapshot.
# These are not a proven 80% guarantee.

SPATIAL_RATIOS = {
    "Good": (0.53, 1.63),
    "Limited": (0.55, 1.60),
    "Poor": (0.39, 1.77),
}

# Relative temporal widening measured against Good coverage.

COVERAGE_WIDEN = {
    "Good": (1.00, 1.00),
    "Limited": (1.00, 1.00),
    "Poor": (0.74, 1.08),
}

VALIDATED_BBOX = (27.8, 29.2, 76.5, 78.0)


def in_validated_region(lat, lon):
    lat_min, lat_max, lon_min, lon_max = VALIDATED_BBOX
    return (
        lat_min <= lat <= lat_max
        and lon_min <= lon <= lon_max
    )


def nowcast_range(estimate, coverage):
    lo, hi = SPATIAL_RATIOS.get(
        coverage,
        SPATIAL_RATIOS["Poor"]
    )

    lower = max(5, round(estimate * lo))
    upper = max(10, round(estimate * hi))

    return lower, max(lower, upper)


# ============================================================
# AQI CALCULATIONS
# ============================================================

# CPCB National AQI bands for PM2.5.

AQI_BANDS = [
    (0, 30, 0, 50, "Good"),
    (31, 60, 51, 100, "Satisfactory"),
    (61, 90, 101, 200, "Moderate"),
    (91, 120, 201, 300, "Poor"),
    (121, 250, 301, 400, "Very Poor"),
    (251, 380, 401, 500, "Severe"),
]


def pm25_aqi(pm):
    pm = max(0.0, pm)

    for lo, hi, ilo, ihi, name in AQI_BANDS:
        if pm <= hi:
            frac = max(0.0, (pm - lo) / (hi - lo))
            return round(ilo + frac * (ihi - ilo)), name

    return 500, "Severe"


def verdict(pm):
    if pm <= GO_MAX:
        return "Go"
    if pm <= CAUTION_MAX:
        return "Caution"
    return "Avoid"


# ============================================================
# GEOGRAPHIC CALCULATIONS
# ============================================================

def haversine_km(lat1, lon1, lat2, lon2):
    radius = 6371.0

    p1 = math.radians(lat1)
    p2 = math.radians(lat2)

    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2)
        * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    )

    return 2 * radius * math.asin(math.sqrt(a))


def build_spatial_grid(stations):
    """Bucket stations into 1x1 degree grid cells."""

    grid = {}

    for station in stations:
        cell = (
            int(math.floor(station["lat"])),
            int(math.floor(station["lon"])),
        )

        grid.setdefault(cell, []).append(station)

    return grid


# ============================================================
# HISTORICAL PATTERN
# ============================================================

def build_pattern(hourly):
    """
    Build the general hourly PM2.5 median pattern.

    hourly: list of (local datetime, pm25).
    """

    grouped = {hour: [] for hour in range(24)}

    for timestamp, value in hourly:
        grouped[timestamp.hour].append(value)

    missing = [
        hour
        for hour, values in grouped.items()
        if not values
    ]

    if missing:
        raise ValueError(
            f"No historical PM2.5 observations for hours: {missing}"
        )

    return {
        hour: median(values)
        for hour, values in grouped.items()
    }


def build_pattern_trailing(
    hourly,
    end_time,
    days=PATTERN_DAYS,
    min_per_hour=7
):
    """
    Build an hourly median pattern from the trailing window.

    Uses only observations in:
        (end_time - days, end_time]

    Returns None if any hour has fewer than min_per_hour observations.
    """

    start_time = end_time - timedelta(days=days)

    by_hour = {
        hour: []
        for hour in range(24)
    }

    for timestamp, value in hourly:
        if start_time < timestamp <= end_time:
            by_hour[timestamp.hour].append(value)

    if any(
        len(values) < min_per_hour
        for values in by_hour.values()
    ):
        return None

    return {
        hour: median(values)
        for hour, values in by_hour.items()
    }


def pattern_forecast(
    pattern,
    reading_time,
    reading_pm25,
    target_time,
    half_life_h=HALF_LIFE_H
):
    """
    Shared forecasting formula used by production and validation.

    The live-reading offset fades toward the hourly historical pattern.
    """

    offset = (
        reading_pm25
        - pattern[reading_time.hour]
    )

    since_h = (
        target_time - reading_time
    ).total_seconds() / 3600

    return max(
        5.0,
        pattern[target_time.hour]
        + 0.5 ** (since_h / half_life_h) * offset
    )


# ============================================================
# LIVE STATION ESTIMATION
# ============================================================

def estimate_now(lat, lon, stations, k=K, grid=None):
    """
    Weighted blend of the k nearest stations using
    distance and freshness decay.
    """

    if not stations:
        return None

    pool = []

    if grid is not None:
        cx = int(math.floor(lat))
        cy = int(math.floor(lon))

        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                pool.extend(
                    grid.get((cx + dx, cy + dy), [])
                )

    if len(pool) < k:
        pool = stations

    pairs = [
        (
            haversine_km(
                lat,
                lon,
                station["lat"],
                station["lon"]
            ),
            station
        )
        for station in pool
    ]

    near = heapq.nsmallest(
        k,
        pairs,
        key=lambda pair: pair[0]
    )

    weights = [
        (
            0.5 ** (distance / HALF_DIST_KM)
        )
        * (
            0.5 ** (
                max(0.0, station["age_min"])
                / FRESHNESS_HALF_LIFE_MIN
            )
        )
        for distance, station in near
    ]

    total_weight = sum(weights) or 1.0

    pm = sum(
        weight * station["pm25"]
        for weight, (_, station) in zip(weights, near)
    ) / total_weight

    return {
        "pm25": pm,
        "nearest_km": near[0][0],

        # Only readings no older than three hours
        # count as live nearby stations.

        "within_5km": sum(
            1
            for distance, station in pairs
            if (
                distance <= 5
                and station["age_min"] <= COVERAGE_FRESH_MIN
            )
        ),

        "median_age_min": median(
            station["age_min"]
            for _, station in near
        ),

        "near": near,
    }


def coverage_label(info):
    level = (
        2 if info["within_5km"] >= 3
        else 1 if info["nearest_km"] <= 8
        else 0
    )

    if info["median_age_min"] > 180:
        level = max(0, level - 1)

    if info["median_age_min"] > 720:
        level = 0

    return ["Poor", "Limited", "Good"][level]


# ============================================================
# HOURLY FORECAST
# ============================================================

def hourly_forecast(info, pattern, now_local, hours=30):
    """
    Generate hourly forecasts using pattern_forecast().

    The same forecasting function is used by validation.
    """

    reading_time = (
        now_local
        - timedelta(minutes=info["median_age_min"])
    )

    base = now_local.replace(
        minute=0,
        second=0,
        microsecond=0
    )

    output = []

    for hour in range(1, hours + 1):
        timestamp = base + timedelta(hours=hour)

        value = pattern_forecast(
            pattern,
            reading_time,
            info["pm25"],
            timestamp
        )

        output.append((timestamp, value))

    return output


def best_slot(fc, window=WINDOW_H, max_horizon_h=24):
    best = None

    if not fc:
        return None

    forecast_start = fc[0][0]

    for index in range(len(fc) - window + 1):
        start = fc[index][0]
        end = fc[index + window - 1][0]

        horizon_h = (end - forecast_start).total_seconds() / 3600

        if horizon_h > max_horizon_h:
            continue

        if (
            start.hour < PRACTICE_START
            or start.hour + window > PRACTICE_END
        ):
            continue

        average = sum(
            value
            for _, value in fc[index:index + window]
        ) / window

        if best is None or average < best[1]:
            best = (start, average)

    return best


# ============================================================
# CURRENT ESTIMATE
# ============================================================

LIVE_MAX_AGE_MIN = 120


def current_estimate(info, pattern, now_local):
    """
    Fresh readings use the live blend.
    Older readings fade toward the hourly pattern.
    """

    if info["median_age_min"] <= LIVE_MAX_AGE_MIN:
        return info["pm25"], "live"

    reading_time = (
        now_local
        - timedelta(minutes=info["median_age_min"])
    )

    offset = (
        info["pm25"]
        - pattern[reading_time.hour]
    )

    fade = 0.5 ** (
        (info["median_age_min"] / 60)
        / HALF_LIFE_H
    )

    return (
        max(
            5.0,
            pattern[now_local.hour] + fade * offset
        ),
        "typical pattern (last reading is old)"
    )


# ============================================================
# CALIBRATION
# ============================================================

def load_calibration(path="calibration.json"):
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def _cdf_ratio(cal, horizon_h, ratio):
    """P(observed / forecast <= ratio), with smooth tail taper."""

    horizons = sorted(
        int(horizon)
        for horizon in cal["horizons"]
    )

    selected = next(
        (h for h in horizons if h >= horizon_h),
        horizons[-1]
    )

    quantiles = cal["ratios"][str(selected)]

    probabilities = [
        percentile / 100
        for percentile in cal["percentiles"]
    ]

    if ratio <= quantiles[0]:
        return max(
            0.0,
            probabilities[0]
            * (ratio / max(0.05, quantiles[0]))
        )

    if ratio >= quantiles[-1]:
        excess = (
            ratio - quantiles[-1]
        ) / max(0.25, quantiles[-1])

        return min(
            1.0,
            probabilities[-1]
            + (
                1.0 - probabilities[-1]
            ) * min(1.0, excess)
        )

    for index in range(1, len(quantiles)):
        if ratio <= quantiles[index]:

            if quantiles[index] == quantiles[index - 1]:
                return probabilities[index]

            fraction = (
                (ratio - quantiles[index - 1])
                / (
                    quantiles[index]
                    - quantiles[index - 1]
                )
            )

            return (
                probabilities[index - 1]
                + fraction * (
                    probabilities[index]
                    - probabilities[index - 1]
                )
            )

    return probabilities[-1]


def forecast_range(cal, forecast, horizon_h, coverage="Good"):
    """
    Temporal prediction interval with measured relative
    spatial adjustment.

    Combined interval has not yet been independently
    validated to 80%.
    """

    horizons = sorted(
        int(horizon)
        for horizon in cal["horizons"]
    )

    selected = next(
        (h for h in horizons if h >= horizon_h),
        horizons[-1]
    )

    quantiles = cal["ratios"][str(selected)]

    low_index = cal["percentiles"].index(10)
    high_index = cal["percentiles"].index(90)

    low_ratio = quantiles[low_index]
    high_ratio = quantiles[high_index]

    low_factor, high_factor = COVERAGE_WIDEN.get(
        coverage,
        (1.0, 1.0)
    )

    low_ratio *= low_factor
    high_ratio *= high_factor

    lower = max(
        5,
        round(forecast * low_ratio)
    )

    upper = max(
        10,
        round(forecast * high_ratio)
    )

    return lower, max(lower, upper)


def category_probs(cal, forecast, horizon_h):
    safe_forecast = max(
        float(forecast),
        1e-9
    )

    p_go = _cdf_ratio(
        cal,
        horizon_h,
        GO_MAX / safe_forecast
    )

    p_le_caution = _cdf_ratio(
        cal,
        horizon_h,
        CAUTION_MAX / safe_forecast
    )

    return {
        "Go": p_go,
        "Caution": max(
            0.0,
            p_le_caution - p_go
        ),
        "Avoid": max(
            0.0,
            1.0 - p_le_caution
        ),
    }


# ============================================================
# RECOMMENDATION LOGIC
# ============================================================

GO_MIN_PROB = 0.60
AVOID_MIN_PROB = 0.50


def decide(probs, coverage="Good"):
    if (
        probs["Go"] >= GO_MIN_PROB
        and coverage != "Poor"
    ):
        return "Go"

    if probs["Avoid"] >= AVOID_MIN_PROB:
        return "Avoid"

    return "Caution"


# ============================================================
# WEATHER SERVICE
# ============================================================

_WEATHER_CACHE = {}
WEATHER_CACHE_TTL = 1800


def check_playability_guard(lat, lon, target_hour_iso):
    """
    Fetch hourly weather.

    Missing data is never treated as favourable weather.
    """

    key = (
        round(lat, 2),
        round(lon, 2)
    )

    try:
        import time

        cached = _WEATHER_CACHE.get(key)
        monotonic_now = time.monotonic()

        if (
            cached
            and monotonic_now - cached["fetched_at"]
            < WEATHER_CACHE_TTL
        ):
            hourly = cached["hourly"]

        else:
            url = (
                "https://api.open-meteo.com/v1/forecast"
                f"?latitude={key[0]}&longitude={key[1]}"
                "&hourly=precipitation_probability,relative_humidity_2m,wind_speed_10m"
                "&timezone=Asia%2FKolkata&forecast_days=3"
            )

            with urllib.request.urlopen(
                url,
                timeout=8
            ) as response:

                data = json.loads(
                    response.read().decode()
                )

            hourly = data.get("hourly")

            if not isinstance(hourly, dict):
                return (
                    "Weather forecast unavailable - "
                    "check local conditions"
                )

            _WEATHER_CACHE[key] = {
                "fetched_at": monotonic_now,
                "hourly": hourly,
            }

        target_hour = (
            target_hour_iso[:13] + ":00"
        )

        times = hourly.get("time", [])

        if target_hour not in times:
            return (
                "Weather forecast unavailable "
                "for selected time"
            )

        index = times.index(target_hour)

        rain_values = hourly.get(
            "precipitation_probability", []
        )

        humidity_values = hourly.get(
            "relative_humidity_2m", []
        )

        wind_values = hourly.get(
            "wind_speed_10m", []
        )

        if not (
            index < len(rain_values)
            and index < len(humidity_values)
            and index < len(wind_values)
        ):
            return (
                "Incomplete weather data — "
                "check local conditions"
            )

        rain = rain_values[index]
        humidity = humidity_values[index]
        wind = wind_values[index]

        if (
            rain is None
            or humidity is None
            or wind is None
        ):
            return (
                "Incomplete weather data — "
                "check local conditions"
            )

        if rain >= 40:
            return (
                f"Rain risk ({rain}% chance) - "
                "check pitch cover"
            )

        if humidity >= 92 and wind < 5.0:
            return (
                "Low-wind fog trap - "
                "smog can spike"
            )

        return "Dry & playable"

    except Exception:
        return (
            "Weather service unavailable - "
            "check local conditions"
        )
