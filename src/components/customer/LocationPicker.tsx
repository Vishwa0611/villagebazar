"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LeafletMap, Marker as LeafletMarker } from "leaflet";

type Location = { lat: number; lng: number; label: string };
type Locality = { name: string; lat: number; lng: number; shops?: number };
type SearchResult = {
  place_id: number;
  lat: string;
  lon: string;
  display_name: string;
  address?: { village?: string; town?: string; city?: string; suburb?: string };
};

function pinLabel(lat: number, lng: number) {
  return `Pinned location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
}

function resultLabel(result: SearchResult) {
  return result.address?.village ?? result.address?.town ?? result.address?.city ?? result.address?.suburb ?? result.display_name.split(",")[0];
}

export function LocationPicker({ value, localities, onChange }: {
  value: Location;
  localities: Locality[];
  onChange: (location: Location) => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<LeafletMarker | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<{ query: string; results: SearchResult[] }>({ query: "", results: [] });
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<{ query: string; message: string } | null>(null);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { valueRef.current = value; }, [value]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !mapElement.current) return;
      const start = valueRef.current;
      const instance = L.map(mapElement.current, { scrollWheelZoom: false }).setView([start.lat, start.lng], 14);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(instance);
      const pin = L.divIcon({
        className: "delivery-location-pin",
        html: "<span>📍</span>",
        iconSize: [36, 36],
        iconAnchor: [18, 33],
      });
      const activeMarker = L.marker([start.lat, start.lng], { draggable: true, icon: pin }).addTo(instance);
      const update = (point: { lat: number; lng: number }) => {
        activeMarker.setLatLng(point);
        onChangeRef.current({ lat: point.lat, lng: point.lng, label: pinLabel(point.lat, point.lng) });
      };
      instance.on("click", (event) => update(event.latlng));
      activeMarker.on("dragend", () => update(activeMarker.getLatLng()));
      map.current = instance;
      marker.current = activeMarker;
      setMapReady(true);
    }).catch(() => {
      if (!cancelled) setMapError("The map could not be loaded. You can still search for a place above.");
    });

    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !map.current || !marker.current) return;
    const point: [number, number] = [value.lat, value.lng];
    marker.current.setLatLng(point);
    map.current.setView(point, Math.max(map.current.getZoom(), 14), { animate: true });
  }, [mapReady, value.lat, value.lng]);

  const localMatches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return localities
      .filter((locality) => !term || locality.name.toLocaleLowerCase().includes(term))
      .slice(0, 5);
  }, [localities, query]);
  const localityNames = localities.map((locality) => locality.name.toLocaleLowerCase()).join("\u0000");
  const results = remoteResults.query === query.trim() ? remoteResults.results : [];
  const visibleSearchError = searchError?.query === query.trim() ? searchError.message : "";

  useEffect(() => {
    const term = query.trim();
    if (term.length < 3 || localityNames.split("\u0000").includes(term.toLocaleLowerCase())) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const url = new URL("https://nominatim.openstreetmap.org/search");
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("addressdetails", "1");
        url.searchParams.set("countrycodes", "in");
        url.searchParams.set("limit", "5");
        url.searchParams.set("q", term);
        url.searchParams.set("viewbox", `${value.lng - 2},${value.lat + 2},${value.lng + 2},${value.lat - 2}`);
        const response = await fetch(url, { signal: controller.signal, headers: { "Accept-Language": "en" } });
        if (!response.ok) throw new Error(`Place search returned ${response.status}`);
        setRemoteResults({ query: term, results: await response.json() as SearchResult[] });
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          setSearchError({ query: term, message: "Place search is unavailable right now. Try a nearby area or tap the map." });
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 1000);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, localityNames, value.lat, value.lng]);

  function selectLocation(location: Location) {
    onChange(location);
    setQuery("");
    setSearching(false);
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Search village, area, or address</span>
        <input
          value={query}
          onChange={(event) => { setQuery(event.target.value); setSearching(false); }}
          placeholder="e.g. Bhawanipur, Sitapur"
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-200"
        />
      </label>
      <p className="text-xs text-slate-500">Place search is powered by OpenStreetMap.</p>
      {(localMatches.length > 0 || results.length > 0 || searching) && (
        <div className="max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white">
          {localMatches.map((locality) => (
            <button key={locality.name} type="button" onClick={() => selectLocation({ lat: locality.lat, lng: locality.lng, label: locality.name })} className="block w-full border-b px-3 py-2 text-left last:border-0 hover:bg-emerald-50">
              <span className="block font-semibold">{locality.name}</span>
              {locality.shops != null && <span className="text-xs text-slate-500">{locality.shops} shop(s) nearby</span>}
            </button>
          ))}
          {results.map((result) => (
            <button key={result.place_id} type="button" onClick={() => selectLocation({ lat: Number(result.lat), lng: Number(result.lon), label: resultLabel(result) })} className="block w-full border-b px-3 py-2 text-left last:border-0 hover:bg-emerald-50">
              <span className="block font-semibold">{resultLabel(result)}</span>
              <span className="block text-xs text-slate-500">{result.display_name}</span>
            </button>
          ))}
          {searching && <div className="px-3 py-2 text-sm text-slate-500">Searching places…</div>}
        </div>
      )}
      {visibleSearchError && <p role="status" className="text-sm text-amber-800">{visibleSearchError}</p>}
      <div ref={mapElement} className="h-72 w-full overflow-hidden rounded-xl border border-slate-300 bg-slate-100 sm:h-80" aria-label="Map for choosing the delivery point" />
      <p className="text-sm text-slate-600">Tap the map to drop a pin, or drag the pin to the exact delivery point.</p>
      <p className="text-xs text-slate-500">Selected: {value.label} · {value.lat.toFixed(5)}, {value.lng.toFixed(5)}</p>
      {mapError && <p role="alert" className="text-sm text-amber-800">{mapError}</p>}
    </div>
  );
}
