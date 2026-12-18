import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";

export interface SearchPlace {
    id: string;
    label: string;
    subtitle: string;
    kind: string;
    lat: number;
    lon: number;
}

interface LocationSearchProps {
    /** Pass the existing isInsideIndia() from ClearPitchMap so the boundary logic lives in one place. */
    isInsideIndia: (lat: number, lon: number) => boolean;
    onSelectPlace: (place: SearchPlace) => void;
}

const PHOTON_URL = "https://photon.komoot.io/api/";
// minLon,minLat,maxLon,maxLat. A coarse server-side pre-filter only; isInsideIndia() is the real check.
const INDIA_BBOX = "68,6,98,38";
const MIN_CHARS = 3;
const DEBOUNCE_MS = 450;
const MAX_SUGGESTIONS = 5;
const FETCH_LIMIT = 12; // fetch extra: the bbox also covers neighbouring countries, filtered out below
const CACHE_SIZE = 30;

type Status = "idle" | "loading" | "ready" | "empty" | "error";

interface PhotonFeature {
    geometry?: { coordinates?: number[] };
    properties?: {
        name?: string;
        street?: string;
        housenumber?: string;
        district?: string;
        locality?: string;
        city?: string;
        county?: string;
        state?: string;
        countrycode?: string;
        osm_id?: number;
        osm_type?: string;
        osm_value?: string;
        type?: string;
    };
}

function titleCase(value: string): string {
    return value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function toPlace(feature: PhotonFeature): SearchPlace | null {
    const p = feature.properties;
    const coords = feature.geometry?.coordinates;
    if (!p || !coords) return null;
    const lon = coords[0];
    const lat = coords[1];
    if (typeof lat !== "number" || typeof lon !== "number") return null;
    if (p.countrycode?.toUpperCase() !== "IN") return null;

    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const label = p.name ?? street;
    if (!label) return null;

    const parts: string[] = [];
    for (const value of [p.district ?? p.locality, p.city ?? p.county, p.state]) {
        if (value && value !== label && !parts.includes(value)) parts.push(value);
    }

    const kindSource = p.osm_value && p.osm_value !== "yes" ? p.osm_value : p.type;
    return {
        id: `${p.osm_type ?? "x"}${p.osm_id ?? ""}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
        label,
        subtitle: parts.join(", "),
        kind: kindSource ? titleCase(kindSource) : "",
        lat,
        lon,
    };
}

async function fetchPlaces(query: string, signal: AbortSignal): Promise<SearchPlace[]> {
    const params = new URLSearchParams({
        q: query,
        limit: String(FETCH_LIMIT),
        lang: "en",
        bbox: INDIA_BBOX,
    });
    const res = await fetch(`${PHOTON_URL}?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`Photon responded with HTTP ${res.status}`);
    const data = (await res.json()) as { features?: PhotonFeature[] };

    const seen = new Set<string>();
    const out: SearchPlace[] = [];
    for (const feature of data.features ?? []) {
        const place = toPlace(feature);
        if (!place) continue;
        const key = `${place.label}|${place.subtitle}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(place);
        if (out.length >= MAX_SUGGESTIONS) break;
    }
    return out;
}

function Highlight({ text, query }: { text: string; query: string }) {
    const q = query.trim();
    const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return <>{text}</>;
    return (
        <>
            {text.slice(0, i)}
            <span className="font-extrabold text-[#0b1f3a]">{text.slice(i, i + q.length)}</span>
            {text.slice(i + q.length)}
        </>
    );
}

export function LocationSearch({ isInsideIndia, onSelectPlace }: LocationSearchProps) {
    const listId = useId();
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const cacheRef = useRef<Map<string, SearchPlace[]>>(new Map());
    const skipNextRef = useRef(false);

    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [status, setStatus] = useState<Status>("idle");
    const [results, setResults] = useState<SearchPlace[]>([]);
    const [active, setActive] = useState(-1);
    const [notice, setNotice] = useState<string | null>(null);
    const [retryTick, setRetryTick] = useState(0);

    const trimmed = query.trim();
    const optionId = (i: number) => `${listId}-opt-${i}`;

    // Debounced search-as-you-type. Cleanup aborts the previous request, so stale responses never land.
    useEffect(() => {
        if (skipNextRef.current) {
            skipNextRef.current = false;
            return;
        }
        setNotice(null);
        if (trimmed.length < MIN_CHARS) {
            setResults([]);
            setStatus("idle");
            return;
        }

        const key = trimmed.toLowerCase().replace(/\s+/g, " ");
        const cached = cacheRef.current.get(key);
        if (cached) {
            setResults(cached);
            setStatus(cached.length > 0 ? "ready" : "empty");
            setActive(-1);
            return;
        }

        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            setStatus("loading");
            try {
                const list = await fetchPlaces(trimmed, controller.signal);
                if (controller.signal.aborted) return;
                const cache = cacheRef.current;
                cache.set(key, list);
                if (cache.size > CACHE_SIZE) {
                    const oldest = cache.keys().next().value;
                    if (oldest !== undefined) cache.delete(oldest);
                }
                setResults(list);
                setStatus(list.length > 0 ? "ready" : "empty");
                setActive(-1);
            } catch {
                if (controller.signal.aborted) return;
                setStatus("error");
            }
        }, DEBOUNCE_MS);

        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [trimmed, retryTick]);

    // Close on outside pointer press (covers iOS, where tapping blank space does not blur the input).
    useEffect(() => {
        const onPointerDown = (ev: PointerEvent) => {
            if (wrapRef.current && ev.target instanceof Node && !wrapRef.current.contains(ev.target)) {
                setOpen(false);
            }
        };
        document.addEventListener("pointerdown", onPointerDown);
        return () => document.removeEventListener("pointerdown", onPointerDown);
    }, []);

    useEffect(() => {
        if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active]);

    const choose = (place: SearchPlace) => {
        if (!isInsideIndia(place.lat, place.lon)) {
            setNotice(`${place.label} is outside India's boundary, so ClearPitch can't check it.`);
            return;
        }
        if (place.label !== query) skipNextRef.current = true;
        setQuery(place.label);
        setNotice(null);
        setOpen(false);
        setActive(-1);
        onSelectPlace(place);
    };

    const onKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
        const count = results.length;
        if (ev.key === "ArrowDown" && count > 0) {
            ev.preventDefault();
            setOpen(true);
            setActive((i) => (i + 1) % count);
        } else if (ev.key === "ArrowUp" && count > 0) {
            ev.preventDefault();
            setOpen(true);
            setActive((i) => (i <= 0 ? count - 1 : i - 1));
        } else if (ev.key === "Enter") {
            const picked = results[active >= 0 ? active : 0];
            if (open && picked && status !== "loading") {
                ev.preventDefault();
                choose(picked);
            }
        } else if (ev.key === "Escape") {
            if (open) setOpen(false);
            else setQuery("");
        }
    };

    const showPanel = open && trimmed.length > 0;
    const loading = status === "loading";
    const listVisible = results.length > 0 && trimmed.length >= MIN_CHARS && status !== "error";

    const statusText =
        status === "ready"
            ? `${results.length} suggestions available`
            : status === "empty"
                ? "No places found"
                : status === "error"
                    ? "Search is unavailable"
                    : "";

    return (
        <div
            ref={wrapRef}
            className="relative"
            onBlur={(ev) => {
                if (!ev.currentTarget.contains(ev.relatedTarget)) setOpen(false);
            }}
        >
            <div className="liquid-glass flex min-h-[56px] items-center gap-3 rounded-full px-4 transition-shadow focus-within:ring-2 focus-within:ring-[#0071e3]/60 sm:px-5">
                <Search className="h-5 w-5 shrink-0 text-[#425d7c]" aria-hidden="true" />
                <input
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    role="combobox"
                    aria-label="Search places in India"
                    aria-expanded={showPanel}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={active >= 0 ? optionId(active) : undefined}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={80}
                    value={query}
                    placeholder="Search a city, locality, cricket ground or landmark in India"
                    onChange={(ev) => {
                        setQuery(ev.target.value);
                        setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={onKeyDown}
                    className="min-w-0 flex-1 bg-transparent py-3 font-medium text-[#0b1f3a] placeholder:text-[#425d7c]/80 focus:outline-none"
                />
                {loading && (
                    <span
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#0071e3]/25 border-t-[#0071e3]"
                    />
                )}
                {query.length > 0 && (
                    <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                            setQuery("");
                            setNotice(null);
                            setOpen(false);
                        }}
                        className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#425d7c] transition-colors hover:bg-white/60 hover:text-[#0b1f3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/60"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <p className="sr-only" aria-live="polite">
                {statusText}
            </p>

            {showPanel && (
                <div
                    onMouseDown={(ev) => ev.preventDefault()}
                    className="ios-glass relative z-50 mt-2 w-full overflow-hidden rounded-[22px] border border-white/40 !bg-sky-100/25 shadow-xl backdrop-blur-2xl animate-in fade-in-0 slide-in-from-top-1 duration-150"
                >
                    <div className="max-h-[min(60vh,24rem)] overflow-y-auto overscroll-contain p-2">
                        {notice && (
                            <p role="alert" className="mb-1 rounded-2xl bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                                {notice}
                            </p>
                        )}

                        {trimmed.length < MIN_CHARS && (
                            <p className="px-3.5 py-3 text-xs text-[#425d7c]">
                                Type at least {MIN_CHARS} characters to search.
                            </p>
                        )}

                        {trimmed.length >= MIN_CHARS && loading && results.length === 0 && (
                            <div aria-hidden="true" className="space-y-2 px-3.5 py-3">
                                {[0, 1, 2].map((n) => (
                                    <div key={n} className="animate-pulse space-y-1.5">
                                        <div className="h-3 w-2/3 rounded-full bg-[#0f2644]/10" />
                                        <div className="h-2.5 w-1/3 rounded-full bg-[#0f2644]/8" />
                                    </div>
                                ))}
                            </div>
                        )}

                        {status === "empty" && (
                            <p className="px-3.5 py-3 text-sm text-[#425d7c]">
                                No places found in India for <span className="font-semibold text-[#0b1f3a]">“{trimmed}”</span>. Try a nearby
                                landmark, locality or city.
                            </p>
                        )}

                        {status === "error" && (
                            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                                <p className="text-sm text-[#425d7c]">Search is unavailable right now. Check your connection and retry.</p>
                                <button
                                    type="button"
                                    onClick={() => setRetryTick((t) => t + 1)}
                                    className="inline-flex min-h-[40px] shrink-0 items-center rounded-full bg-[#0071e3] px-4 text-xs font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/60 focus-visible:ring-offset-2"
                                >
                                    Retry
                                </button>
                            </div>
                        )}

                        {listVisible && (
                            <ul
                                id={listId}
                                role="listbox"
                                aria-label="Place suggestions"
                                className={`space-y-0.5 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}
                            >
                                {results.map((place, i) => (
                                    <li
                                        key={place.id}
                                        id={optionId(i)}
                                        role="option"
                                        aria-selected={i === active}
                                        onMouseEnter={() => setActive(i)}
                                        onClick={() => choose(place)}
                                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 transition-colors ${i === active
                                            ? "bg-[#e8f1f8] shadow-[inset_0_0_0_0.5px_rgba(148,163,184,0.35)]"
                                            : "hover:bg-[#edf4fa]"
                                            }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-bold text-[#0b1f3a]">
                                                <Highlight text={place.label} query={trimmed} />
                                            </div>
                                            {place.subtitle && (
                                                <div className="mt-0.5 truncate text-xs text-[#425d7c]">{place.subtitle}</div>
                                            )}
                                        </div>
                                        {place.kind && (
                                            <span className="font-mono-tech shrink-0 rounded-full bg-white/50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#425d7c]">
                                                {place.kind}
                                            </span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="font-mono-tech border-t border-white/50 px-4 py-1.5 text-[10px] text-[#425d7c]">
                        Search by Photon · © OpenStreetMap contributors
                    </div>
                </div>
            )}
        </div>
    );
}