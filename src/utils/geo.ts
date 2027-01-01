const EARTH_RADIUS_M = 6371000;

/**
 * Checks whether a lat/lng pair is a finite, valid WGS84 coordinate.
 */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Filters an array of candidate vertex coordinates down to valid finite [lat, lng] tuples.
 */
export function sanitizeVertices(
  vertices: unknown
): [number, number][] {
  if (!Array.isArray(vertices)) return [];
  const clean: [number, number][] = [];
  for (const pt of vertices) {
    if (Array.isArray(pt) && pt.length >= 2 && isValidLatLng(pt[0], pt[1])) {
      clean.push([pt[0], pt[1]]);
    }
  }
  return clean;
}

/**
 * Computes geodesic distance between two WGS84 coordinates in meters using the Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (!isValidLatLng(lat1, lng1) || !isValidLatLng(lat2, lng2)) {
    return 0;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  const dist = EARTH_RADIUS_M * c;
  return Number.isFinite(dist) ? dist : 0;
}

/**
 * Computes cumulative geodesic length of a polyline (array of [lat, lng] points) in meters.
 */
export function haversinePolylineLengthMeters(points: [number, number][]): number {
  const valid = sanitizeVertices(points);
  if (valid.length < 2) return 1;
  let total = 0;
  for (let i = 0; i < valid.length - 1; i++) {
    total += haversineDistanceMeters(
      valid[i][0],
      valid[i][1],
      valid[i + 1][0],
      valid[i + 1][1]
    );
  }
  if (!Number.isFinite(total)) return 1;
  return Math.max(1, Math.round(total));
}

/**
 * Computes screen-aligned bearing angle in degrees (0 = East/Right, 90 = South/Down)
 * suitable for rotating CSS/SVG directional arrows on Web Mercator maps.
 */
export function computeMapArrowAngleDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (!isValidLatLng(lat1, lng1) || !isValidLatLng(lat2, lng2)) {
    return 0;
  }
  const avgLatRad = (((lat1 + lat2) / 2) * Math.PI) / 180;
  const dx = (lng2 - lng1) * Math.cos(avgLatRad);
  const dy = -(lat2 - lat1); // Screen Y grows downward while Latitude grows northward
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return Number.isFinite(angle) ? angle : 0;
}

export function computeMidpoint(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): [number, number] {
  if (!isValidLatLng(lat1, lng1) && isValidLatLng(lat2, lng2)) return [lat2, lng2];
  if (isValidLatLng(lat1, lng1) && !isValidLatLng(lat2, lng2)) return [lat1, lng1];
  if (!isValidLatLng(lat1, lng1) || !isValidLatLng(lat2, lng2)) return [0, 0];
  return [(lat1 + lat2) / 2, (lng1 + lng2) / 2];
}

/**
 * Finds the exact midpoint and local tangent angle (degrees) along a polyline by distance.
 */
export function computePolylineMidpointAndAngle(
  points: [number, number][]
): { point: [number, number]; angleDeg: number } {
  const valid = sanitizeVertices(points);
  if (valid.length < 2) {
    return { point: valid[0] ?? [0, 0], angleDeg: 0 };
  }

  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < valid.length - 1; i++) {
    const d = haversineDistanceMeters(
      valid[i][0],
      valid[i][1],
      valid[i + 1][0],
      valid[i + 1][1]
    );
    segLens.push(d);
    total += d;
  }

  if (total <= 0 || !Number.isFinite(total)) {
    return {
      point: computeMidpoint(valid[0][0], valid[0][1], valid[1][0], valid[1][1]),
      angleDeg: computeMapArrowAngleDeg(valid[0][0], valid[0][1], valid[1][0], valid[1][1]),
    };
  }

  const target = total / 2;
  let accum = 0;
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    if (accum + segLen >= target || i === segLens.length - 1) {
      const t = segLen > 0 ? Math.min(1, Math.max(0, (target - accum) / segLen)) : 0.5;
      const [aLat, aLng] = valid[i];
      const [bLat, bLng] = valid[i + 1];
      return {
        point: [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t],
        angleDeg: computeMapArrowAngleDeg(aLat, aLng, bLat, bLng),
      };
    }
    accum += segLen;
  }

  const last = valid[valid.length - 1];
  const prev = valid[valid.length - 2];
  return {
    point: computeMidpoint(prev[0], prev[1], last[0], last[1]),
    angleDeg: computeMapArrowAngleDeg(prev[0], prev[1], last[0], last[1]),
  };
}
