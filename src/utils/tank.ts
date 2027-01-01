import type {
  TankGeometryType,
  TankNode,
  TankShape,
  TankVolumeCurvePoint,
} from '../types/network';

export const TANK_GEOMETRY_OPTIONS: {
  value: TankGeometryType;
  label: string;
  shortLabel: string;
}[] = [
  {
    value: 'circular',
    label: 'Melingkar (Circular)',
    shortLabel: 'Melingkar',
  },
  {
    value: 'uniform_area',
    label: 'Area Seragam (Uniform Area)',
    shortLabel: 'Area Seragam',
  },
  {
    value: 'volume',
    label: 'Volume',
    shortLabel: 'Volume',
  },
];

export const TANK_SHAPE_OPTIONS: {
  value: TankShape;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'circular', label: 'Melingkar', shortLabel: 'Melingkar' },
  { value: 'rectangular', label: 'Persegi', shortLabel: 'Persegi' },
  { value: 'uniform_area', label: 'Area Seragam', shortLabel: 'Area Seragam' },
];

export function getTankGeometryType(tank: TankNode): TankGeometryType {
  if (
    tank.geometryType === 'circular' ||
    tank.geometryType === 'uniform_area' ||
    tank.geometryType === 'volume'
  ) {
    return tank.geometryType;
  }
  if (tank.tankShape === 'uniform_area') {
    return 'uniform_area';
  }
  return 'circular';
}

export function getTankShape(tank: TankNode): TankShape {
  if (
    tank.tankShape === 'rectangular' ||
    tank.tankShape === 'uniform_area' ||
    tank.tankShape === 'circular'
  ) {
    return tank.tankShape;
  }
  return getTankGeometryType(tank) === 'uniform_area'
    ? 'uniform_area'
    : 'circular';
}

export function getTankGeometryLabel(type: TankGeometryType): string {
  switch (type) {
    case 'uniform_area':
      return 'Area Seragam';
    case 'volume':
      return 'Volume';
    default:
      return 'Melingkar';
  }
}

export function getTankShapeLabel(shape: TankShape | TankGeometryType): string {
  switch (shape) {
    case 'rectangular':
      return 'Persegi';
    case 'uniform_area':
      return 'Area Seragam';
    case 'volume':
      return 'Volume';
    default:
      return 'Melingkar';
  }
}

function safePos(val: unknown, fallback: number, min = 0.01): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(min, n);
}

function safeNonNeg(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function getTankDimensions(tank: TankNode): {
  geometryType: TankGeometryType;
  shape: TankShape;
  diameter: number;
  width: number;
  length: number;
  area: number;
  minLevel: number;
  maxLevel: number;
  currentLevel: number;
  minVolume: number;
  maxVolume: number;
} {
  const geometryType = getTankGeometryType(tank);
  const shape = getTankShape(tank);

  const minLevel = safeNonNeg(tank.minLevel, 0);
  const maxLevel = Math.max(minLevel + 0.01, safePos(tank.maxLevel, Math.max(minLevel + 1, 10), 0.01));
  const currentLevel = safeNonNeg(tank.initialLevel, minLevel);

  const diameter = safePos(tank.diameter, 12, 0.1);
  const circularArea = Math.max(0.01, (Math.PI * diameter * diameter) / 4);
  const fallbackSide = Math.max(0.5, Number(Math.sqrt(circularArea).toFixed(2)));

  const width = safePos(tank.width, fallbackSide, 0.1);
  const length = safePos(tank.length, fallbackSide, 0.1);
  const hasExplicitArea = Number.isFinite(Number(tank.area)) && Number(tank.area) > 0;
  const legacyRectArea =
    !tank.geometryType && shape === 'rectangular' ? Math.max(0.01, width * length) : null;
  const area = hasExplicitArea
    ? Math.max(0.01, Number(tank.area))
    : Number((legacyRectArea ?? circularArea).toFixed(2));

  const fallbackBaseArea = geometryType === 'uniform_area' ? area : circularArea;
  const defaultMinVol = Number((fallbackBaseArea * minLevel).toFixed(1));
  const defaultMaxVol = Math.max(
    defaultMinVol + 0.1,
    Number((fallbackBaseArea * maxLevel).toFixed(1))
  );

  const minVolume =
    Number.isFinite(Number(tank.minVolume)) && Number(tank.minVolume) >= 0
      ? Number(tank.minVolume)
      : defaultMinVol;
  const maxVolume =
    Number.isFinite(Number(tank.maxVolume)) && Number(tank.maxVolume) > minVolume
      ? Number(tank.maxVolume)
      : Math.max(minVolume + 0.1, defaultMaxVol);

  return {
    geometryType,
    shape,
    diameter,
    width,
    length,
    area,
    minLevel,
    maxLevel,
    currentLevel,
    minVolume,
    maxVolume,
  };
}

export function getTankBaseAreaM2(tank: TankNode): number {
  const d = getTankDimensions(tank);
  if (d.geometryType === 'uniform_area') {
    return Math.max(0.01, d.area);
  }
  if (d.geometryType === 'volume') {
    const levelSpan = Math.max(0.01, d.maxLevel - d.minLevel);
    const volSpan = Math.max(0.01, d.maxVolume - d.minVolume);
    return Math.max(0.01, volSpan / levelSpan);
  }
  if (!tank.geometryType && d.shape === 'rectangular') {
    return Math.max(0.01, d.width * d.length);
  }
  return Math.max(0.01, (Math.PI * d.diameter * d.diameter) / 4);
}

export function getEquivalentDiameterM(tank: TankNode): number {
  const area = getTankBaseAreaM2(tank);
  return Number(Math.sqrt((4 * area) / Math.PI).toFixed(2));
}

export function getTankGeometryBadgeText(tank: TankNode): string {
  const d = getTankDimensions(tank);
  if (d.geometryType === 'uniform_area') {
    return `Area Seragam ${Number(d.area.toFixed(2))} m²`;
  }
  if (d.geometryType === 'volume') {
    return `Volume ${formatVolumeM3(d.maxVolume)}`;
  }
  if (!tank.geometryType && d.shape === 'rectangular') {
    return `Persegi ${d.length} × ${d.width} m`;
  }
  return `Melingkar Ø ${Number(d.diameter.toFixed(2))} m`;
}

export function sortVolumeCurve(
  points?: TankVolumeCurvePoint[]
): TankVolumeCurvePoint[] {
  if (!Array.isArray(points) || points.length === 0) return [];
  const valid = points
    .filter(
      (pt) =>
        pt &&
        Number.isFinite(Number(pt.level)) &&
        Number.isFinite(Number(pt.volume)) &&
        Number(pt.level) >= 0 &&
        Number(pt.volume) >= 0
    )
    .map((pt) => ({
      level: Number(pt.level),
      volume: Number(pt.volume),
    }))
    .sort((a, b) => a.level - b.level);

  const deduped: TankVolumeCurvePoint[] = [];
  for (const pt of valid) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.level - pt.level) < 1e-6) {
      deduped[deduped.length - 1] = pt;
    } else {
      deduped.push(pt);
    }
  }
  return deduped;
}

export function interpolateVolumeFromCurve(
  curve: TankVolumeCurvePoint[],
  level: number
): number | null {
  const sorted = sortVolumeCurve(curve);
  if (sorted.length < 2) return null;

  const h = Math.max(0, Number.isFinite(level) ? level : 0);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (h <= first.level) {
    if (first.level > 0 && first.volume > 0) {
      return (h / first.level) * first.volume;
    }
    return first.volume;
  }

  if (h >= last.level) {
    return last.volume;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (h >= a.level && h <= b.level) {
      const span = b.level - a.level;
      if (span <= 0) return b.volume;
      const t = (h - a.level) / span;
      return a.volume + t * (b.volume - a.volume);
    }
  }

  return last.volume;
}

export interface TankVolumeSummary {
  geometryType: TankGeometryType;
  shape: TankShape;
  baseAreaM2: number;
  currentVolumeM3: number;
  minVolumeM3: number;
  totalVolumeM3: number;
  remainingVolumeM3: number;
  activeCapacityM3: number;
  fillPercent: number;
  source: 'curve' | 'geometry' | 'volume_range';
  sortedCurve: TankVolumeCurvePoint[];
}

export function computeTankVolumeAtLevel(
  tank: TankNode,
  level: number
): { volumeM3: number; source: 'curve' | 'geometry' | 'volume_range' } {
  const d = getTankDimensions(tank);
  const h = safeNonNeg(level, 0);

  if (d.geometryType === 'volume') {
    const span = Math.max(0.01, d.maxLevel - d.minLevel);
    const t = Math.max(0, Math.min(1, (h - d.minLevel) / span));
    const vol = d.minVolume + t * Math.max(0, d.maxVolume - d.minVolume);
    return { volumeM3: Math.max(0, vol), source: 'volume_range' };
  }

  const sortedCurve = sortVolumeCurve(tank.volumeCurve);
  if (sortedCurve.length >= 2) {
    const v = interpolateVolumeFromCurve(sortedCurve, h);
    if (v !== null && Number.isFinite(v)) {
      return { volumeM3: Math.max(0, v), source: 'curve' };
    }
  }

  const area = getTankBaseAreaM2(tank);
  return { volumeM3: Math.max(0, area * h), source: 'geometry' };
}

export function computeTankVolumeSummary(tank: TankNode): TankVolumeSummary {
  const d = getTankDimensions(tank);
  const baseAreaM2 = getTankBaseAreaM2(tank);
  const sortedCurve = sortVolumeCurve(tank.volumeCurve);

  const cur = computeTankVolumeAtLevel(tank, d.currentLevel);
  const min = computeTankVolumeAtLevel(tank, d.minLevel);
  const max = computeTankVolumeAtLevel(tank, d.maxLevel);

  const maxCurveVol =
    cur.source === 'curve' && sortedCurve.length >= 2
      ? sortedCurve[sortedCurve.length - 1].volume
      : 0;

  const totalVolumeM3 =
    d.geometryType === 'volume'
      ? Math.max(0.01, d.maxVolume)
      : cur.source === 'curve'
        ? Math.max(0.01, max.volumeM3, maxCurveVol)
        : Math.max(0.01, max.volumeM3);

  const minVolumeM3 = d.geometryType === 'volume' ? d.minVolume : min.volumeM3;
  const remainingVolumeM3 = Math.max(0, totalVolumeM3 - cur.volumeM3);
  const activeCapacityM3 = Math.max(0, totalVolumeM3 - minVolumeM3);
  const fillPercent =
    totalVolumeM3 > 0
      ? Math.min(100, Math.max(0, (cur.volumeM3 / totalVolumeM3) * 100))
      : 0;

  return {
    geometryType: d.geometryType,
    shape: d.shape,
    baseAreaM2,
    currentVolumeM3: cur.volumeM3,
    minVolumeM3,
    totalVolumeM3,
    remainingVolumeM3,
    activeCapacityM3,
    fillPercent,
    source: cur.source,
    sortedCurve,
  };
}

export function generateVolumeCurveFromGeometry(
  tank: TankNode,
  segments = 4
): TankVolumeCurvePoint[] {
  const d = getTankDimensions(tank);
  const area = getTankBaseAreaM2(tank);
  const points: TankVolumeCurvePoint[] = [];

  if (d.geometryType === 'volume') {
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const level = Number((d.minLevel + t * (d.maxLevel - d.minLevel)).toFixed(2));
      const volume = Number((d.minVolume + t * (d.maxVolume - d.minVolume)).toFixed(1));
      points.push({ level, volume });
    }
    return points;
  }

  for (let i = 0; i <= segments; i++) {
    const level = Number(((d.maxLevel * i) / segments).toFixed(2));
    const volume = Number((area * level).toFixed(1));
    points.push({ level, volume });
  }
  return points;
}

export function convertTankGeometryPatch(
  tank: TankNode,
  nextType: TankGeometryType
): Partial<TankNode> {
  const d = getTankDimensions(tank);
  const currentArea = getTankBaseAreaM2(tank);
  const currentSummary = computeTankVolumeSummary(tank);

  if (nextType === 'uniform_area') {
    const nextArea = Number(Math.max(1, currentArea).toFixed(2));
    const eqDiam = Number(Math.sqrt((4 * nextArea) / Math.PI).toFixed(2));
    return {
      geometryType: 'uniform_area',
      tankShape: 'uniform_area',
      area: nextArea,
      diameter: eqDiam,
    };
  }

  if (nextType === 'volume') {
    const minVol = Math.max(0, Number(currentSummary.minVolumeM3.toFixed(1)));
    const maxVol = Math.max(
      minVol + 1,
      Number(currentSummary.totalVolumeM3.toFixed(1))
    );
    const eqArea = Math.max(0.01, (maxVol - minVol) / Math.max(0.01, d.maxLevel - d.minLevel));
    const eqDiam = Number(Math.sqrt((4 * eqArea) / Math.PI).toFixed(2));
    return {
      geometryType: 'volume',
      minVolume: minVol,
      maxVolume: maxVol,
      diameter: Math.max(0.5, eqDiam),
    };
  }

  const nextDiam = Number(
    Math.max(0.5, Math.sqrt((4 * currentArea) / Math.PI)).toFixed(2)
  );
  return {
    geometryType: 'circular',
    tankShape: 'circular',
    diameter: nextDiam,
  };
}

export function convertTankShapePatch(
  tank: TankNode,
  nextShape: TankShape
): Partial<TankNode> {
  if (nextShape === 'uniform_area') {
    return convertTankGeometryPatch(tank, 'uniform_area');
  }
  if (nextShape === 'rectangular') {
    const currentArea = getTankBaseAreaM2(tank);
    const side = Math.max(1, Number(Math.sqrt(currentArea).toFixed(2)));
    const width = safePos(tank.width, side, 0.5);
    const length = safePos(tank.length, Number((currentArea / width).toFixed(2)), 0.5);
    const eqDiam = Number(Math.sqrt((4 * width * length) / Math.PI).toFixed(2));
    return {
      geometryType: 'uniform_area',
      tankShape: 'rectangular',
      width,
      length,
      area: Number((width * length).toFixed(2)),
      diameter: eqDiam,
    };
  }
  return convertTankGeometryPatch(tank, 'circular');
}

export function formatVolumeM3(volumeM3: number): string {
  if (!Number.isFinite(volumeM3)) return '0 m³';
  if (volumeM3 >= 1000) {
    return `${volumeM3.toLocaleString('en-US', {
      maximumFractionDigits: 1,
    })} m³`;
  }
  return `${volumeM3.toFixed(1)} m³`;
}
