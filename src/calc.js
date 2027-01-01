// Pure Bangkok zoning calculation engine & 2D geometry utilities.
// Zero DOM access, zero Leaflet/Three.js imports — runs cleanly in Node and browser.

export const BANGKOK_CENTER = { lat: 13.737, lng: 100.56 };

export const ZONE_PRESETS = {
  'low-rise': {
    label: 'Low-rise preset',
    far: 2,
    osr: 12,
  },
  'mid-rise': {
    label: 'Mid-rise preset',
    far: 4,
    osr: 10,
  },
  'high-rise': {
    label: 'High-rise preset',
    far: 8,
    osr: 8,
  },
  custom: {
    label: 'Custom',
  },
};

export const BUILDING_TYPES = {
  residential: {
    label: 'Residential',
    floorHeight: 3.0,
  },
  commercial: {
    label: 'Commercial',
    floorHeight: 3.6,
  },
  mixed: {
    label: 'Mixed use',
    floorHeight: 3.3,
  },
};

export const DESIGN_SPECS = [
  { id: 'A', name: 'A Tower', ratio: 0.45, color: 0x4676ab, accentHex: '#2c5282' },
  { id: 'B', name: 'B Balanced', ratio: 0.7, color: 0x2f8f8b, accentHex: '#1e6b6b' },
  { id: 'C', name: 'C Low-rise', ratio: 0.95, color: 0xc97856, accentHex: '#b05a3a' },
];

const METERS_PER_DEG_LAT = 110540;
const METERS_PER_DEG_LNG_EQ = 111320;
const EPS = 1e-6;
const FLOOR_EPS = 1e-9;

export function formatOneDecimal(value) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

// ---------------------------------------------------------------------------
// Pure geometry helpers (single source of truth for map & 3D scene)
// ---------------------------------------------------------------------------

/**
 * Generates a rectangular sample plot approximately 40m x 30m centered at
 * BANGKOK_CENTER, ordered counter-clockwise from south-west.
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
  if (!Array.isArray(latLngs) || latLngs.length === 0) {
    return { ...BANGKOK_CENTER };
  }
  let sumLat = 0;
  let sumLng = 0;
  let count = 0;
  for (const pt of latLngs) {
    if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) {
      sumLat += pt.lat;
      sumLng += pt.lng;
      count++;
    }
  }
  if (count === 0) return { ...BANGKOK_CENTER };
  return {
    lat: sumLat / count,
    lng: sumLng / count,
  };
}

/**
 * Project lat/lng points into local meter coordinates relative to the centroid.
 * x = (lng - cLng) * 111320 * cos(cLat * Math.PI / 180)  (+x is East)
 * y = (lat - cLat) * 110540                               (+y is North)
 */
export function projectToLocalMeters(latLngs) {
  const centroid = computeLatLngCentroid(latLngs);
  const cosLat = Math.cos((centroid.lat * Math.PI) / 180);
  const safeLatLngs = Array.isArray(latLngs) ? latLngs : [];
  const points = safeLatLngs.map((pt) => ({
    x: (pt.lng - centroid.lng) * METERS_PER_DEG_LNG_EQ * cosLat,
    y: (pt.lat - centroid.lat) * METERS_PER_DEG_LAT,
  }));
  return { points, centroid, cosLat };
}

/**
 * Convert local meter points back into lat/lng using the reference centroid.
 */
export function localMetersToLatLng(points, centroid) {
  if (!Array.isArray(points) || !centroid) return [];
  const cosLat = Math.cos((centroid.lat * Math.PI) / 180);
  if (Math.abs(cosLat) < FLOOR_EPS) return [];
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
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      return 0;
    }
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/**
 * Unsigned polygon area in m² via the shoelace formula.
 */
export function polygonArea(points) {
  return Math.abs(polygonSignedArea(points));
}

/**
 * Closed polygon perimeter in meters.
 */
export function polygonPerimeter(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      continue;
    }
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/**
 * Area-weighted polygon centroid in local meters, falling back to vertex mean.
 */
export function computeCentroid2D(points) {
  if (!Array.isArray(points) || points.length === 0) return { x: 0, y: 0 };
  const signedArea = polygonSignedArea(points);
  if (Math.abs(signedArea) < EPS) {
    let sx = 0;
    let sy = 0;
    let count = 0;
    for (const p of points) {
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        sx += p.x;
        sy += p.y;
        count++;
      }
    }
    return count > 0 ? { x: sx / count, y: sy / count } : { x: 0, y: 0 };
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
 * Ensure counter-clockwise winding for consistent extrusion and rendering.
 */
export function ensureCCW(points) {
  if (!Array.isArray(points) || points.length < 3) return Array.isArray(points) ? [...points] : [];
  return polygonSignedArea(points) >= 0 ? [...points] : [...points].reverse();
}

/**
 * Scale polygon vertices toward (or away from) a given center point.
 */
export function scalePolygon(points, scale, center) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const safeScale = Number.isFinite(scale) ? scale : 0;
  const c = center ?? computeCentroid2D(points);
  return points.map((p) => ({
    x: c.x + (p.x - c.x) * safeScale,
    y: c.y + (p.y - c.y) * safeScale,
  }));
}

/**
 * Axis-aligned bounding box for 2D local points.
 */
export function getBounds2D(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, depth: 0 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    found = true;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!found) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, depth: 0 };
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

function isFinitePoint(p) {
  return Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

function orient2D(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a, b, p, tol) {
  return (
    p.x >= Math.min(a.x, b.x) - tol &&
    p.x <= Math.max(a.x, b.x) + tol &&
    p.y >= Math.min(a.y, b.y) - tol &&
    p.y <= Math.max(a.y, b.y) + tol
  );
}

function segmentsIntersect(a, b, c, d) {
  const lenAB = Math.hypot(b.x - a.x, b.y - a.y);
  const lenCD = Math.hypot(d.x - c.x, d.y - c.y);
  // Skip degenerate zero-length edges to avoid false positives from duplicate vertices
  if (lenAB <= FLOOR_EPS || lenCD <= FLOOR_EPS) return false;

  const coordTol = 1e-9;
  // Fast bounding-box rejection
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) - coordTol ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) - coordTol ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) - coordTol ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y) - coordTol
  ) {
    return false;
  }

  const crossTol = 1e-9 * Math.max(1, lenAB * lenCD);
  const o1 = orient2D(a, b, c);
  const o2 = orient2D(a, b, d);
  const o3 = orient2D(c, d, a);
  const o4 = orient2D(c, d, b);

  // Proper crossing
  if (
    ((o1 > crossTol && o2 < -crossTol) || (o1 < -crossTol && o2 > crossTol)) &&
    ((o3 > crossTol && o4 < -crossTol) || (o3 < -crossTol && o4 > crossTol))
  ) {
    return true;
  }

  // Collinear overlap or endpoint touching non-adjacent edge
  if (Math.abs(o1) <= crossTol && onSegment(a, b, c, coordTol)) return true;
  if (Math.abs(o2) <= crossTol && onSegment(a, b, d, coordTol)) return true;
  if (Math.abs(o3) <= crossTol && onSegment(c, d, a, coordTol)) return true;
  if (Math.abs(o4) <= crossTol && onSegment(c, d, b, coordTol)) return true;

  return false;
}

/**
 * Detects whether any two non-adjacent polygon edges intersect (proper crossing
 * or collinear overlap). Handles 4+ vertices safely; never throws on degenerate edges.
 */
export function hasSelfIntersection(points) {
  if (!Array.isArray(points) || points.length < 4) return false;

  // Deduplicate consecutive coincident vertices (including wrap-around) so
  // double-clicked points don't make geometrically adjacent edges look non-adjacent.
  const clean = [];
  for (const pt of points) {
    if (!isFinitePoint(pt)) continue;
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > FLOOR_EPS) {
      clean.push(pt);
    }
  }
  if (clean.length > 1) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= FLOOR_EPS) {
      clean.pop();
    }
  }

  const n = clean.length;
  if (n < 4) return false;

  for (let i = 0; i < n; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // Skip adjacent edges (including closing edge pair 0 and n-1)
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const c = clean[j];
      const d = clean[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Compute approximate setback envelope polygon by scaling toward centroid
 * using average setback = (front + 2*side + rear) / 4 and
 * effectiveRadius = 2 * area / perimeter, clamping scale to [0, 1].
 */
export function computeEnvelopePolygon(localPts, front, side, rear) {
  const safeFront = Math.max(0, Number.isFinite(Number(front)) ? Number(front) : 0);
  const safeSide = Math.max(0, Number.isFinite(Number(side)) ? Number(side) : 0);
  const safeRear = Math.max(0, Number.isFinite(Number(rear)) ? Number(rear) : 0);
  const avgSetback = (safeFront + 2 * safeSide + safeRear) / 4;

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

// ---------------------------------------------------------------------------
// Input sanitization & main zoning calculation contract
// ---------------------------------------------------------------------------

function clampInput(raw, { label, min = 0, max = Infinity, unit = '', warnings }) {
  const isBlank =
    raw === undefined ||
    raw === null ||
    (typeof raw === 'string' && raw.trim() === '');

  if (isBlank) {
    warnings.push(`${label} is empty; clamped to ${min}${unit}.`);
    return min;
  }

  const num = Number(raw);
  if (!Number.isFinite(num)) {
    warnings.push(`${label} is invalid; clamped to ${min}${unit}.`);
    return min;
  }

  if (num < min) {
    warnings.push(`${label} cannot be below ${min}${unit}; clamped to ${min}${unit}.`);
    return min;
  }

  if (num > max) {
    warnings.push(`${label} cannot exceed ${max}${unit}; clamped to ${max}${unit}.`);
    return max;
  }

  return num;
}

function buildDesignOptions({
  validPlot,
  plotArea,
  maxGFA,
  requiredOpenSpace,
  envelopePts,
  envelopeArea,
  envelopeCenter,
  maxFootprint,
  heightLimit,
  floorHeight,
  maxFloors,
}) {
  return DESIGN_SPECS.map((spec) => {
    if (!validPlot) {
      return {
        ...spec,
        valid: false,
        footprint: 0,
        floors: 0,
        gfa: 0,
        height: 0,
        openSpaceLeft: 0,
        utilisation: 0,
        buildingPts: [],
        checks: [],
        allPass: false,
      };
    }

    const footprint = Math.max(0, maxFootprint * spec.ratio);
    const floors =
      footprint > EPS && maxGFA > EPS && maxFloors >= 1
        ? Math.min(maxFloors, Math.ceil(maxGFA / footprint - FLOOR_EPS))
        : 0;
    const gfa = Math.min(maxGFA, footprint * floors);
    const height = floors * floorHeight;
    const openSpaceLeft = plotArea - footprint;
    const utilisation = maxGFA > EPS ? (gfa / maxGFA) * 100 : 0;

    const buildingPts =
      envelopeArea > EPS && footprint > EPS && envelopePts.length >= 3
        ? ensureCCW(scalePolygon(envelopePts, Math.sqrt(footprint / envelopeArea), envelopeCenter))
        : [];

    // Live pass/fail checks computed strictly from current metrics
    const gfaPass = gfa <= maxGFA + EPS;
    const gfaDetail = gfaPass
      ? `${formatOneDecimal(gfa)} / ${formatOneDecimal(maxGFA)} m²`
      : `Over max by ${formatOneDecimal(gfa - maxGFA)} m²`;

    let envelopePass = false;
    let envelopeDetail = '';
    if (envelopeArea <= EPS) {
      envelopePass = false;
      envelopeDetail = 'Setbacks leave no buildable envelope (0.0 m²)';
    } else if (footprint <= envelopeArea + EPS) {
      envelopePass = true;
      envelopeDetail = `${formatOneDecimal(footprint)} / ${formatOneDecimal(envelopeArea)} m²`;
    } else {
      envelopePass = false;
      envelopeDetail = `Over envelope by ${formatOneDecimal(footprint - envelopeArea)} m²`;
    }

    const osrPass = openSpaceLeft >= requiredOpenSpace - EPS;
    const osrDetail = osrPass
      ? `${formatOneDecimal(openSpaceLeft)} / ${formatOneDecimal(requiredOpenSpace)} m²`
      : `Short by ${formatOneDecimal(requiredOpenSpace - openSpaceLeft)} m²`;

    let heightPass = false;
    let heightDetail = '';
    if (maxFloors < 1) {
      heightPass = false;
      heightDetail = `Height limit ${formatOneDecimal(heightLimit)} m < 1 floor (${formatOneDecimal(floorHeight)} m)`;
    } else if (height <= heightLimit + EPS) {
      heightPass = true;
      heightDetail = `${formatOneDecimal(height)} / ${formatOneDecimal(heightLimit)} m`;
    } else {
      heightPass = false;
      heightDetail = `Over limit by ${formatOneDecimal(height - heightLimit)} m`;
    }

    const checks = [
      { id: 'gfa', label: 'GFA within max', pass: gfaPass, detail: gfaDetail },
      { id: 'env', label: 'Footprint within envelope', pass: envelopePass, detail: envelopeDetail },
      { id: 'osr', label: 'Open space meets OSR', pass: osrPass, detail: osrDetail },
      { id: 'height', label: 'Height within limit', pass: heightPass, detail: heightDetail },
    ];

    return {
      ...spec,
      valid: true,
      footprint,
      floors,
      gfa,
      height,
      openSpaceLeft,
      utilisation,
      buildingPts,
      checks,
      allPass: checks.every((c) => c.pass),
    };
  });
}

/**
 * Pure main zoning calculation contract.
 * Input state:
 * {
 *   polygonLatLngs: Array<{ lat: number, lng: number }>,
 *   zone: string,
 *   roadWidth: number | string,
 *   buildingType: 'residential' | 'commercial' | 'mixed',
 *   far: number | string,
 *   osr: number | string,
 *   setbacks: { front: number | string, side: number | string, rear: number | string },
 *   maxHeight: number | string | null | undefined,
 * }
 */
export function calcZoning(state = {}) {
  const warnings = [];
  const rawLatLngs = state.polygonLatLngs;
  const rawSetbacks = state.setbacks && typeof state.setbacks === 'object' ? state.setbacks : {};

  const roadWidth = clampInput(state.roadWidth, {
    label: 'Road width',
    min: 0,
    unit: ' m',
    warnings,
  });
  const far = clampInput(state.far, {
    label: 'FAR',
    min: 0,
    unit: '',
    warnings,
  });
  const osr = clampInput(state.osr, {
    label: 'OSR',
    min: 0,
    max: 100,
    unit: '%',
    warnings,
  });
  const setbacks = {
    front: clampInput(rawSetbacks.front, {
      label: 'Front setback',
      min: 0,
      unit: ' m',
      warnings,
    }),
    side: clampInput(rawSetbacks.side, {
      label: 'Side setback',
      min: 0,
      unit: ' m',
      warnings,
    }),
    rear: clampInput(rawSetbacks.rear, {
      label: 'Rear setback',
      min: 0,
      unit: ' m',
      warnings,
    }),
  };

  let buildingTypeMeta = BUILDING_TYPES[state.buildingType];
  if (!buildingTypeMeta) {
    if (state.buildingType !== undefined && state.buildingType !== null && state.buildingType !== '') {
      warnings.push(`Unknown building type "${state.buildingType}"; using Mixed use (3.3 m/floor).`);
    }
    buildingTypeMeta = BUILDING_TYPES.mixed;
  }
  const floorHeight = buildingTypeMeta.floorHeight;

  // Optional user maxHeight: blank means no cap; non-blank <= 0 or NaN is ignored with warning
  const rawMaxHeight = state.maxHeight;
  const isMaxHeightBlank =
    rawMaxHeight === undefined ||
    rawMaxHeight === null ||
    (typeof rawMaxHeight === 'string' && rawMaxHeight.trim() === '');

  let userMaxHeight = null;
  if (!isMaxHeightBlank) {
    const parsed = Number(rawMaxHeight);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      warnings.push('Max height must be greater than 0 m; ignored.');
    } else {
      userMaxHeight = parsed;
    }
  }

  // Height limit rules
  const roadSetbackLimit = 2 * (roadWidth + setbacks.front);
  const narrowRoadCap = roadWidth < 10 ? 23 : null;

  const candidateRules = [
    { key: 'road', label: '2 × (road + front setback)', value: roadSetbackLimit },
  ];
  if (narrowRoadCap !== null) {
    candidateRules.push({
      key: 'narrow',
      label: 'Road < 10 m cap (23 m)',
      value: narrowRoadCap,
    });
  }
  if (userMaxHeight !== null) {
    candidateRules.push({
      key: 'user',
      label: `User max height (${formatOneDecimal(userMaxHeight)} m)`,
      value: userMaxHeight,
    });
  }

  const heightLimit = Math.max(0, Math.min(...candidateRules.map((r) => r.value)));
  const bindingRules = candidateRules.filter((r) => Math.abs(r.value - heightLimit) < EPS);
  const bindingHeightRule = bindingRules.map((r) => r.label).join(' = ');

  const maxFloors = Math.max(0, Math.floor(heightLimit / floorHeight + FLOOR_EPS));

  if (maxFloors < 1) {
    warnings.push(
      `Height limit (${formatOneDecimal(heightLimit)} m) is lower than 1 floor (${formatOneDecimal(floorHeight)} m).`
    );
  }

  const avgSetback = (setbacks.front + 2 * setbacks.side + setbacks.rear) / 4;

  const hasValidPoints =
    Array.isArray(rawLatLngs) &&
    rawLatLngs.length >= 3 &&
    rawLatLngs.every((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));

  if (!hasValidPoints) {
    warnings.unshift('Plot polygon needs at least 3 valid vertices.');
    const designs = buildDesignOptions({
      validPlot: false,
      plotArea: 0,
      maxGFA: 0,
      requiredOpenSpace: 0,
      envelopePts: [],
      envelopeArea: 0,
      envelopeCenter: { x: 0, y: 0 },
      maxFootprint: 0,
      heightLimit,
      floorHeight,
      maxFloors,
    });

    return {
      valid: false,
      warnings,
      isSelfIntersecting: false,
      localPts: [],
      centroid: null,
      plotArea: 0,
      maxGFA: 0,
      requiredOpenSpace: 0,
      envelopePts: [],
      envelopeLatLngs: [],
      envelopeArea: 0,
      envelopeCenter: { x: 0, y: 0 },
      avgSetback,
      envelopeScale: 0,
      maxFootprint: 0,
      heightLimit,
      roadSetbackLimit,
      narrowRoadCap,
      userMaxHeight,
      bindingHeightRule,
      floorHeight,
      maxFloors,
      far,
      osr,
      roadWidth,
      setbacks,
      buildingTypeLabel: buildingTypeMeta.label,
      designs,
    };
  }

  const { points: localPts, centroid } = projectToLocalMeters(rawLatLngs);
  const isSelfIntersecting = hasSelfIntersection(localPts);
  if (isSelfIntersecting) {
    warnings.push('Self-intersecting polygon: edges cross. Area and envelope are approximate.');
  }

  const plotArea = polygonArea(localPts);
  if (plotArea <= EPS) {
    warnings.push('Plot polygon has zero area. Adjust vertices to enclose an area.');
  }

  const maxGFA = plotArea * far;
  const requiredOpenSpace = maxGFA * (osr / 100);

  const envelope = computeEnvelopePolygon(localPts, setbacks.front, setbacks.side, setbacks.rear);
  const envelopeLatLngs =
    envelope.points.length >= 3 ? localMetersToLatLng(envelope.points, centroid) : [];

  if (plotArea > EPS && envelope.area <= EPS) {
    warnings.push('Setbacks leave no buildable envelope (0.0 m²).');
  }

  if (requiredOpenSpace > plotArea + EPS) {
    warnings.push(
      `Required open space (${formatOneDecimal(requiredOpenSpace)} m²) exceeds plot area (${formatOneDecimal(plotArea)} m²). Max footprint floored at 0.0 m².`
    );
  }

  const maxFootprint = Math.max(0, Math.min(envelope.area, plotArea - requiredOpenSpace));

  const designs = buildDesignOptions({
    validPlot: true,
    plotArea,
    maxGFA,
    requiredOpenSpace,
    envelopePts: envelope.points,
    envelopeArea: envelope.area,
    envelopeCenter: envelope.center,
    maxFootprint,
    heightLimit,
    floorHeight,
    maxFloors,
  });

  return {
    valid: true,
    warnings,
    isSelfIntersecting,
    localPts,
    centroid,
    plotArea,
    maxGFA,
    requiredOpenSpace,
    envelopePts: envelope.points,
    envelopeLatLngs,
    envelopeArea: envelope.area,
    envelopeCenter: envelope.center,
    avgSetback: envelope.avgSetback,
    envelopeScale: envelope.scale,
    maxFootprint,
    heightLimit,
    roadSetbackLimit,
    narrowRoadCap,
    userMaxHeight,
    bindingHeightRule,
    floorHeight,
    maxFloors,
    far,
    osr,
    roadWidth,
    setbacks,
    buildingTypeLabel: buildingTypeMeta.label,
    designs,
  };
}
