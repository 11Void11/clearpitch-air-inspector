
import type { AssessResponse, ComparedGround, GroundInput } from "./api";

export const STORAGE_KEY = "clearpitch_grounds_v2";
export const MAX_GROUNDS = 4;

export interface CityPreset {
  name: string;
  lat: number;
  lon: number;
  zoom: number;
}

export const CITY_PRESETS: CityPreset[] = [
  { name: "Delhi NCR", lat: 28.6139, lon: 77.209, zoom: 10 },
  { name: "Mumbai", lat: 19.076, lon: 72.8777, zoom: 11 },
  { name: "Bengaluru", lat: 12.9716, lon: 77.5946, zoom: 11 },
  { name: "Chennai", lat: 13.0827, lon: 80.2707, zoom: 11 },
  { name: "Kolkata", lat: 22.5726, lon: 88.3639, zoom: 11 },
  { name: "Lucknow", lat: 26.8467, lon: 80.9462, zoom: 11 },
];

export const DEFAULT_GROUNDS: GroundInput[] = [
  { name: "DU North Campus Ground", lat: 28.688, lon: 77.21 },
  { name: "Noida Sec-116 Practice Turf", lat: 28.562, lon: 77.405 },
  { name: "IIT Madras Ground, Chennai", lat: 12.9915, lon: 80.2337 },
];

export const CPCB_CATEGORIES: Array<{
  name: string;
  color: string;
  rgb: [number, number, number];
  range: string;
}> = [
    { name: "Good", color: "#10b981", rgb: [16, 185, 129], range: "0–30" },
    { name: "Satisfactory", color: "#84cc16", rgb: [132, 204, 22], range: "31–60" },
    { name: "Moderate", color: "#f59e0b", rgb: [245, 158, 11], range: "61–90" },
    { name: "Poor", color: "#f97316", rgb: [249, 115, 22], range: "91–120" },
    { name: "Very Poor", color: "#ef4444", rgb: [239, 68, 68], range: "121–250" },
    { name: "Severe", color: "#9333ea", rgb: [147, 51, 234], range: "251+" },
  ];

export function categoryColor(category: string): string {
  const match = CPCB_CATEGORIES.find((item) => item.name === category);
  return match ? match.color : "#475569";
}

export function categoryRgb(category: string): [number, number, number] {
  const match = CPCB_CATEGORIES.find((item) => item.name === category);
  return match ? match.rgb : [71, 85, 105];
}

export function verdictColor(verdict: string): string {
  if (verdict === "Go") return "#10b981";
  if (verdict === "Avoid") return "#e11d48";
  return "#d97706";
}

export function verdictOfPm25(pm: number): "Go" | "Caution" | "Avoid" {
  if (pm <= 60) return "Go";
  if (pm <= 120) return "Caution";
  return "Avoid";
}

export function getTrustTier(
  ground: Pick<ComparedGround, "trust_score" | "coverage">
): {
  label: "High Trust" | "Moderate Trust" | "Low Trust";
  score: number;
  color: string;
  bgTint: string;
} {
  const age = ground.coverage.median_age_min;
  const ageKnown = Number.isFinite(age) && age >= 0;
  const ageMin = ageKnown ? age : Infinity;

  const rawScore =
    typeof ground.trust_score === "number" &&
      Number.isFinite(ground.trust_score)
      ? Math.max(0, Math.min(100, ground.trust_score))
      : ground.coverage.label === "Good"
        ? 85
        : ground.coverage.label === "Limited"
          ? 60
          : 30;

  // Unknown or very old readings must never receive High Trust.
  if (
    ageMin <= 180 &&
    ground.coverage.label === "Good" &&
    rawScore >= 75
  ) {
    return {
      label: "High Trust",
      score: rawScore,
      color: "#047857",
      bgTint: "rgba(16, 185, 129, 0.14)",
    };
  }

  // Readings older than 3 hours cannot receive High Trust.
  if (
    ageMin <= 720 &&
    ground.coverage.label !== "Poor" &&
    rawScore >= 45
  ) {
    const cappedScore =
      ground.coverage.label === "Limited" || ageMin > 180
        ? Math.min(rawScore, 70)
        : rawScore;

    return {
      label: "Moderate Trust",
      score: cappedScore,
      color: "#b45309",
      bgTint: "rgba(245, 158, 11, 0.16)",
    };
  }

  const lowScore =
    ground.coverage.label === "Poor"
      ? Math.min(rawScore, 40)
      : Math.min(rawScore, 40);

  return {
    label: "Low Trust",
    score: lowScore,
    color: "#be123c",
    bgTint: "rgba(225, 29, 72, 0.13)",
  };
}

export function getWindowSmogStatus(
  startIso?: string,
  verdict?: string,
): {
  isCleanWindow: boolean;
  label: string;
  detail: string;
} {
  if (!startIso) {
    return {
      isCleanWindow: false,
      label: "Window Pending",
      detail: "Waiting for a forecast time slot",
    };
  }

  const startH = hourFromIso(startIso);
  const isAfternoon = startH >= 12 && startH <= 16;

  if (isAfternoon) {
    if (verdict === "Avoid") {
      return {
        isCleanWindow: false,
        label: "Elevated PM2.5",
        detail: "The estimated PM2.5 level is in ClearPitch's Avoid band",
      };
    }

    if (verdict === "Caution") {
      return {
        isCleanWindow: false,
        label: "Afternoon Practice Window",
        detail: "The estimated PM2.5 level remains in the Caution band",
      };
    }

    if (verdict === "Go") {
      return {
        isCleanWindow: true,
        label: "Lower-Risk Afternoon Window",
        detail: "The estimated PM2.5 level is within ClearPitch's Go band",
      };
    }

    return {
      isCleanWindow: false,
      label: "Afternoon Practice Window",
      detail: "Selected time falls within the afternoon practice period",
    };
  }

  if (startH < 10) {
    return {
      isCleanWindow: false,
      label: "Morning Practice Window",
      detail: "Selected time falls within the morning period",
    };
  }

  return {
    isCleanWindow: false,
    label: "Transition Practice Window",
    detail: "Selected time falls outside the morning and afternoon periods",
  };
}

export function hourFromIso(iso: string): number {
  const parsed = Number.parseInt(iso.slice(11, 13), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatHour12(hour: number): string {
  const h12 = hour % 12 || 12;
  return `${h12}${hour < 12 ? "a" : "p"}`;
}

export function formatClock(iso: string): string {
  const h = hourFromIso(iso);
  const mins = iso.slice(14, 16) || "00";
  const h12 = h % 12 || 12;
  return `${h12}:${mins} ${h < 12 ? "AM" : "PM"}`;
}

export function formatDay(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatAge(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) {
    return "Age unavailable";
  }

  if (minutes < 60) {
    return `${Math.round(minutes)} min ago`;
  }

  if (minutes < 1440) {
    return `${Math.round(minutes / 60)} h ago`;
  }

  return `${Math.round(minutes / 1440)} d ago`;
}

export function loadSavedGrounds(): GroundInput[] {
  if (typeof window === "undefined") return [...DEFAULT_GROUNDS];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (raw === null) {
      saveGrounds(DEFAULT_GROUNDS);
      return [...DEFAULT_GROUNDS];
    }

    const parsed = JSON.parse(raw) as unknown;

    if (!Array.isArray(parsed)) return [...DEFAULT_GROUNDS];

    return parsed
      .filter(
        (item): item is GroundInput =>
          item !== null &&
          typeof item === "object" &&
          typeof (item as GroundInput).name === "string" &&
          typeof (item as GroundInput).lat === "number" &&
          typeof (item as GroundInput).lon === "number",
      )
      .slice(0, MAX_GROUNDS);
  } catch {
    return [...DEFAULT_GROUNDS];
  }
}

export function saveGrounds(list: GroundInput[]): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(list.slice(0, MAX_GROUNDS)),
    );
  } catch {
    // Ignore storage quota errors in private mode.
  }
}

export function buildTeamCallSummary(
  groundName: string,
  data: AssessResponse,
): string {
  const slot =
    data.forecast_validated === true ? data.best_slot : undefined;

  const nowRange = `${data.now.pm25_range[0]}–${data.now.pm25_range[1]} µg/m³`;

  const lines = [
    `ClearPitch Practice Call — ${groundName || "Selected Ground"}`,
    `Now: ${data.now.verdict} (${data.now.pm25} µg/m³ PM2.5, 80% range ${nowRange}, CPCB AQI ${data.now.aqi} ${data.now.category})`,
  ];

  if (slot) {
    const fcRange = `${slot.forecast_range[0]}–${slot.forecast_range[1]} µg/m³`;

    lines.push(
      `Best 2h Window: ${formatDay(slot.start)}, ${formatClock(slot.start)}–${formatClock(slot.end)} [${slot.verdict}]`,
      `Expected Range: ${fcRange} (${slot.chances.Go}% Go / ${slot.chances.Caution}% Caution / ${slot.chances.Avoid}% Avoid)`,
    );

    if (slot.playability) {
      lines.push(`Playability: ${slot.playability}`);
    }
  }

  if (data.forecast_validated !== true) {
    lines.push(
      "No forecast or practice window is available for this location yet (latest sensor readings only).",
    );
  }

  lines.push(
    `Sensor Coverage: ${data.coverage.label} (${data.coverage.live_within_5km} stations within 5 km, nearest ${data.coverage.nearest_km} km, median reading age ${formatAge(data.coverage.median_age_min)})`,
  );

  return lines.join("\n");
}
