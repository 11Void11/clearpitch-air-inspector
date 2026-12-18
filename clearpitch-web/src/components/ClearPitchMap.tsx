
import { useEffect, useRef, useState } from "react";
import type LType from "leaflet";
import { LocateFixed } from "lucide-react";

import type { StationDot } from "@/lib/api";
import {
  categoryRgb,
  CITY_PRESETS,
  CPCB_CATEGORIES,
  formatAge,
} from "@/lib/clearpitch";
import indiaBoundaryText from "@/data/india-boundary.geojson?raw";

interface ClearPitchMapProps {
  stations: StationDot[];
  focusLocation: { lat: number; lon: number; zoom?: number } | null;
  selectedPin: { lat: number; lon: number; label?: string } | null;
  onSelectLocation: (lat: number, lon: number, label: string, isNew: boolean) => void;
  visible: boolean;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return map[ch] ?? ch;
  });
}

// India GeoJSON boundary types
type Position = [number, number];
type PolygonCoordinates = Position[][];

type IndiaGeometry =
  | { type: "Polygon"; coordinates: PolygonCoordinates }
  | { type: "MultiPolygon"; coordinates: PolygonCoordinates[] };

type IndiaBoundary =
  | {
    type: "FeatureCollection";
    features: { geometry: IndiaGeometry | null }[];
  }
  | {
    type: "Feature";
    geometry: IndiaGeometry | null;
  }
  | IndiaGeometry;

const INDIA_BOUNDARY = JSON.parse(indiaBoundaryText) as IndiaBoundary;

// Check whether a point lies inside a GeoJSON ring.
function pointInRing(
  lon: number,
  lat: number,
  ring: Position[],
): boolean {
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const current = ring[i];
    const previous = ring[j];

    if (!current || !previous) continue;

    const [xi, yi] = current;
    const [xj, yj] = previous;

    const intersects =
      (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

// Check the outer boundary and exclude polygon holes.
function pointInPolygon(
  lon: number,
  lat: number,
  polygon: PolygonCoordinates,
): boolean {
  const [outerRing, ...holes] = polygon;

  if (!outerRing || !pointInRing(lon, lat, outerRing)) {
    return false;
  }

  return !holes.some((hole) => pointInRing(lon, lat, hole));
}

// Supports Polygon, MultiPolygon, Feature and FeatureCollection GeoJSON.
export function isInsideIndia(lat: number, lon: number): boolean {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return false;
  }

  const boundary = INDIA_BOUNDARY;

  const geometries: IndiaGeometry[] =
    boundary.type === "FeatureCollection"
      ? boundary.features.flatMap((feature) =>
        feature.geometry ? [feature.geometry] : [],
      )
      : boundary.type === "Feature"
        ? boundary.geometry
          ? [boundary.geometry]
          : []
        : [boundary];

  return geometries.some((geometry) => {
    const polygons =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;

    return polygons.some((polygon) =>
      pointInPolygon(lon, lat, polygon),
    );
  });
}

export function ClearPitchMap({
  stations,
  focusLocation,
  selectedPin,
  onSelectLocation,
  visible,
}: ClearPitchMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const stationLayerRef = useRef<LType.LayerGroup | null>(null);
  const pinLayerRef = useRef<LType.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectLocation);

  onSelectRef.current = onSelectLocation;

  const [mapReady, setMapReady] = useState(false);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);

  // Initialize Leaflet map.
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const container = containerRef.current;
      if (!container || mapRef.current) return;

      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      leafletRef.current = L;

      const map = L.map(containerRef.current, {
        zoomControl: true,
      }).setView([28.6139, 77.209], 10);

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);

      stationLayerRef.current = L.layerGroup().addTo(map);
      pinLayerRef.current = L.layerGroup().addTo(map);

      // Reject map clicks outside India's GeoJSON boundary.
      map.on("click", (ev: LType.LeafletMouseEvent) => {
        const { lat, lng } = ev.latlng;

        if (!isInsideIndia(lat, lng)) {
          setGeoStatus(
            "Please select a location on land within India.",
          );
          return;
        }

        setGeoStatus(null);
        onSelectRef.current(lat, lng, "", true);
      });

      mapRef.current = map;
      setMapReady(true);
    }

    void initMap();

    return () => {
      cancelled = true;

      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      stationLayerRef.current = null;
      pinLayerRef.current = null;
      leafletRef.current = null;
    };
  }, []);

  // Resize map when its container becomes visible.
  useEffect(() => {
    if (!visible || !mapRef.current) return;

    const id = window.setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 60);

    return () => window.clearTimeout(id);
  }, [visible, mapReady]);

  // Render blended radial atmospheric smog plumes.
  useEffect(() => {
    const L = leafletRef.current;
    const layer = stationLayerRef.current;

    if (!mapReady || !L || !layer) return;

    layer.clearLayers();

    for (const s of stations) {
      const age = Number(s.age_min);

      const plumeOpacity =
        !Number.isFinite(age) || age < 0
          ? 0.35
          : age <= 120
            ? 1
            : age <= 360
              ? 0.65
              : 0.35;

      const ageLabel = formatAge(s.age_min);
      const [r, g, b] = categoryRgb(s.category);

      const plumeIcon = L.divIcon({
        className: "clearpitch-plume-icon",
        iconSize: [54, 54],
        iconAnchor: [27, 27],
        html: `<div class="clearpitch-plume-wrap" style="opacity:${plumeOpacity};">
          <div class="clearpitch-plume-glow" style="background:radial-gradient(circle, rgba(${r},${g},${b},0.52) 0%, rgba(${r},${g},${b},0.22) 45%, transparent 72%);"></div>
          <div class="clearpitch-plume-core" style="background:rgb(${r},${g},${b});"></div>
        </div>`,
      });

      const marker = L.marker([s.lat, s.lon], {
        icon: plumeIcon,
      });

      const tooltipHtml = `<div style="line-height:1.35">
        <div style="font-weight:700">${escapeHtml(s.name)}</div>
        <div style="font-family:'JetBrains Mono',monospace;font-size:11px;opacity:0.92">PM2.5 ${s.pm25} &micro;g/m&sup3; (${escapeHtml(s.category)}) &middot; ${escapeHtml(ageLabel)}</div>
      </div>`;

      marker.bindTooltip(tooltipHtml, {
        direction: "top",
        offset: [0, -14],
        opacity: 0.98,
        className: "clearpitch-station-tip",
      });

      marker.bindPopup(
        `<div style="font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;line-height:1.45">
          <strong>${escapeHtml(s.name)}</strong><br/>
          PM2.5: <strong>${s.pm25}</strong> &micro;g/m&sup3; (${escapeHtml(s.category)})<br/>
          <span style="color:#425d7c">${escapeHtml(ageLabel)} &middot; ${escapeHtml(s.state)}</span>
        </div>`,
      );

      marker.addTo(layer);
    }
  }, [stations, mapReady]);

  // Move map when a location is selected elsewhere.
  useEffect(() => {
    if (!mapReady || !mapRef.current || !focusLocation) return;

    mapRef.current.setView(
      [focusLocation.lat, focusLocation.lon],
      focusLocation.zoom ?? 11,
    );
  }, [focusLocation, mapReady]);

  // Render selected location pin.
  useEffect(() => {
    const L = leafletRef.current;
    const layer = pinLayerRef.current;

    if (!mapReady || !L || !layer) return;

    layer.clearLayers();

    if (!selectedPin) return;

    const pinIcon = L.divIcon({
      className: "clearpitch-plume-icon",
      html: `<div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:24px;height:24px;border-radius:9999px;background:#0071e3;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,113,227,0.45),0 0 0 1px rgba(15,38,68,0.2);"></div>
        <div style="width:2px;height:8px;background:#0f2644;border-radius:9999px;margin-top:-1px;"></div>
      </div>`,
      iconSize: [24, 32],
      iconAnchor: [12, 30],
    });

    const marker = L.marker(
      [selectedPin.lat, selectedPin.lon],
      {
        icon: pinIcon,
        zIndexOffset: 500,
      },
    );

    if (selectedPin.label) {
      marker.bindTooltip(escapeHtml(selectedPin.label), {
        direction: "top",
        offset: [0, -24],
        className: "clearpitch-station-tip",
      });
    }

    marker.addTo(layer);
  }, [selectedPin, mapReady]);

  const handleCityJump = (
    lat: number,
    lon: number,
    zoom: number,
  ) => {
    setGeoStatus(null);
    mapRef.current?.setView([lat, lon], zoom);
  };

  // Validate GPS location before selecting it.
  const handleMyLocation = () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      setGeoStatus("Geolocation is unavailable in this browser.");
      return;
    }

    setGeoStatus("Finding your location...");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;

        if (!isInsideIndia(latitude, longitude)) {
          setGeoStatus(
            "Your location is outside India's supported boundary. Select a location within India.",
          );
          return;
        }

        setGeoStatus(null);

        mapRef.current?.setView(
          [latitude, longitude],
          12,
        );

        onSelectLocation(
          latitude,
          longitude,
          "My Location",
          true,
        );
      },
      () => {
        setGeoStatus("Location access denied or unavailable.");
      },
      { timeout: 8000 },
    );
  };

  return (
    <div
      id="india-map-section"
      className="liquid-glass liquid-widget refract overflow-hidden"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold tracking-tight text-[#0d1b2a]">
            Regional Smog Map &amp; Ground Picker
          </h2>

          <p className="mt-0.5 text-xs text-[#425d7c]">
            Blended smog plumes show CPCB bands (faded = &gt;2h old).
            Tap anywhere in India to check and save a ground.
          </p>
        </div>
      </div>

      {/* City presets and location button */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {CITY_PRESETS.map((city) => (
          <button
            key={city.name}
            type="button"
            onClick={() =>
              handleCityJump(city.lat, city.lon, city.zoom)
            }
            className="liquid-glass liquid-pill refract min-h-[44px] py-1.5 px-3.5 text-xs sm:min-h-[36px]"
          >
            {city.name}
          </button>
        ))}

        <button
          type="button"
          onClick={handleMyLocation}
          className="liquid-glass liquid-pill refract ml-auto min-h-[44px] py-1.5 px-3.5 text-xs text-[#0071e3] sm:min-h-[36px]"
        >
          <LocateFixed className="h-3.5 w-3.5 text-[#0071e3]" />
          My Location
        </button>
      </div>

      {geoStatus && (
        <p
          role="status"
          className="font-mono-tech mb-2 text-xs text-[#425d7c]"
        >
          {geoStatus}
        </p>
      )}

      <div className="winter-map overflow-hidden rounded-[18px] border border-white/80 shadow-inner">
        <div
          ref={containerRef}
          className="h-[44vh] min-h-[300px] w-full"
        />
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-1">
        <span className="font-mono-tech text-[11px] font-semibold uppercase text-[#425d7c]">
          Smog Plumes:
        </span>

        {CPCB_CATEGORIES.map((cat) => (
          <span
            key={cat.name}
            className="font-mono-tech tabular-nums inline-flex items-center gap-1.5 text-[11px] text-[#0f2644]"
          >
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{
                background: `radial-gradient(circle, ${cat.color} 35%, transparent 100%)`,
              }}
            />
            {cat.name}
          </span>
        ))}

        <span className="font-mono-tech ml-auto text-[11px] text-[#425d7c]">
          Plume opacity = reading freshness: ≤2h / 2-6h / &gt;6h
        </span>
      </div>
    </div>
  );
}
