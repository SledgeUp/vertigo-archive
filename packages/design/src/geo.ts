/** Where each engine sits on the operator globe. Squads are placed by the city in their name. */
export interface GeoPoint {
  lat: number;
  lng: number;
  place: string;
}

const PLACES: Array<[RegExp, GeoPoint]> = [
  [/mumbai|bombay/i, { lat: 19.076, lng: 72.8777, place: "Mumbai" }],
  [/tokyo/i, { lat: 35.6762, lng: 139.6503, place: "Tokyo" }],
  [/cannes/i, { lat: 43.5528, lng: 7.0174, place: "Cannes" }],
  [/new\s*york|nyc/i, { lat: 40.7128, lng: -74.006, place: "New York" }],
  [/lisbon|lisboa/i, { lat: 38.7223, lng: -9.1393, place: "Lisbon" }],
  [/bangkok/i, { lat: 13.7563, lng: 100.5018, place: "Bangkok" }],
  [/singapore/i, { lat: 1.3521, lng: 103.8198, place: "Singapore" }],
  [/london/i, { lat: 51.5072, lng: -0.1276, place: "London" }],
  [/paris/i, { lat: 48.8566, lng: 2.3522, place: "Paris" }],
  [/berlin/i, { lat: 52.52, lng: 13.405, place: "Berlin" }],
  [/dubai/i, { lat: 25.2048, lng: 55.2708, place: "Dubai" }],
  [/delhi/i, { lat: 28.6139, lng: 77.209, place: "New Delhi" }],
  [/bangalore|bengaluru/i, { lat: 12.9716, lng: 77.5946, place: "Bengaluru" }],
  [/san\s*francisco|sf\b/i, { lat: 37.7749, lng: -122.4194, place: "San Francisco" }],
  [/buenos\s*aires/i, { lat: -34.6037, lng: -58.3816, place: "Buenos Aires" }],
  [/sydney/i, { lat: -33.8688, lng: 151.2093, place: "Sydney" }],
  [/istanbul/i, { lat: 41.0082, lng: 28.9784, place: "Istanbul" }],
  [/hackmoney|online/i, { lat: 0, lng: -30, place: "Online" }],
];

/** The public (promotional) engine is not a place: it sits on the prime meridian. */
export const GLOBAL_POINT: GeoPoint = { lat: 0, lng: 0, place: "Global" };

function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Coordinates for an engine. Public engines get the global point; named squads match a city;
 * anything else gets a stable pseudo-random spot between 50S and 60N, so the map never breaks.
 */
export function placeFor(name: string, key: string, isPublic = false): GeoPoint {
  if (isPublic) return GLOBAL_POINT;
  for (const [pattern, point] of PLACES) if (pattern.test(name)) return point;
  const h = hash(key.toLowerCase());
  return {
    lat: -50 + ((h & 0xffff) / 0xffff) * 110,
    lng: -180 + ((h >>> 16) / 0xffff) * 360,
    place: name.replace(/\s*squad$/i, "") || "Unmapped",
  };
}

/** Spreads child points (events) on a small ring around their parent (engine). */
export function orbit(center: GeoPoint, index: number, total: number, radiusDeg = 3.2): GeoPoint {
  if (total <= 1) return { ...center };
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const lat = center.lat + Math.sin(angle) * radiusDeg;
  const lng = center.lng + (Math.cos(angle) * radiusDeg) / Math.max(0.3, Math.cos((center.lat * Math.PI) / 180));
  return { lat, lng, place: center.place };
}

const dms = (value: number, positive: string, negative: string) => {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minutes = (abs - deg) * 60;
  const min = Math.floor(minutes);
  const sec = ((minutes - min) * 60).toFixed(1).padStart(4, "0");
  return `${deg}°${String(min).padStart(2, "0")}′${sec}″ ${value >= 0 ? positive : negative}`;
};

/** Surveyor-style coordinates, e.g. 19°04′33.6″ N  72°52′39.7″ E. */
export function formatCoord(point: Pick<GeoPoint, "lat" | "lng">) {
  return `${dms(point.lat, "N", "S")}  ${dms(point.lng, "E", "W")}`;
}

/** Human name for an engine: an ENS name like mumbai.vertigo-mumbai-2026.eth becomes "Mumbai". */
export function displayName(name: string) {
  const trimmed = name.trim();
  if (!/\.eth$/i.test(trimmed)) return trimmed;
  const label = trimmed.split(".")[0] ?? trimmed;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
