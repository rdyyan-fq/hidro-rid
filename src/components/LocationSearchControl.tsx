import { useEffect, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';

export interface SearchLocationResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lng: number;
  type?: string;
}

interface LocationSearchControlProps {
  onSelectLocation: (loc: SearchLocationResult) => void;
  onClearLocation: () => void;
  onLocateMe: () => void;
  locatingGps: boolean;
  hasActivePin: boolean;
  hudTheme?: 'dark' | 'light';
  isDashboardHud?: boolean;
  embedded?: boolean;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  type?: string;
  addresstype?: string;
}

function parseCoordinateInput(input: string): SearchLocationResult | null {
  const match = input
    .trim()
    .match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return {
    id: `coord-${lat}-${lng}`,
    name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    displayName: `Koordinat WGS84 (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
    lat,
    lng,
    type: 'koordinat',
  };
}

export default function LocationSearchControl({
  onSelectLocation,
  onClearLocation,
  onLocateMe,
  locatingGps,
  hasActivePin,
  hudTheme = 'dark',
  isDashboardHud = false,
  embedded = false,
}: LocationSearchControlProps) {
  const isDark = hudTheme === 'dark';
  const surfaceClass = isDark
    ? 'border-white/10 bg-slate-900/78 text-slate-100 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.75)]'
    : 'border-slate-900/12 bg-white/85 text-slate-900 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.22)]';
  const inputTextClass = isDark
    ? 'text-slate-100 placeholder:text-slate-400'
    : 'text-slate-900 placeholder:text-slate-500';
  const btnHoverClass = isDark
    ? 'hover:border-cyan-400/50 hover:text-cyan-300'
    : 'hover:border-cyan-600/50 hover:text-cyan-700';
  const radiusClass = isDashboardHud ? 'rounded-full' : 'rounded-md';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchLocationResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const skipNextFetchRef = useRef(false);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Debounced OpenStreetMap Nominatim lookup
  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setErrorText(null);
      setLoading(false);
      return;
    }

    const directCoord = parseCoordinateInput(trimmed);
    if (directCoord) {
      setResults([directCoord]);
      setErrorText(null);
      setLoading(false);
      setIsOpen(true);
      setActiveIndex(0);
      return;
    }

    const timer = window.setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setErrorText(null);

      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=1&accept-language=id,en&q=${encodeURIComponent(
          trimmed
        )}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error('Layanan pencarian sedang sibuk');
        }
        const data: NominatimResult[] = await res.json();
        const mapped: SearchLocationResult[] = data.map((item) => ({
          id: String(item.place_id),
          name: item.name || item.display_name.split(',')[0].trim(),
          displayName: item.display_name,
          lat: Number(item.lat),
          lng: Number(item.lon),
          type: item.addresstype || item.type,
        }));
        setResults(mapped);
        setActiveIndex(mapped.length > 0 ? 0 : -1);
        setIsOpen(true);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setResults([]);
        setErrorText('Gagal mencari lokasi di OpenStreetMap.');
        setIsOpen(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  // Abort pending request on unmount
  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const handleChoose = (loc: SearchLocationResult) => {
    skipNextFetchRef.current = true;
    setQuery(loc.name);
    setSelectedName(loc.name);
    setIsOpen(false);
    setResults([]);
    setErrorText(null);
    onSelectLocation(loc);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    const directCoord = parseCoordinateInput(trimmed);
    if (directCoord) {
      handleChoose(directCoord);
      return;
    }

    if (results.length > 0) {
      const idx = activeIndex >= 0 && activeIndex < results.length ? activeIndex : 0;
      handleChoose(results[idx]);
      return;
    }

    // Immediate lookup if user pressed Enter before debounce completed
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorText(null);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=1&accept-language=id,en&q=${encodeURIComponent(
        trimmed
      )}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error('HTTP error');
      const data: NominatimResult[] = await res.json();
      if (data.length > 0) {
        const first: SearchLocationResult = {
          id: String(data[0].place_id),
          name: data[0].name || data[0].display_name.split(',')[0].trim(),
          displayName: data[0].display_name,
          lat: Number(data[0].lat),
          lng: Number(data[0].lon),
          type: data[0].addresstype || data[0].type,
        };
        handleChoose(first);
      } else {
        setResults([]);
        setIsOpen(true);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorText('Gagal mencari lokasi di OpenStreetMap.');
        setIsOpen(true);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleClear = () => {
    if (abortRef.current) abortRef.current.abort();
    setQuery('');
    setResults([]);
    setErrorText(null);
    setIsOpen(false);
    setSelectedName(null);
    onClearLocation();
  };

  const stopMapEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      ref={containerRef}
      onClick={stopMapEvent}
      onDoubleClick={stopMapEvent}
      onMouseDown={stopMapEvent}
      onWheel={stopMapEvent}
      className={
        embedded
          ? 'relative pointer-events-auto flex items-center'
          : `absolute ${
              isDashboardHud ? 'top-15 xl:top-3' : 'top-3'
            } left-3 z-[550] flex max-w-[calc(100%-15rem)] flex-col gap-1.5`
      }
    >
      <div className="flex items-center gap-2">
        <form
          onSubmit={handleSubmit}
          className={`flex ${
            isDashboardHud
              ? 'h-11 w-44 sm:w-52 xl:w-64 px-3.5'
              : 'w-72 px-3 py-1.5 max-w-[calc(100vw-20rem)]'
          } items-center gap-2 border backdrop-blur-md focus-within:border-cyan-500 ${surfaceClass} ${radiusClass}`}
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
          ) : (
            <Search className={`h-3.5 w-3.5 shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedName(null);
              if (!isOpen) setIsOpen(true);
            }}
            onFocus={() => {
              if (results.length > 0 || errorText) setIsOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && results.length > 0) {
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev + 1) % results.length);
              } else if (e.key === 'ArrowUp' && results.length > 0) {
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
              } else if (e.key === 'Escape') {
                setIsOpen(false);
              }
            }}
            placeholder="Cari lokasi / lat, lng..."
            aria-label="Cari lokasi di OpenStreetMap"
            className={`min-w-0 flex-1 bg-transparent text-xs focus:outline-none ${inputTextClass}`}
          />
          {(query || hasActivePin || selectedName) && (
            <button
              type="button"
              onClick={handleClear}
              title="Hapus pencarian & pin lokasi"
              aria-label="Hapus pencarian"
              className={`rounded-full p-0.5 transition-colors ${
                isDark
                  ? 'text-slate-400 hover:bg-white/10 hover:text-slate-100'
                  : 'text-slate-500 hover:bg-slate-900/10 hover:text-slate-900'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        <button
          type="button"
          onClick={onLocateMe}
          disabled={locatingGps}
          title="Lokasi Saya (GPS perangkat)"
          aria-label="Lokasi Saya (GPS)"
          className={`flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border text-xs font-medium backdrop-blur-md transition-colors disabled:opacity-60 ${
            isDashboardHud ? 'h-11 w-11 2xl:w-auto 2xl:px-3.5' : 'px-2.5 py-1.5'
          } ${surfaceClass} ${radiusClass} ${btnHoverClass}`}
        >
          {locatingGps ? (
            <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
          ) : (
            <LocateFixed className={`h-4 w-4 ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`} />
          )}
          <span className="hidden 2xl:inline">Lokasi Saya</span>
        </button>
      </div>

      {isOpen && (query.trim().length >= 2 || errorText) && (
        <div
          className={`overflow-hidden border backdrop-blur-md ${surfaceClass} ${
            embedded
              ? 'absolute top-full left-0 z-[650] mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl'
              : isDashboardHud
                ? 'mt-1.5 rounded-2xl'
                : 'mt-1.5 rounded-md'
          }`}
        >
          {errorText ? (
            <div className="px-3 py-2.5 text-xs text-red-400">{errorText}</div>
          ) : loading && results.length === 0 ? (
            <div className={`px-3 py-2.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Mencari di OpenStreetMap...
            </div>
          ) : results.length === 0 ? (
            <div className={`px-3 py-2.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Lokasi tidak ditemukan. Coba kata kunci lain atau format{' '}
              <span className="font-mono">-6.917, 107.619</span>.
            </div>
          ) : (
            <ul
              role="listbox"
              className={`max-h-60 divide-y overflow-y-auto ${
                isDark ? 'divide-white/10' : 'divide-slate-900/10'
              }`}
            >
              {results.map((item, idx) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    onClick={() => handleChoose(item)}
                    className={`flex w-full items-start gap-2 px-3 py-2 text-left transition-colors ${
                      idx === activeIndex
                        ? 'bg-cyan-500/20'
                        : isDark
                          ? 'hover:bg-white/5'
                          : 'hover:bg-slate-900/5'
                    }`}
                  >
                    <MapPin className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">
                        {item.name}
                      </div>
                      <div className={`truncate text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {item.displayName}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
