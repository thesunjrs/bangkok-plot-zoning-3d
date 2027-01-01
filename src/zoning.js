// Pure Bangkok zoning calculation engine & design option generator.
import {
  computeEnvelopePolygon,
  localMetersToLatLng,
  polygonArea,
  projectToLocalMeters,
} from './geometry.js';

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

const EPS = 1e-6;

function safeNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatOneDecimal(value) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/**
 * Computes all zoning figures for the current plot polygon and input parameters.
 */
export function calculateZoning(latLngs, inputs) {
  const validPlot = Array.isArray(latLngs) && latLngs.length >= 3;

  const roadWidth = Math.max(0, safeNum(inputs.roadWidth, 12));
  const far = Math.max(0, safeNum(inputs.far, 4));
  const osr = Math.max(0, safeNum(inputs.osr, 10));
  const setbackFront = Math.max(0, safeNum(inputs.setbackFront, 6));
  const setbackSide = Math.max(0, safeNum(inputs.setbackSide, 3));
  const setbackRear = Math.max(0, safeNum(inputs.setbackRear, 3));
  const buildingTypeMeta = BUILDING_TYPES[inputs.buildingType] || BUILDING_TYPES.mixed;
  const floorHeight = buildingTypeMeta.floorHeight;

  const rawMaxHeight = inputs.maxHeight;
  const hasUserMaxHeight =
    rawMaxHeight !== '' &&
    rawMaxHeight !== null &&
    rawMaxHeight !== undefined &&
    Number.isFinite(Number(rawMaxHeight)) &&
    Number(rawMaxHeight) > 0;
  const userMaxHeight = hasUserMaxHeight ? Number(rawMaxHeight) : null;

  // Height limit calculation
  const roadSetbackLimit = 2 * (roadWidth + setbackFront);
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

  const heightLimit = Math.min(...candidateRules.map((r) => r.value));
  const bindingRules = candidateRules.filter((r) => Math.abs(r.value - heightLimit) < 1e-6);
  const bindingRuleLabel = bindingRules.map((r) => r.label).join(' = ');

  const maxFloors = Math.max(0, Math.floor(heightLimit / floorHeight + 1e-9));

  if (!validPlot) {
    return {
      valid: false,
      localPts: [],
      centroid: null,
      plotArea: 0,
      maxGfa: 0,
      requiredOpenSpace: 0,
      envelopePts: [],
      envelopeLatLngs: [],
      envelopeArea: 0,
      avgSetback: (setbackFront + 2 * setbackSide + setbackRear) / 4,
      envelopeScale: 0,
      maxFootprint: 0,
      heightLimit,
      roadSetbackLimit,
      narrowRoadCap,
      userMaxHeight,
      bindingRuleLabel,
      floorHeight,
      maxFloors,
      far,
      osr,
      roadWidth,
      setbackFront,
      setbackSide,
      setbackRear,
      buildingTypeLabel: buildingTypeMeta.label,
    };
  }

  const { points: localPts, centroid } = projectToLocalMeters(latLngs);
  const plotArea = polygonArea(localPts);
  const maxGfa = plotArea * far;
  const requiredOpenSpace = maxGfa * (osr / 100);

  const envelope = computeEnvelopePolygon(localPts, setbackFront, setbackSide, setbackRear);
  const envelopeLatLngs =
    envelope.points.length >= 3 ? localMetersToLatLng(envelope.points, centroid) : [];

  const maxFootprint = Math.max(0, Math.min(envelope.area, plotArea - requiredOpenSpace));

  return {
    valid: true,
    localPts,
    centroid,
    plotArea,
    maxGfa,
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
    bindingRuleLabel,
    floorHeight,
    maxFloors,
    far,
    osr,
    roadWidth,
    setbackFront,
    setbackSide,
    setbackRear,
    buildingTypeLabel: buildingTypeMeta.label,
  };
}

/**
 * Generates the 3 comparative massing designs (A Tower, B Balanced, C Low-rise)
 * strictly from the calculated zoning numbers, with live pass/fail checks.
 */
export function generateDesigns(calc) {
  return DESIGN_SPECS.map((spec) => {
    if (!calc.valid) {
      return {
        ...spec,
        valid: false,
        footprint: 0,
        floors: 0,
        gfa: 0,
        height: 0,
        openSpaceLeft: 0,
        utilisation: 0,
        checks: [],
        allPass: false,
      };
    }

    const footprint = calc.maxFootprint * spec.ratio;
    const floors =
      footprint > EPS && calc.maxGfa > EPS
        ? Math.min(calc.maxFloors, Math.ceil(calc.maxGfa / footprint - 1e-9))
        : 0;
    const gfa = Math.min(calc.maxGfa, footprint * floors);
    const height = floors * calc.floorHeight;
    const openSpaceLeft = calc.plotArea - footprint;
    const utilisation = calc.maxGfa > EPS ? (gfa / calc.maxGfa) * 100 : 0;

    // Live pass/fail checks computed directly from current figures
    const gfaPass = gfa <= calc.maxGfa + EPS;
    const gfaReason = gfaPass
      ? `${formatOneDecimal(gfa)} / ${formatOneDecimal(calc.maxGfa)} m²`
      : `Over max by ${formatOneDecimal(gfa - calc.maxGfa)} m²`;

    let envelopePass = false;
    let envelopeReason = '';
    if (calc.envelopeArea <= EPS) {
      envelopePass = false;
      envelopeReason = 'Setbacks leave no buildable envelope (0.0 m²)';
    } else if (footprint <= calc.envelopeArea + EPS) {
      envelopePass = true;
      envelopeReason = `${formatOneDecimal(footprint)} / ${formatOneDecimal(calc.envelopeArea)} m²`;
    } else {
      envelopePass = false;
      envelopeReason = `Over envelope by ${formatOneDecimal(footprint - calc.envelopeArea)} m²`;
    }

    const osrPass = openSpaceLeft >= calc.requiredOpenSpace - EPS;
    const osrReason = osrPass
      ? `${formatOneDecimal(openSpaceLeft)} / ${formatOneDecimal(calc.requiredOpenSpace)} m²`
      : `Short by ${formatOneDecimal(calc.requiredOpenSpace - openSpaceLeft)} m²`;

    const heightPass = height <= calc.heightLimit + EPS;
    const heightReason = heightPass
      ? `${formatOneDecimal(height)} / ${formatOneDecimal(calc.heightLimit)} m`
      : `Over limit by ${formatOneDecimal(height - calc.heightLimit)} m`;

    const checks = [
      { id: 'gfa', label: 'GFA within max', pass: gfaPass, detail: gfaReason },
      { id: 'env', label: 'Footprint within envelope', pass: envelopePass, detail: envelopeReason },
      { id: 'osr', label: 'Open space meets OSR', pass: osrPass, detail: osrReason },
      { id: 'height', label: 'Height within limit', pass: heightPass, detail: heightReason },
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
      checks,
      allPass: checks.every((c) => c.pass),
    };
  });
}
