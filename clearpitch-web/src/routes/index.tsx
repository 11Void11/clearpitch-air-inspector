import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Clock, Map as MapIcon, RefreshCw, Scale } from "lucide-react";

import { ClearPitchMap, isInsideIndia } from "@/components/ClearPitchMap";
import { LocationSearch, type SearchPlace } from "@/components/LocationSearch";
import { GroundComparePanel } from "@/components/GroundComparePanel";
import { GroundDetailPanel } from "@/components/GroundDetailPanel";
import { MascotSplash } from "@/components/MascotSplash";
import { PixelSnowCanvas } from "@/components/PixelSnowCanvas";
import {
  ApiError,
  assessLocation,
  compareGrounds,
  fetchHealth,
  fetchStations,
  type AssessResponse,
  type HealthResponse,
  type ComparedGround,
  type GroundInput,
  type StationDot,
} from "@/lib/api";
import {
  DEFAULT_GROUNDS,
  formatAge,
  loadSavedGrounds,
  MAX_GROUNDS,
  saveGrounds,
} from "@/lib/clearpitch";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: "ClearPitch — Winter Smog Practice Planner" }],
  }),
  component: ClearPitchApp,
});

type MobileTab = "compare" | "map" | "detail";

function PipelineChip({ health, nowMs }: { health: HealthResponse | null; nowMs: number }) {
  if (!health?.snapshot_fetched_utc || nowMs === 0) return null;
  const fetchedMs = Date.parse(health.snapshot_fetched_utc);
  if (!Number.isFinite(fetchedMs)) return null;
  const ageMin = Math.max(0, Math.round((nowMs - fetchedMs) / 60000));

  return (
    <span
      title="EventBridge runs the fetch Lambda every hour; each run saves a snapshot to DynamoDB"
      className="liquid-glass liquid-pill font-mono-tech tabular-nums py-1.5 px-3.5 text-[11px] text-[#0d1b2a]"
    >
      <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
      Data fetched {formatAge(ageMin)} · AWS data pipeline active
    </span>
  );
}

function ClearPitchApp() {
  const [showSplash, setShowSplash] = useState(true);
  const [mobileTab, setMobileTab] = useState<MobileTab>("compare");

  const [stations, setStations] = useState<StationDot[]>([]);
  const [stationsStatus, setStationsStatus] = useState<"loading" | "ready" | "offline">("loading");

  const [savedGrounds, setSavedGrounds] = useState<GroundInput[]>(() => [...DEFAULT_GROUNDS]);
  const [comparedGrounds, setComparedGrounds] = useState<ComparedGround[]>([]);
  const [compareLoading, setCompareLoading] = useState(true);

  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [selectedLocation, setSelectedLocation] = useState<{
    name: string;
    lat: number;
    lon: number;
    isNew: boolean;
  } | null>(null);
  const [mapFocus, setMapFocus] = useState<{ lat: number; lon: number; zoom?: number } | null>({
    lat: 28.6139,
    lon: 77.209,
    zoom: 10,
  });

  const [assessment, setAssessment] = useState<AssessResponse | null>(null);
  const [assessLoading, setAssessLoading] = useState(false);

  const [rateLimitSeconds, setRateLimitSeconds] = useState<number>(0);
  const [backendOffline, setBackendOffline] = useState(false);
  const [detailError, setDetailError] = useState<{ message: string; status: number } | null>(null);

  const handleApiError = useCallback((err: unknown, forDetail = false) => {
    if (err instanceof ApiError) {
      if (err.status === 429) {
        setRateLimitSeconds(err.retryAfter ?? 15);
        return;
      }
      if (err.status >= 500 || err.status === 503) {
        setBackendOffline(true);
        return;
      }
      if (forDetail && err.status === 400) {
        setDetailError({ message: err.message, status: 400 });
        return;
      }
    }
    setBackendOffline(true);
  }, []);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const h = await fetchHealth();
        if (!cancelled) setHealth(h);
      } catch {
        if (!cancelled) setHealth(null);
      }
    };
    void load();
    setNowMs(Date.now());
    const pollId = window.setInterval(() => void load(), 5 * 60 * 1000);
    const tickId = window.setInterval(() => setNowMs(Date.now()), 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, []);

  useEffect(() => {
    if (rateLimitSeconds <= 0) return;
    const id = window.setInterval(() => {
      setRateLimitSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [rateLimitSeconds]);

  const loadStationDots = useCallback(async () => {
    setStationsStatus("loading");
    try {
      const list = await fetchStations();
      setStations(list);
      setStationsStatus("ready");
      setBackendOffline(false);
    } catch (err) {
      setStationsStatus("offline");
      handleApiError(err);
    }
  }, [handleApiError]);

  const loadComparison = useCallback(
    async (grounds: GroundInput[]) => {
      if (grounds.length === 0) {
        setComparedGrounds([]);
        setCompareLoading(false);
        return;
      }
      setCompareLoading(true);
      try {
        const res = await compareGrounds(grounds);
        setComparedGrounds(res.grounds ?? []);
        setBackendOffline(false);
      } catch (err) {
        handleApiError(err);
      } finally {
        setCompareLoading(false);
      }
    },
    [handleApiError],
  );

  const inspectGround = useCallback(
    async (name: string, lat: number, lon: number, isNew: boolean) => {
      setSelectedLocation({ name, lat, lon, isNew });
      setDetailError(null);
      setAssessLoading(true);
      try {
        const res = await assessLocation(lat, lon);
        setAssessment(res);
        setBackendOffline(false);
      } catch (err) {
        handleApiError(err, true);
      } finally {
        setAssessLoading(false);
      }
    },
    [handleApiError],
  );

  useEffect(() => {
    const initial = loadSavedGrounds();
    setSavedGrounds(initial);
    void loadStationDots();
    void loadComparison(initial);

    const first = initial[0];
    if (first) {
      setSelectedIdx(0);
      setMapFocus({ lat: first.lat, lon: first.lon, zoom: 11 });
      void inspectGround(first.name, first.lat, first.lon, false);
    }
  }, [inspectGround, loadComparison, loadStationDots]);

  const handleRetryAll = () => {
    setBackendOffline(false);
    setDetailError(null);
    void loadStationDots();
    void loadComparison(savedGrounds);
    if (selectedLocation) {
      void inspectGround(
        selectedLocation.name,
        selectedLocation.lat,
        selectedLocation.lon,
        selectedLocation.isNew,
      );
    }
  };

  const handleSelectSaved = (idx: number, ground: GroundInput) => {
    setSelectedIdx(idx);
    setMapFocus({ lat: ground.lat, lon: ground.lon, zoom: 11 });
    setMobileTab("detail");
    void inspectGround(ground.name, ground.lat, ground.lon, false);
  };

  const handleRemoveSaved = (idx: number) => {
    const updated = savedGrounds.filter((_, i) => i !== idx);
    saveGrounds(updated);
    setSavedGrounds(updated);
    const nextIdx = updated.length > 0 ? Math.min(selectedIdx, updated.length - 1) : -1;
    setSelectedIdx(nextIdx);
    void loadComparison(updated);
    const nextGround = nextIdx >= 0 ? updated[nextIdx] : undefined;
    if (nextGround) {
      setMapFocus({ lat: nextGround.lat, lon: nextGround.lon, zoom: 11 });
      void inspectGround(nextGround.name, nextGround.lat, nextGround.lon, false);
    }
  };

  const handleRestoreDefaults = () => {
    const defaults = [...DEFAULT_GROUNDS];
    saveGrounds(defaults);
    setSavedGrounds(defaults);
    setSelectedIdx(0);
    void loadComparison(defaults);
    const first = defaults[0];
    if (first) {
      setMapFocus({ lat: first.lat, lon: first.lon, zoom: 11 });
      void inspectGround(first.name, first.lat, first.lon, false);
    }
  };

  const handleAddFromMap = () => {
    setMobileTab("map");
    if (typeof document !== "undefined") {
      document
        .getElementById("india-map-section")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleMapSelect = (lat: number, lon: number, label: string, isNew: boolean) => {
    setSelectedIdx(-1);
    setMobileTab("detail");
    void inspectGround(label, lat, lon, isNew);
  };

  const handleSearchSelect = (place: SearchPlace) => {
    setSelectedIdx(-1);
    setMapFocus({ lat: place.lat, lon: place.lon, zoom: 14 });
    setMobileTab("detail");
    void inspectGround(place.label, place.lat, place.lon, true);
  };

  const handleSaveNewGround = (name: string) => {
    if (!selectedLocation || savedGrounds.length >= MAX_GROUNDS) return;
    const nextList = [
      ...savedGrounds,
      { name, lat: selectedLocation.lat, lon: selectedLocation.lon },
    ];
    saveGrounds(nextList);
    setSavedGrounds(nextList);
    const newIdx = nextList.length - 1;
    setSelectedIdx(newIdx);
    setSelectedLocation((prev) => (prev ? { ...prev, name, isNew: false } : prev));
    void loadComparison(nextList);
  };

  const handleMobileTabChange = (tab: MobileTab) => {
    setMobileTab(tab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleCloseSplash = useCallback(() => {
    setShowSplash(false);
  }, []);

  return (
    <div className="relative min-h-screen pb-8 min-[900px]:pb-10">
      <svg
        width="0"
        height="0"
        style={{ position: "absolute", pointerEvents: "none" }}
        aria-hidden="true"
      >
        <defs>
          <filter
            id="ios26-liquid-refract"
            x="-10%"
            y="-10%"
            width="120%"
            height="120%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.012 0.012"
              numOctaves={2}
              seed={14}
              result="noise"
            />
            <feGaussianBlur in="noise" stdDeviation={3} result="smooth-map" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="smooth-map"
              scale={18}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      <PixelSnowCanvas zIndexClass={showSplash ? "z-[25]" : "z-[1]"} />
      {showSplash && <MascotSplash onDone={handleCloseSplash} />}

      <div className="relative z-10 mx-auto max-w-7xl px-3 pt-4 sm:px-6 sm:pt-6">
        {/* Liquid Glass Hero Header */}
        <header className="liquid-glass liquid-widget refract mb-4 flex flex-col justify-between gap-4 sm:p-6 min-[900px]:flex-row min-[900px]:items-center">
          <div>
            <div className="flex flex-col items-start gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="liquid-glass liquid-pill refract font-mono-tech py-1.5 px-3.5 text-[11px] uppercase tracking-wider text-[#16324f]">
                  India Winter Cricket
                </span>

                <span className="liquid-glass liquid-pill refract inline-flex items-center gap-2 font-mono-tech tabular-nums py-1.5 px-3.5 text-[11px] text-[#0d1b2a]">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  {health ? `${health.stations.toLocaleString()} stations tracked` : "Loading station count..."}
                </span>
              </div>

              <PipelineChip health={health} nowMs={nowMs} />
            </div>

            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-[#0d1b2a] sm:text-4xl">
              CLEARPITCH
            </h1>
            <p className="mt-1 max-w-2xl text-sm font-medium text-[#3b5778]">
              Near real-time air safety, sensor trust, and afternoon practice windows for campus cricket.
            </p>
          </div>

          <div className="ios-glass-soft grid grid-cols-3 divide-x divide-[#0d1b2a]/10 rounded-[18px] px-4 py-3 sm:min-w-[340px]">
            <div className="pr-3">
              <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
                Window
              </div>
              <div className="tabular-nums mt-0.5 text-sm font-bold text-[#0d1b2a]">
                2-Hour Slots
              </div>
            </div>
            <div className="px-3">
              <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
                Coverage
              </div>
              <div className="mt-0.5 text-sm font-bold text-[#0d1b2a]">All India</div>
            </div>
            <div className="pl-3">
              <div className="font-mono-tech text-[10px] font-semibold uppercase text-[#425d7c]">
                Scale
              </div>
              <div className="mt-0.5 text-sm font-bold text-[#0d1b2a]">CPCB PM2.5</div>
            </div>
          </div>
        </header>

        <div className="relative z-30 mb-4">
          <LocationSearch
            isInsideIndia={isInsideIndia}
            onSelectPlace={handleSearchSelect}
          />
        </div>

        {/* Rate-Limit 429 Banner */}
        {rateLimitSeconds > 0 && (
          <div
            role="alert"
            className="ios-glass mb-4 flex flex-wrap items-center justify-between gap-2 border-amber-400/60 bg-amber-100/75 px-5 py-3.5 text-sm text-amber-950"
          >
            <div className="flex items-center gap-2 font-semibold">
              <Clock className="h-4 w-4 shrink-0" />
              <span>
                Too many pitch checks (HTTP 429). Retry in{" "}
                <span className="font-mono-tech tabular-nums font-bold">{rateLimitSeconds}s</span>.
              </span>
            </div>
          </div>
        )}

        {/* Offline / 503 Banner */}
        {backendOffline && (
          <div
            role="alert"
            className="ios-glass mb-4 flex flex-wrap items-center justify-between gap-3 border-rose-400/60 bg-rose-100/75 px-5 py-3.5 text-sm text-rose-950"
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Live air-quality data is unavailable right now. Check your connection and tap Retry.
              </span>
            </div>
            <button
              type="button"
              onClick={handleRetryAll}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#e11d48] px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#be123c] sm:min-h-[36px]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* Saved Practice Grounds Comparison */}
        <div className={`mb-4 ${mobileTab === "compare" ? "block" : "hidden min-[900px]:block"}`}>
          <GroundComparePanel
            savedGrounds={savedGrounds}
            comparedGrounds={comparedGrounds}
            loading={compareLoading}
            selectedIdx={selectedIdx}
            onSelectGround={handleSelectSaved}
            onRemoveGround={handleRemoveSaved}
            onRestoreDefaults={handleRestoreDefaults}
            onAddFromMap={handleAddFromMap}
          />
        </div>

        {/* Two-column Map + Playability Detail workspace */}
        <main className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-[1.06fr_0.94fr]">
          <section className={`min-w-0 min-[900px]:sticky min-[900px]:top-4 min-[900px]:self-start ${mobileTab === "map" ? "block" : "hidden min-[900px]:block"}`}>
            <ClearPitchMap
              stations={stations}
              focusLocation={mapFocus}
              selectedPin={
                selectedLocation
                  ? {
                    lat: selectedLocation.lat,
                    lon: selectedLocation.lon,
                    label: selectedLocation.name || "Selected location",
                  }
                  : null
              }
              onSelectLocation={handleMapSelect}
              visible={mobileTab === "map"}
            />
          </section>

          <section
            className={`min-w-0 ${mobileTab === "detail" ? "block" : "hidden min-[900px]:block"}`}
          >
            <GroundDetailPanel
              groundName={selectedLocation?.name ?? ""}
              selectedCoords={
                selectedLocation
                  ? { lat: selectedLocation.lat, lon: selectedLocation.lon }
                  : null
              }
              assessment={assessment}
              loading={assessLoading}
              errorMessage={detailError?.message ?? null}
              errorStatus={detailError?.status ?? null}
              isNewPin={selectedLocation?.isNew ?? false}
              savedCount={savedGrounds.length}
              onSaveGround={handleSaveNewGround}
            />
          </section>
        </main>

        <footer className="mt-6 px-2">
          <p className="font-mono-tech text-[11px] leading-relaxed text-[#425d7c]">
            Data: OpenAQ &amp; Open-Meteo (via ClearPitch backend proxy). AQI uses CPCB PM2.5 bands
            only, not the official multi-pollutant AQI. Map: OpenStreetMap contributors.
          </p>

          {/* In-flow centered mobile section switcher inside footer (< 900px) */}
          <nav
            aria-label="Mobile sections"
            className="liquid-glass refract mx-auto mt-4 w-full max-w-md overflow-hidden rounded-full min-[900px]:hidden"
          >
            <div className="grid grid-cols-3 gap-1 p-1">
              <button
                type="button"
                onClick={() => handleMobileTabChange("compare")}
                className={`liquid-glass liquid-pill refract min-h-[44px] w-full justify-center py-2 px-2 text-[11px] font-bold ${mobileTab === "compare" ? "bg-[#16324f] !text-white ring-0" : "opacity-85"
                  }`}
              >
                <Scale className="h-4 w-4" />
                Compare
              </button>
              <button
                type="button"
                onClick={() => handleMobileTabChange("map")}
                className={`liquid-glass liquid-pill refract min-h-[44px] w-full justify-center py-2 px-2 text-[11px] font-bold ${mobileTab === "map" ? "bg-[#16324f] !text-white ring-0" : "opacity-85"
                  }`}
              >
                <MapIcon className="h-4 w-4" />
                Map
              </button>
              <button
                type="button"
                onClick={() => handleMobileTabChange("detail")}
                className={`liquid-glass liquid-pill refract min-h-[44px] w-full justify-center py-2 px-2 text-[11px] font-bold ${mobileTab === "detail" ? "bg-[#16324f] !text-white ring-0" : "opacity-85"
                  }`}
              >
                <BarChart3 className="h-4 w-4" />
                Detail
              </button>
            </div>
          </nav>
        </footer>
      </div>
    </div>
  );
}
