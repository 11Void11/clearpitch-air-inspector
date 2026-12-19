import { useEffect, useState } from "react";
import {
  AlertOctagon,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  ShieldAlert,
  Sun,
} from "lucide-react";

import type { AssessResponse } from "@/lib/api";
import {
  buildTeamCallSummary,
  categoryColor,
  formatAge,
  formatClock,
  formatDay,
  formatHour12,
  getWindowSmogStatus,
  hourFromIso,
  MAX_GROUNDS,
  verdictColor,
  verdictOfPm25,
} from "@/lib/clearpitch";

interface GroundDetailPanelProps {
  groundName: string;
  selectedCoords: { lat: number; lon: number } | null;
  assessment: AssessResponse | null;
  loading: boolean;
  errorMessage: string | null;
  errorStatus: number | null;
  isNewPin: boolean;
  savedCount: number;
  onSaveGround: (name: string) => void;
}

function getValidatedPlayabilityCopy(verdict: "Go" | "Caution" | "Avoid") {
  if (verdict === "Go") {
    return {
      headline: "SAFE TO PLAY",
      body: "Air in the best window is expected to be clean. Full 2-hour net & fielding session good to go.",
      bg: "rgba(16, 185, 129, 0.14)",
      border: "rgba(16, 185, 129, 0.42)",
      text: "#065f46",
      badgeBg: "#10b981",
    };
  }
  if (verdict === "Avoid") {
    return {
      headline: "DO NOT PLAY",
      body: "Heavy smog is expected even in the best window. Move practice to indoor nets or reschedule.",
      bg: "rgba(225, 29, 72, 0.13)",
      border: "rgba(225, 29, 72, 0.38)",
      text: "#881337",
      badgeBg: "#e11d48",
    };
  }
  return {
    headline: "PLAY WITH CAUTION",
    body: "Moderate haze expected in the best window. Keep intense sprints short.",
    bg: "rgba(245, 158, 11, 0.16)",
    border: "rgba(245, 158, 11, 0.45)",
    text: "#78350f",
    badgeBg: "#d97706",
  };
}

function getPlayabilityCopy(
  verdict: "Go" | "Caution" | "Avoid",
  forecastValidated: boolean,
) {
  const base = getValidatedPlayabilityCopy(verdict);
  if (forecastValidated) return { ...base, headline: `BEST WINDOW: ${base.headline}` };

  const nowOnly = {
    Go: {
      headline: "AIR LOOKS CLEAN RIGHT NOW",
      body: "Based on the latest sensor readings only. No forecast or practice window is available for this location yet.",
    },
    Caution: {
      headline: "AIR IS MODERATE RIGHT NOW",
      body: "Based on the latest sensor readings only. No forecast or practice window is available for this location yet.",
    },
    Avoid: {
      headline: "AIR IS POOR RIGHT NOW",
      body: "Based on the latest sensor readings only. No forecast or practice window is available for this location yet.",
    },
  }[verdict];

  return { ...base, ...nowOnly };
}

export function GroundDetailPanel({
  groundName,
  selectedCoords,
  assessment,
  loading,
  errorMessage,
  errorStatus,
  isNewPin,
  savedCount,
  onSaveGround,
}: GroundDetailPanelProps) {
  const [draftName, setDraftName] = useState("");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeBarIdx, setActiveBarIdx] = useState<number | null>(null);

  useEffect(() => {
    setActiveBarIdx(null);
  }, [assessment?.as_of, groundName]);

  const handleCopyCall = async () => {
    if (!assessment) return;
    const summary = buildTeamCallSummary(groundName, assessment);
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSaveSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      setSaveNotice("Enter a ground name before saving.");
      return;
    }
    if (savedCount >= MAX_GROUNDS) {
      setSaveNotice(`You can compare up to ${MAX_GROUNDS} grounds at once. Remove one first.`);
      return;
    }
    setSaveNotice(null);
    onSaveGround(trimmed);
    setDraftName("");
  };

  if (loading && !assessment) {
    return (
      <div className="liquid-glass liquid-widget refract">
        <div className="font-mono-tech text-xs font-semibold uppercase tracking-wider text-[#16324f]">
          Checking Nearby Sensors...
        </div>
        <p className="mt-2 text-sm text-[#425d7c]">
          Evaluating live safety verdict, calibrated 80% PM2.5 range, and afternoon window.
        </p>
      </div>
    );
  }

  if (errorMessage && errorStatus === 400) {
    return (
      <div className="liquid-glass liquid-widget refract">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" />
          <div>
            <h2 className="text-base font-bold text-[#0f2644]">Outside India Coverage Bounds</h2>
            <p className="mt-1 text-sm text-[#425d7c]">{errorMessage}</p>
            <p className="font-mono-tech tabular-nums mt-2 text-xs text-[#425d7c]">
              Valid bounds: Latitude 6°–38° N, Longitude 68°–98° E.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!assessment) {
    return (
      <div className="liquid-glass liquid-widget refract text-center">
        <MapPin className="mx-auto h-7 w-7 text-[#16324f]" />
        <h2 className="mt-2 text-base font-bold text-[#0f2644]">
          Select a Ground or Tap the Map
        </h2>
        <p className="mt-1 text-sm text-[#425d7c]">
          Choose any saved ground above or tap anywhere in India to check if it is safe to play.
        </p>
      </div>
    );
  }

  const { now, coverage, stations } = assessment;
  const forecastValidated = assessment.forecast_validated === true;
  const slot = forecastValidated ? assessment.best_slot : undefined;
  const hourlyAll = forecastValidated ? (assessment.hourly ?? []) : [];
  // Show only the day of the best window so hours never repeat across two days.
  const hourly = slot ? hourlyAll.filter((h) => h.time.slice(0, 10) === slot.start.slice(0, 10)) : hourlyAll;
  const primaryVerdict = slot?.verdict ?? now.verdict;
  const playBanner = getPlayabilityCopy(primaryVerdict, forecastValidated);
  const smogStatus = getWindowSmogStatus(slot?.start);

  const morningPts = hourly.filter((h) => hourFromIso(h.time) < 12);
  const afternoonPts = hourly.filter((h) => hourFromIso(h.time) >= 13 && hourFromIso(h.time) <= 17);
  const morningAvg =
    morningPts.length > 0
      ? Math.round(morningPts.reduce((acc, p) => acc + p.pm25, 0) / morningPts.length)
      : null;
  const afternoonAvg =
    afternoonPts.length > 0
      ? Math.round(afternoonPts.reduce((acc, p) => acc + p.pm25, 0) / afternoonPts.length)
      : null;

  const maxHourlyPm = Math.max(...hourly.map((h) => h.pm25), 1);
  const slotStartH = slot ? hourFromIso(slot.start) : -1;
  const slotEndH = slot ? hourFromIso(slot.end) : -1;
  const activePoint = activeBarIdx !== null ? hourly[activeBarIdx] : undefined;
  const firstHourly = hourly[0];
  const partialDay = firstHourly ? hourFromIso(firstHourly.time) > 6 : false;

  return (
    <div className="space-y-4">
      {/* Ground Playability Brief card */}
      <div className="liquid-glass liquid-widget refract sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#16324f]">
              GROUND PLAYABILITY BRIEF
            </div>
            <h2 className="mt-0.5 text-xl font-extrabold tracking-tight text-[#0f2644]">
              {groundName || "Selected Location"}
            </h2>
            <p className="font-mono-tech tabular-nums mt-0.5 text-xs text-[#425d7c]">
              As of {formatDay(assessment.as_of)}, {formatClock(assessment.as_of)}
              {selectedCoords
                ? ` · ${selectedCoords.lat.toFixed(4)}, ${selectedCoords.lon.toFixed(4)}`
                : ""}
            </p>
          </div>
        </div>

        {/* Plain-English Verdict Banner */}
        <div
          className="mt-4 rounded-[18px] p-4"
          style={{
            backgroundColor: playBanner.bg,
            border: `1px solid ${playBanner.border}`,
            color: playBanner.text,
          }}
        >
          <div className="flex items-start gap-2.5">
            {primaryVerdict === "Go" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            ) : primaryVerdict === "Avoid" ? (
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <div>
              {forecastValidated && slot && (
                <div className="mb-1 text-xs font-bold uppercase tracking-wide">
                  Right now: {now.verdict === "Go" && now.pm25_range[1] > 60 ? "Likely Go" : now.verdict} · Best window: {slot.verdict}
                </div>
              )}
              <div className="text-sm font-extrabold tracking-tight sm:text-base">
                {playBanner.headline} —{" "}
                <span className="font-semibold">{playBanner.body}</span>
              </div>

              {slot && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold text-white"
                    style={{ backgroundColor: playBanner.badgeBg }}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      Best Window: {formatClock(slot.start)} – {formatClock(slot.end)}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2.5 py-1 font-semibold text-[#0f2644]">
                    <Sun className="h-3.5 w-3.5 text-[#d97706]" />
                    Afternoon air is usually cleaner
                    {morningAvg !== null && afternoonAvg !== null && morningAvg > afternoonAvg
                      ? ` (${morningAvg} → ${afternoonAvg} µg/m³)`
                      : ""}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Secondary Supporting Metrics */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <div className="ios-glass-soft rounded-2xl p-3">
            <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
              Current PM2.5
            </div>
            <div className="tabular-nums mt-0.5 text-lg font-extrabold text-[#0f2644]">
              {now.pm25} <span className="text-xs font-semibold text-[#425d7c]">µg/m³</span>
            </div>
            <div className="font-mono-tech tabular-nums text-[11px] text-[#425d7c]">
              Estimated range: {now.pm25_range[0]}–{now.pm25_range[1]}
            </div>
          </div>

          <div className="ios-glass-soft rounded-2xl p-3">
            <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
              CPCB AQI Scale
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="tabular-nums text-lg font-extrabold text-[#0f2644]">{now.aqi}</span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                style={{ backgroundColor: categoryColor(now.category) }}
              >
                {now.category}
              </span>
            </div>
            <div className="font-mono-tech text-[11px] text-[#425d7c]">
              Now: {now.verdict === "Go" && now.pm25_range[1] > 60 ? "Likely Go" : now.verdict}
            </div>
          </div>

          <div className="ios-glass-soft col-span-2 rounded-2xl p-3 sm:col-span-1">
            <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
              Sensor Trust
            </div>
            <div className="mt-0.5 text-sm font-extrabold text-[#0f2644]">{coverage.label}</div>
            <div className="font-mono-tech tabular-nums text-[11px] text-[#425d7c]">
              {coverage.nearest_km} km · {formatAge(coverage.median_age_min)}
            </div>
          </div>
        </div>

        {(now.basis !== "live" || coverage.label === "Poor") && (
          <div className="mt-3 rounded-2xl bg-amber-500/12 px-3.5 py-2 text-xs text-amber-950">
            {now.basis !== "live" && (
              <div>
                {forecastValidated
                  ? "Nearby readings are delayed, so current conditions blend the daily pattern."
                  : "Showing the latest sensor readings. No daily pattern or forecast is available for this location yet. Check sensor ages below."}
              </div>
            )}
            {coverage.label === "Poor" && (
              <div>
                Few live sensors nearby — the 80% uncertainty range is widened accordingly.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Clean Afternoon Window card + clickable hourly bars */}
      {slot && (
        <div className="liquid-glass liquid-widget refract sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#16324f]">
                {smogStatus.label}
              </div>
              <div className="tabular-nums mt-0.5 text-lg font-extrabold text-[#0f2644]">
                {formatDay(slot.start)}, {formatClock(slot.start)} – {formatClock(slot.end)}
              </div>
              <p className="tabular-nums mt-1 text-xs text-[#425d7c]">
                Estimated range:{" "}
                <strong className="font-mono-tech text-[#0f2644]">
                  {slot.forecast_range[0]}–{slot.forecast_range[1]} µg/m³
                </strong>{" "}
                · {slot.horizon_h}h ahead ·{" "}
                <span className="font-semibold text-[#16324f]">{slot.playability}</span>
              </p>
            </div>
            <span
              className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white"
              style={{ backgroundColor: verdictColor(slot.verdict) }}
            >
              {slot.verdict}
            </span>
          </div>

          {/* Stacked Go | Caution | Avoid probabilities */}
          <div className="mt-4">
            <div className="font-mono-tech tabular-nums mb-1.5 flex flex-wrap justify-between gap-1 text-[11px] font-semibold text-[#425d7c]">
              <span>Outcome Chances</span>
              <span>
                Go {slot.chances.Go}% · Caution {slot.chances.Caution}% · Avoid {slot.chances.Avoid}%
              </span>
            </div>
            <div className="flex h-6 w-full overflow-hidden rounded-full border border-white/80 bg-white/40 text-[11px] font-bold text-white shadow-inner">
              {(["Go", "Caution", "Avoid"] as const).map((key) => {
                const pct = slot.chances[key];
                if (pct <= 0) return null;
                return (
                  <div
                    key={key}
                    className="font-mono-tech tabular-nums flex items-center justify-center whitespace-nowrap px-1"
                    style={{ width: `${pct}%`, backgroundColor: verdictColor(key) }}
                  >
                    {pct >= 14 ? `${key} ${pct}%` : `${pct}%`}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive hourly bars (6a–6p) */}
          {hourly.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tech text-[11px] font-semibold uppercase text-[#425d7c]">
                  Hourly Air Quality · {formatDay(slot.start)}{partialDay ? " · remaining hours" : ""}
                </span>
                {activePoint ? (
                  <span className="ios-glass-soft font-mono-tech tabular-nums inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-[#0f2644]">
                    <span>{formatClock(activePoint.time)}:</span>
                    <span>{activePoint.pm25} µg/m³</span>
                    <span
                      className="rounded-full px-1.5 py-0.2 text-[10px] font-bold text-white"
                      style={{
                        backgroundColor: verdictColor(verdictOfPm25(activePoint.pm25)),
                      }}
                    >
                      {verdictOfPm25(activePoint.pm25)}
                    </span>
                  </span>
                ) : (
                  <span className="font-mono-tech text-[11px] text-[#425d7c]">
                    Hover or tap bars for hour details
                  </span>
                )}
              </div>

              <div className="ios-glass-soft relative flex h-32 items-end gap-1.5 rounded-2xl px-3 pt-7 pb-2">
                {hourly.map((point, idx) => {
                  const h = hourFromIso(point.time);
                  const isBest = h >= slotStartH && h < slotEndH;
                  const isActive = activeBarIdx === idx;
                  const pctHeight = Math.max(12, Math.round((point.pm25 / maxHourlyPm) * 100));
                  const barVerdict = verdictOfPm25(point.pm25);

                  return (
                    <button
                      key={point.time}
                      type="button"
                      onMouseEnter={() => setActiveBarIdx(idx)}
                      onMouseLeave={() => setActiveBarIdx(null)}
                      onFocus={() => setActiveBarIdx(idx)}
                      onBlur={() => setActiveBarIdx(null)}
                      onClick={() => setActiveBarIdx((prev) => (prev === idx ? null : idx))}
                      aria-label={`${formatClock(point.time)}: ${point.pm25} µg/m³ (${barVerdict})`}
                      className={`relative flex-1 cursor-pointer rounded-t-md transition-all focus:outline-none ${isBest
                        ? "ring-2 ring-[#0f2644] ring-offset-1"
                        : isActive
                          ? "ring-2 ring-[#16324f] ring-offset-1"
                          : "opacity-85 hover:opacity-100"
                        }`}
                      style={{
                        height: `${pctHeight}%`,
                        backgroundColor: verdictColor(barVerdict),
                      }}
                    >
                      {isActive && (
                        <div className="font-mono-tech tabular-nums pointer-events-none absolute -top-8 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#0f2644] px-2 py-0.5 text-[10px] font-semibold text-white shadow-md">
                          {formatHour12(h)} · {point.pm25} ({barVerdict})
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-1.5 flex gap-1.5 px-3">
                {hourly.map((point, idx) => {
                  const h = hourFromIso(point.time);
                  const isBest = h >= slotStartH && h < slotEndH;
                  const isActive = activeBarIdx === idx;
                  return (
                    <span
                      key={point.time}
                      className={`font-mono-tech tabular-nums flex-1 text-center text-[10px] ${isBest || isActive ? "font-bold text-[#0f2644]" : "text-[#425d7c]"
                        }`}
                    >
                      {formatHour12(h)}
                    </span>
                  );
                })}
              </div>

              <div className="font-mono-tech mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#425d7c]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f2644]">
                  <span className="inline-block h-2.5 w-2.5 rounded-xs border-2 border-[#0f2644] bg-white" />
                  Best 2h Window
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-[#10b981]" /> Go (&le;60)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-[#d97706]" /> Caution (61–120)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-[#e11d48]" /> Avoid (&gt;120)
                </span>
              </div>
            </div>
          )}

          <div className="mt-4">
            <button
              type="button"
              onClick={handleCopyCall}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#16324f] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0c1f33]"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied Practice Call!" : "Copy Practice Call for Team"}
            </button>
          </div>
        </div>
      )}

      {/* Save Ground form when tapping a new map pin */}
      {isNewPin && (
        <div className="liquid-glass liquid-widget refract">
          <div className="font-mono-tech tabular-nums mb-2 text-xs font-semibold uppercase text-[#16324f]">
            Save Ground to Compare ({savedCount}/{MAX_GROUNDS})
          </div>
          <form onSubmit={handleSaveSubmit} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Name this ground (e.g., Campus Oval)"
              maxLength={40}
              className="min-h-[44px] flex-1 rounded-full border border-white/85 bg-white/75 px-4 py-2 text-sm text-[#0f2644] placeholder:text-[#425d7c] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16324f]"
            />
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#16324f] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0c1f33]"
            >
              <BookmarkPlus className="h-4 w-4" />
              Save Ground
            </button>
          </form>
          {saveNotice && <p className="mt-2 text-xs font-medium text-[#e11d48]">{saveNotice}</p>}
        </div>
      )}

      {/* Nearby sensor freshness table */}
      <div className="liquid-glass liquid-widget refract sm:p-6">
        <h3 className="text-sm font-bold text-[#0f2644]">Nearby Sensors &amp; Freshness</h3>
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="font-mono-tech border-b border-[#0f2644]/10 text-[11px] uppercase text-[#425d7c]">
                <th className="py-2 pr-2">Station</th>
                <th className="px-2 py-2">km</th>
                <th className="px-2 py-2">PM2.5</th>
                <th className="py-2 pl-2">Reading</th>
              </tr>
            </thead>
            <tbody>
              {stations.map((st, idx) => (
                <tr
                  key={`${st.name}-${idx}`}
                  className="border-b border-[#0f2644]/6 last:border-b-0"
                >
                  <td className="py-2 pr-2 font-medium text-[#0f2644]">{st.name}</td>
                  <td className="font-mono-tech tabular-nums px-2 py-2 text-[#425d7c]">
                    {st.distance_km}
                  </td>
                  <td className="font-mono-tech tabular-nums px-2 py-2 font-semibold text-[#0f2644]">
                    {st.pm25}
                  </td>
                  <td className="font-mono-tech tabular-nums py-2 pl-2 text-[#425d7c]">
                    {formatAge(st.age_min)} ({st.state})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-[#425d7c]">
          Nearby stations can disagree sharply; ClearPitch shows calibrated 80% ranges rather than
          single-number guesswork.
        </p>
      </div>
    </div>
  );
}