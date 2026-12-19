export interface StationDot {
  name: string;
  lat: number;
  lon: number;
  pm25: number;
  aqi: number;
  category: string;
  age_min: number;
  state: "Live" | "Delayed" | "Stale" | string;
}

export interface GroundInput {
  name: string;
  lat: number;
  lon: number;
}

export interface NearbyStation {
  name: string;
  distance_km: number;
  pm25: number;
  age_min: number;
  state: string;
  is_monitor: boolean;
}

export interface BestSlot {
  start: string;
  end: string;
  forecast_pm25: number;
  forecast_range: [number, number];
  horizon_h: number;
  chances: {
    Go: number;
    Caution: number;
    Avoid: number;
  };
  verdict: "Go" | "Caution" | "Avoid";
  playability: string;
}

export interface HourlyPoint {
  time: string;
  pm25: number;
}

export interface AssessResponse {
  location: { lat: number; lon: number };
  as_of: string;
  now: {
    pm25: number;
    pm25_range: [number, number];
    aqi: number;
    aqi_label: string;
    category: string;
    verdict: "Go" | "Caution" | "Avoid";
    basis: string;
  };
  coverage: {
    label: "Good" | "Limited" | "Poor" | string;
    live_within_5km: number;
    nearest_km: number;
    median_age_min: number;
  };
  stations: NearbyStation[];
  forecast_validated?: boolean;
  best_slot?: BestSlot;
  hourly?: HourlyPoint[];
}

export interface ComparedGround {
  name: string;
  lat: number;
  lon: number;
  now: AssessResponse["now"];
  coverage: AssessResponse["coverage"];
  forecast_validated?: boolean;
  best_slot: Partial<BestSlot>;
  trust_score?: number;
  recommended: boolean;
  reason?: string;
}

export interface CompareResponse {
  as_of: string;
  grounds: ComparedGround[];
}

export class ApiError extends Error {
  status: number;
  retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    if (retryAfter !== undefined) {
      this.retryAfter = retryAfter;
    }
  }
}

export function getApiBaseUrl(): string {
  const raw = import.meta.env["VITE_API_BASE_URL"];
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, "");
  }
  // No env var: call the backend on the same machine that served this page.
  // On the laptop that is localhost; on a phone it is the laptop's Wi-Fi address.
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://127.0.0.1:8000";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(
      "Backend server is offline or unreachable. Start python backend/server.py and retry.",
      503,
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const errMsg =
      body && typeof body["error"] === "string"
        ? body["error"]
        : `Request failed with HTTP ${response.status}`;

    if (response.status === 429) {
      const headerRetry = Number(response.headers.get("Retry-After"));
      const bodyRetry = body && typeof body["retry_after"] === "number" ? body["retry_after"] : NaN;
      const retryAfter = Number.isFinite(bodyRetry)
        ? Math.max(1, Math.round(bodyRetry))
        : Number.isFinite(headerRetry) && headerRetry > 0
          ? Math.round(headerRetry)
          : 15;
      throw new ApiError(errMsg, 429, retryAfter);
    }

    throw new ApiError(errMsg, response.status);
  }

  return body as T;
}

export function fetchStations(): Promise<StationDot[]> {
  return requestJson<StationDot[]>("/api/stations");
}

export function assessLocation(lat: number, lon: number): Promise<AssessResponse> {
  const params = new URLSearchParams({
    lat: lat.toFixed(5),
    lon: lon.toFixed(5),
  });
  return requestJson<AssessResponse>(`/api/assess?${params.toString()}`);
}

export function compareGrounds(grounds: GroundInput[]): Promise<CompareResponse> {
  return requestJson<CompareResponse>("/api/compare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grounds }),
  });
}

export interface HealthResponse {
  ok: boolean;
  stations: number;
  as_of: string;
  snapshot_fetched_utc?: string;
  newest_reading_age_min?: number;
  by_state?: { Live?: number; Delayed?: number; Stale?: number };
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health");
}