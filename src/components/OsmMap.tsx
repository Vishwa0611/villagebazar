"use client";
/** OpenStreetMap embed (no API key). `marker` is highlighted; `route` links to turn-by-turn directions on OSM. */
export function OsmMap({ lat, lng, height = 220 }: { lat: number; lng: number; height?: number }) {
  const d = 0.008;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d},${lng + d},${lat + d}&layer=mapnik&marker=${lat},${lng}`;
  return <iframe title="Map" src={src} loading="lazy" className="w-full rounded-xl border" style={{ height }} />;
}
export const routeLink = (from: { lat: number; lng: number }, to: { lat: number; lng: number }) =>
  `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${from.lat},${from.lng};${to.lat},${to.lng}`;
export const pointLink = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
