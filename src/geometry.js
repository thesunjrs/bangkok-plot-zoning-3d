// Pure 2D / geographic geometry utilities for Bangkok Plot Zoning 3D Tool.

export const BANGKOK_CENTER = { lat: 13.737, lng: 100.56 };

// Meters per degree constants specified by the tool model.
const METERS_PER_DEG_LAT = 110540;
const METERS_PER_DEG_LNG_EQ = 111320;

/**
 * Generates a rectangular sample plot approximately 40m x 30m centered near
 * Sukhumvit (13.737, 100.560). Ordered counter-clockwise from south-west.
 */
export function getSamplePlot() {
  const halfWidthM = 20; // 40m east-west
  const halfDepthM = 15; // 30m north-south
  const cosLat = Math.cos((BANGKOK_CENTER.lat * Math.PI) / 180);
  const dLat = halfDepthM / METERS_PER_DEG_LAT;
  const dLng = halfWidthM / (METERS_PER_DEG_LNG_EQ * cosLat);

  return [
    { lat: BANGKOK_CENTER.lat - dLat, lng: BANGKOK_CENTER.lng - dLng }, // SW
    { lat: BANGKOK_CENTER.lat - dLat, lng: BANGKOK_CENTER.lng + dLng }, // SE
    { lat: BANGKOK_CENTER.lat + dLat, lng: BANGKOK_CENTER.lng + dLng }, // NE
    { lat: BANGKOK_CENTER.lat + dLat, lng: BANGKOK_CENTER.lng - dLng }, // NW
  ];
}

/**
 * Arithmetic mean centroid of lat/lng vertices.
 */
export function computeLatLngCentroid(latLngs) {
  if (!latLngs || latLngs.length === 0) {
    return { ...BANGKOK_CENTER };
  }
  let sumLat = 0;
  let sumLng = 0;
  for (const pt of latLngs) {
    sumLat += pt.lat;
    sumLng += pt.lng;
  }
  return {
    lat: sumLat / latLngs.length,
    lng: sumLng / latLngs.length,
  };
}

/**
 * Project lat/lng points into local meter coordinates relative to the plot centroid.
 * x = dlng * 111320 * cos(lat)  (+x is East)
 * y = dlat * 110540             (+y is North)
 */
export function projectToLocalMeters(latLngs) {
  const centroid = computeLatLngCentroid(latLngs);
  const cosLat = Math.cos((centroid.lat * Math.PI) / 180);
  const points = latLngs.map((pt) => ({
    x: (pt.lng - centroid.lng) * METERS_PER_DEG_LNG_EQ * cosLat,
    y: (pt.lat - centroid.lat) * METERS_PER_DEG_LAT,
  }));
  return { points, centroid, cosLat };
}

/**
 * Convert local meter points back into lat/lng using the reference centroid.
 */
export function localMetersToLatLng(points, centroid) {
  const cosLat = Math.cos((centroid.lat * Math.PI) / 180);
  return points.map((pt) => ({
    lat: centroid.lat + pt.y / METERS_PER_DEG_LAT,
    lng: centroid.lng + pt.x / (METERS_PER_DEG_LNG_EQ * cosLat),
  }));
}

/**
 * Signed polygon area via the shoelace formula.
 * Positive for counter-clockwise winding in (x=East, y=North).
 */
export function polygonSignedArea(points) {
  if (!points || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/**
 * Unsigned polygon area in m^2 via shoelace formula.
 */
export function polygonArea(points) {
  return Math.abs(polygonSignedArea(points));
}

/**
 * Closed polygon perimeter in meters.
 */
export function polygonPerimeter(points) {
  if (!points || points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/**
 * Ensure counter-clockwise winding for Three.js Shape extrusion.
 */
export function ensureCCW(points) {
  if (!points || points.length < 3) return points ? [...points] : [];
  return polygonSignedArea(points) >= 0 ? [...points] : [...points].reverse();
}

/**
 * Area-weighted polygon centroid in local meters, falling back to vertex mean.
 */
export function computeCentroid2D(points) {
  if (!points || points.length === 0) return { x: 0, y: 0 };
  const signedArea = polygonSignedArea(points);
  if (Math.abs(signedArea) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const p of points) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / points.length, y: sy / points.length };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  const factor = 1 / (6 * signedArea);
  return { x: cx * factor, y: cy * factor };
}

/**
 * Scale polygon vertices toward (or away from) a given center point.
 */
export function scalePolygon(points, scale, center) {
  const c = center ?? computeCentroid2D(points);
  return points.map((p) => ({
    x: c.x + (p.x - c.x) * scale,
    y: c.y + (p.y - c.y) * scale,
  }));
}

/**
 * Axis-aligned bounding box for 2D local points.
 */
export function getBounds2D(points) {
  if (!points || points.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, depth: 0 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    depth: maxY - minY,
  };
}

/**
 * Compute approximate setback envelope polygon by scaling toward centroid
 * using the average of the four setbacks (front, side, side, rear).
 *
 * Uses the equivalent inradius r_eff = 2 * Area / Perimeter so that a square
 * of side L shrinks by exactly avgSetback on every edge (scale = 1 - avg/r_eff),
 * and a 40x30 rectangle shrinks within ~0.2% of exact rectangular inset area.
 */
export function computeEnvelopePolygon(localPts, front, side, rear) {
  const avgSetback = (Math.max(0, front) + 2 * Math.max(0, side) + Math.max(0, rear)) / 4;
  const area = polygonArea(localPts);
  const perimeter = polygonPerimeter(localPts);
  const center = computeCentroid2D(localPts);

  if (area <= 0 || perimeter <= 0) {
    return {
      points: [],
      area: 0,
      avgSetback,
      scale: 0,
      center,
    };
  }

  const effectiveRadius = (2 * area) / perimeter;
  const rawScale = effectiveRadius > 0 ? 1 - avgSetback / effectiveRadius : 0;
  const scale = Math.max(0, Math.min(1, rawScale));

  if (scale <= 0) {
    return {
      points: [],
      area: 0,
      avgSetback,
      scale: 0,
      center,
    };
  }

  const points = scalePolygon(localPts, scale, center);
  const envArea = polygonArea(points);
  return {
    points,
    area: envArea,
    avgSetback,
    scale,
    center,
  };
}
