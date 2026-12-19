
import {
  MapPinPlus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Wind,
  X,
} from "lucide-react";

import type { BestSlot, ComparedGround, GroundInput } from "@/lib/api";
import {
  formatAge,
  formatClock,
  formatDay,
  getTrustTier,
  getWindowSmogStatus,
  MAX_GROUNDS,
  verdictColor,
} from "@/lib/clearpitch";

interface GroundComparePanelProps {
  savedGrounds: GroundInput[];
  comparedGrounds: ComparedGround[];
  loading: boolean;
  selectedIdx: number;
  onSelectGround: (idx: number, ground: GroundInput) => void;
  onRemoveGround: (idx: number) => void;
  onRestoreDefaults: () => void;
  onAddFromMap: () => void;
}

export function GroundComparePanel({
  savedGrounds,
  comparedGrounds,
  loading,
  selectedIdx,
  onSelectGround,
  onRemoveGround,
  onRestoreDefaults,
  onAddFromMap,
}: GroundComparePanelProps) {
  return (
    <section
      className="liquid-glass liquid-widget sm:p-6"
      aria-label="Saved Practice Grounds"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold tracking-tight text-[#0f2644] sm:text-lg">
            Saved Practice Grounds{" "}
            <span className="tabular-nums font-semibold text-[#425d7c]">
              (Compare up to {MAX_GROUNDS})
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-[#425d7c]">
            Compare estimated PM2.5 risk, sensor coverage and reading freshness.
          </p>
          <p className="mt-0.5 text-[11px] text-[#425d7c]">
            Ranking compares forecast windows, so it only includes cities with a validated forecast.
            Other cities show their latest readings and are not ranked.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddFromMap}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#005ec2] sm:min-h-[36px]"
          >
            <MapPinPlus className="h-3.5 w-3.5" />
            + Add Ground from Map
          </button>

          <button
            type="button"
            onClick={onRestoreDefaults}
            className="ios-glass-soft inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#0f2644] transition-colors hover:bg-white/80 sm:min-h-[36px]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Grounds
          </button>
        </div>
      </div>

      {savedGrounds.length === 0 ? (
        <div className="ios-glass-soft rounded-[18px] p-5 text-sm text-[#425d7c]">
          No saved grounds yet. Tap{" "}
          <button
            type="button"
            onClick={onAddFromMap}
            className="font-semibold text-[#0071e3] underline underline-offset-2"
          >
            + Add Ground from Map
          </button>{" "}
          to drop a pin anywhere in India and save up to {MAX_GROUNDS} grounds.
        </div>
      ) : loading && comparedGrounds.length === 0 ? (
        <div className="ios-glass-soft rounded-[18px] p-5 font-mono-tech text-xs text-[#425d7c]">
          Evaluating saved grounds and sensor trust...
        </div>
      ) : comparedGrounds.length === 0 ? (
        <div className="ios-glass-soft rounded-[18px] p-5 text-sm text-[#425d7c]">
          Ground comparison is unavailable while the backend is offline.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {comparedGrounds.map((item, idx) => {
            // Only an explicit true counts as a validated forecast.
            const forecastValidated = item.forecast_validated === true;

            // Unvalidated grounds never read forecast fields.
            const bs: Partial<BestSlot> = forecastValidated
              ? item.best_slot
              : {};

            const trust = getTrustTier(item);

            // Check sensor age before displaying the current verdict.
            const age = item.coverage.median_age_min;
            const ageKnown =
              Number.isFinite(age) && age >= 0;

            const currentDataDelayed =
              !ageKnown || age > 180;

            // Current verdict is kept separate from the forecast verdict.
            const nowVerdict = item.now.verdict ?? "Caution";

            // Delayed data may downgrade Go to Caution, but must never hide Caution or Avoid.
            const slotVerdict = forecastValidated
              ? (bs.verdict ?? nowVerdict)
              : currentDataDelayed && nowVerdict === "Go"
                ? "Caution"
                : nowVerdict;

            const nowWord = ageKnown && age < 120 ? "Now" : "Latest";
            const statusLabel = forecastValidated
              ? slotVerdict
              : currentDataDelayed
                ? nowVerdict === "Go"
                  ? "Data Delayed"
                  : `${nowWord}: ${nowVerdict} · delayed`
                : `${nowWord}: ${nowVerdict === "Go" && item.now.pm25_range[1] > 60 ? "Likely Go" : nowVerdict}`;

            const horizonKnown =
              typeof bs.horizon_h === "number" &&
              Number.isFinite(bs.horizon_h);

            const horizonSupported =
              horizonKnown && bs.horizon_h! <= 24;

            const hasValidRange =
              Array.isArray(bs.forecast_range) &&
              bs.forecast_range.length === 2 &&
              bs.forecast_range.every(
                (value) => Number.isFinite(value),
              );

            const hasForecast =
              typeof bs.forecast_pm25 === "number" &&
              Number.isFinite(bs.forecast_pm25);

            const rangeText = hasValidRange
              ? `${bs.forecast_range![0]}–${bs.forecast_range![1]} µg/m³`
              : hasForecast
                ? `~${bs.forecast_pm25} µg/m³`
                : `${item.now.pm25_range[0]}–${item.now.pm25_range[1]} µg/m³`;

            const showCalibratedRange =
              forecastValidated && horizonSupported && hasValidRange;

            const isSelected = idx === selectedIdx;

            const smogWindow = getWindowSmogStatus(
              bs.start,
              slotVerdict,
            );

            const freshnessLabel = !ageKnown
              ? "Age unavailable"
              : age < 120
                ? "Live readings"
                : age <= 1440
                  ? "Delayed readings"
                  : "Stale readings";

            const freshnessColor = !ageKnown
              ? "text-slate-600 bg-slate-100"
              : age < 120
                ? "text-emerald-800 bg-emerald-500/10"
                : age <= 1440
                  ? "text-amber-900 bg-amber-500/15"
                  : "text-rose-800 bg-rose-500/10";

            const ground: GroundInput = {
              name: item.name,
              lat: item.lat,
              lon: item.lon,
            };

            return (
              <article
                key={`${item.name}-${item.lat}-${item.lon}-${idx}`}
                className={`glass-tile relative flex flex-col rounded-[18px] ${item.recommended
                  ? "border border-[#f59e0b]/60 bg-amber-50/45"
                  : ""
                  } ${isSelected ? "is-selected" : ""}`}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectGround(idx, ground)}
                  className="flex w-full flex-1 flex-col justify-between rounded-[18px] p-4 pr-12 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0071e3]"
                >
                  <div>
                    <div className="min-w-0">
                      {item.recommended && (
                        <span className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#92400e]">
                          <Sparkles className="h-3 w-3 text-[#d97706]" />
                          {trust.label === "Low Trust"
                            ? "Best forecast · Low Trust"
                            : "Best forecast window"}
                        </span>
                      )}

                      <h3 className="text-sm font-bold leading-snug text-[#0f2644]">
                        {item.name}
                      </h3>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                        style={{
                          backgroundColor: verdictColor(slotVerdict),
                        }}
                      >
                        {statusLabel}
                      </span>

                      <span className="font-mono-tech tabular-nums text-xs font-semibold text-[#0f2644]">
                        {!forecastValidated
                          ? `Current range: ${item.now.pm25_range[0]}–${item.now.pm25_range[1]} µg/m³`
                          : showCalibratedRange
                            ? `Estimated range: ${rangeText}`
                            : hasForecast
                              ? `Forecast: ${rangeText}`
                              : `Current range: ${rangeText}`}
                      </span>
                    </div>

                    {forecastValidated && !horizonKnown && (
                      <p className="mt-1.5 text-[10px] font-medium text-amber-800">
                        Forecast calibration status unavailable.
                      </p>
                    )}

                    {forecastValidated && horizonKnown && !horizonSupported && (
                      <p className="mt-1.5 text-[10px] font-medium text-amber-800">
                        Calibrated range unavailable beyond 24 hours
                        ({Math.round(bs.horizon_h!)}h horizon).
                      </p>
                    )}

                    {forecastValidated && bs.start && bs.end ? (
                      <div className="mt-2 text-xs font-semibold text-[#0f2644] tabular-nums">
                        {formatDay(bs.start)}, {formatClock(bs.start)} –{" "}
                        {formatClock(bs.end)}
                      </div>
                    ) : (
                      <div className="mt-2 text-xs font-semibold text-[#425d7c]">
                        {forecastValidated
                          ? "No daytime slot available"
                          : "Forecast not available for this city"}
                      </div>
                    )}

                    {forecastValidated && (
                      <div
                        className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold ${smogWindow.isCleanWindow
                          ? "bg-emerald-500/12 text-emerald-800"
                          : "bg-amber-500/15 text-amber-900"
                          }`}
                      >
                        {smogWindow.isCleanWindow ? (
                          <Sun className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <Wind className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        )}
                        <span>{smogWindow.label}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 border-t border-[#0f2644]/10 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold"
                        style={{
                          backgroundColor: trust.bgTint,
                          color: trust.color,
                        }}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {trust.label}
                      </span>

                      <span className="font-mono-tech tabular-nums text-[#425d7c]">
                        {item.coverage.nearest_km} km away
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${freshnessColor}`}
                      >
                        {freshnessLabel}
                      </span>

                      <span className="font-mono-tech tabular-nums text-[10px] text-[#425d7c]">
                        {formatAge(age)}
                      </span>
                    </div>

                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0f2644]/10">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${trust.score}%`,
                          backgroundColor: trust.color,
                        }}
                      />
                    </div>

                    {item.reason && (
                      <p className="mt-2 text-[11px] leading-relaxed text-[#425d7c]">
                        {item.reason}
                      </p>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  title={`Remove ${item.name}`}
                  onClick={() => onRemoveGround(idx)}
                  className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/55 text-[#425d7c] transition-colors hover:bg-white/90 hover:text-[#0f2644] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]"
                >
                  <X className="h-4 w-4" />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
