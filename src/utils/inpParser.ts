import type {
  HydraulicLink,
  HydraulicNetwork,
  HydraulicNode,
  JunctionNode,
  PipeLink,
  PumpLink,
  ReservoirNode,
  TankGeometryType,
  TankNode,
  TankShape,
  TankVolumeCurvePoint,
} from '../types/network';
import { haversinePolylineLengthMeters } from './geo';
import { getEquivalentDiameterM, sortVolumeCurve } from './tank';

const DEFAULT_ORIGIN_LAT = -6.912;
const DEFAULT_ORIGIN_LNG = 107.608;

function parseNumber(val: string | undefined, fallback = 0): number {
  if (val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Parses an EPANET .inp text file supporting [JUNCTIONS], [RESERVOIRS], [TANKS],
 * [PIPES], [PUMPS], [COORDINATES], and [STATUS].
 * Automatically detects planar X/Y coordinates vs geographic lat/lng coordinates.
 */
export function parseEpanetInp(inpText: string, fallbackName = 'Imported EPANET Network'): HydraulicNetwork {
  const lines = inpText.split(/\r?\n/);
  let currentSection = '';

  const junctions: JunctionNode[] = [];
  const reservoirs: ReservoirNode[] = [];
  const tanks: TankNode[] = [];
  const pipes: PipeLink[] = [];
  const pumps: PumpLink[] = [];
  const rawCoords = new Map<string, { x: number; y: number }>();
  const rawVertices = new Map<string, { x: number; y: number }[]>();
  const rawCurves = new Map<string, TankVolumeCurvePoint[]>();
  const tankCurveNames = new Map<string, string>();
  const statusOverrides = new Map<string, string>();
  let titleLine = '';

  for (const rawLine of lines) {
    // Strip EPANET comments starting with ';'
    const commentIdx = rawLine.indexOf(';');
    const cleanLine = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!cleanLine) continue;

    if (cleanLine.startsWith('[') && cleanLine.endsWith(']')) {
      currentSection = cleanLine.slice(1, -1).trim().toUpperCase();
      continue;
    }

    if (currentSection === 'TITLE' && !titleLine) {
      titleLine = cleanLine;
      continue;
    }

    const tokens = cleanLine.split(/\s+/);
    if (tokens.length === 0) continue;

    switch (currentSection) {
      case 'JUNCTIONS': {
        const id = tokens[0];
        const elevation = parseNumber(tokens[1], 0);
        const baseDemand = parseNumber(tokens[2], 0);
        junctions.push({
          id,
          type: 'junction',
          lat: DEFAULT_ORIGIN_LAT,
          lng: DEFAULT_ORIGIN_LNG,
          elevation,
          baseDemand,
          demandMultiplier: 1.0,
          minPressureBar: 0.2,
        });
        break;
      }

      case 'RESERVOIRS': {
        const id = tokens[0];
        const head = parseNumber(tokens[1], 50);
        reservoirs.push({
          id,
          type: 'reservoir',
          lat: DEFAULT_ORIGIN_LAT,
          lng: DEFAULT_ORIGIN_LNG,
          head,
        });
        break;
      }

      case 'TANKS': {
        const id = tokens[0];
        const elevation = parseNumber(tokens[1], 50);
        const initialLevel = parseNumber(tokens[2], 5);
        const minLevel = parseNumber(tokens[3], 0);
        const maxLevel = parseNumber(tokens[4], 10);
        const diameter = parseNumber(tokens[5], 12);
        const volCurveName = tokens[7];
        if (volCurveName && volCurveName !== '*') {
          tankCurveNames.set(id, volCurveName);
        }
        tanks.push({
          id,
          type: 'tank',
          lat: DEFAULT_ORIGIN_LAT,
          lng: DEFAULT_ORIGIN_LNG,
          elevation,
          initialLevel,
          minLevel,
          maxLevel,
          diameter,
          geometryType: 'circular',
          tankShape: 'circular',
        });
        break;
      }

      case 'CURVES': {
        if (tokens.length < 3) break;
        const curveId = tokens[0];
        const xVal = parseNumber(tokens[1], -1);
        const yVal = parseNumber(tokens[2], -1);
        if (xVal >= 0 && yVal >= 0) {
          const pts = rawCurves.get(curveId) || [];
          pts.push({ level: xVal, volume: yVal });
          rawCurves.set(curveId, pts);
        }
        break;
      }

      case 'PIPES': {
        if (tokens.length < 6) break;
        const id = tokens[0];
        const startNode = tokens[1];
        const endNode = tokens[2];
        const length = Math.max(1, parseNumber(tokens[3], 100));
        const diameter = Math.max(10, parseNumber(tokens[4], 150));
        const roughness = Math.max(10, parseNumber(tokens[5], 120));
        const rawStatus = (tokens[7] || tokens[6] || 'OPEN').toUpperCase();
        const status = rawStatus === 'CLOSED' ? 'CLOSED' : 'OPEN';
        pipes.push({
          id,
          type: 'pipe',
          startNode,
          endNode,
          length,
          diameter,
          roughness,
          status,
        });
        break;
      }

      case 'PUMPS': {
        if (tokens.length < 3) break;
        const id = tokens[0];
        const startNode = tokens[1];
        const endNode = tokens[2];
        // Look for optional HEAD or POWER keywords
        let fixedHead = 30;
        for (let i = 3; i < tokens.length - 1; i++) {
          const key = tokens[i].toUpperCase();
          if (key === 'HEAD' || key === 'POWER') {
            const val = Number(tokens[i + 1]);
            if (Number.isFinite(val) && val > 0) fixedHead = val;
          }
        }
        pumps.push({
          id,
          type: 'pump',
          startNode,
          endNode,
          status: 'ON',
          pumpMode: 'fixed',
          fixedHead,
          designFlow: 50,
          designHead: fixedHead,
        });
        break;
      }

      case 'COORDINATES': {
        if (tokens.length < 3) break;
        const id = tokens[0];
        const x = parseNumber(tokens[1], 0);
        const y = parseNumber(tokens[2], 0);
        rawCoords.set(id, { x, y });
        break;
      }

      case 'VERTICES': {
        if (tokens.length < 3) break;
        const linkId = tokens[0];
        const x = parseNumber(tokens[1], 0);
        const y = parseNumber(tokens[2], 0);
        const existing = rawVertices.get(linkId) || [];
        existing.push({ x, y });
        rawVertices.set(linkId, existing);
        break;
      }

      case 'STATUS': {
        if (tokens.length < 2) break;
        statusOverrides.set(tokens[0], tokens[1].toUpperCase());
        break;
      }

      default:
        break;
    }
  }

  // Apply [STATUS] overrides
  for (const pipe of pipes) {
    const ov = statusOverrides.get(pipe.id);
    if (ov === 'CLOSED' || ov === 'OPEN') pipe.status = ov;
  }
  for (const pump of pumps) {
    const ov = statusOverrides.get(pump.id);
    if (ov === 'CLOSED' || ov === 'OFF') pump.status = 'OFF';
    else if (ov === 'OPEN' || ov === 'ON') pump.status = 'ON';
  }

  // Attach parsed EPANET [CURVES] volume curves to matching tanks
  for (const tank of tanks) {
    const curveName = tankCurveNames.get(tank.id);
    if (curveName && rawCurves.has(curveName)) {
      const sorted = sortVolumeCurve(rawCurves.get(curveName));
      if (sorted.length >= 2) {
        tank.volumeCurve = sorted;
      }
    }
  }

  const allNodes: HydraulicNode[] = [...reservoirs, ...tanks, ...junctions];

  // Determine whether coordinates are already geographic (WGS84) or local planar X/Y
  const coordValues = Array.from(rawCoords.values());
  let isGeographic = false;
  if (coordValues.length > 0) {
    isGeographic = coordValues.every(
      (c) => Math.abs(c.x) <= 180 && Math.abs(c.y) <= 90 && (Math.abs(c.x) > 1 || Math.abs(c.y) > 1)
    );
  }

  if (coordValues.length > 0) {
    if (isGeographic) {
      for (const node of allNodes) {
        const c = rawCoords.get(node.id);
        if (c) {
          node.lng = c.x;
          node.lat = c.y;
        }
      }
      for (const pipe of pipes) {
        const verts = rawVertices.get(pipe.id);
        if (verts && verts.length > 0) {
          pipe.vertices = verts.map((v) => [v.y, v.x]);
        }
      }
    } else {
      // Project planar EPANET X/Y coordinates smoothly into a ~2km geographic bounding box
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of coordValues) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }
      const spanX = Math.max(1, maxX - minX);
      const spanY = Math.max(1, maxY - minY);
      const maxSpan = Math.max(spanX, spanY);
      const targetDegSpan = 0.018; // ~2 km
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      for (const node of allNodes) {
        const c = rawCoords.get(node.id);
        if (c) {
          node.lng = DEFAULT_ORIGIN_LNG + ((c.x - cx) / maxSpan) * targetDegSpan;
          node.lat = DEFAULT_ORIGIN_LAT + ((c.y - cy) / maxSpan) * targetDegSpan;
        }
      }
      for (const pipe of pipes) {
        const verts = rawVertices.get(pipe.id);
        if (verts && verts.length > 0) {
          pipe.vertices = verts.map((v) => [
            DEFAULT_ORIGIN_LAT + ((v.y - cy) / maxSpan) * targetDegSpan,
            DEFAULT_ORIGIN_LNG + ((v.x - cx) / maxSpan) * targetDegSpan,
          ]);
        }
      }
    }
  } else {
    // Fallback circular auto-layout if [COORDINATES] section is absent
    allNodes.forEach((node, idx) => {
      const angle = (idx / Math.max(1, allNodes.length)) * Math.PI * 2;
      node.lat = DEFAULT_ORIGIN_LAT + Math.sin(angle) * 0.005;
      node.lng = DEFAULT_ORIGIN_LNG + Math.cos(angle) * 0.006;
    });
  }

  const links: HydraulicLink[] = [...pipes, ...pumps];
  if (allNodes.length === 0) {
    throw new Error('File .inp tidak mengandung data node ([JUNCTIONS], [RESERVOIRS], atau [TANKS]).');
  }

  return {
    name: titleLine || fallbackName,
    demandMultiplierGlobal: 1.0,
    nodes: allNodes,
    links,
  };
}

/**
 * Exports the current network to an EPANET-compatible .inp text string.
 */
export function exportEpanetInp(network: HydraulicNetwork): string {
  const lines: string[] = [];
  lines.push('[TITLE]');
  lines.push(network.name || 'HydroTwin Network');
  lines.push('');

  lines.push('[JUNCTIONS]');
  lines.push(';ID\tElev\tDemand\tPattern');
  for (const n of network.nodes) {
    if (n.type === 'junction') {
      lines.push(`${n.id}\t${n.elevation}\t${n.baseDemand}`);
    }
  }
  lines.push('');

  lines.push('[RESERVOIRS]');
  lines.push(';ID\tHead');
  for (const n of network.nodes) {
    if (n.type === 'reservoir') {
      lines.push(`${n.id}\t${n.head}`);
    }
  }
  lines.push('');

  const tankCurvesToExport: { id: string; points: TankVolumeCurvePoint[] }[] = [];
  lines.push('[TANKS]');
  lines.push(';ID\tElevation\tInitLevel\tMinLevel\tMaxLevel\tDiameter\tMinVol\tVolCurve');
  for (const n of network.nodes) {
    if (n.type === 'tank') {
      const eqDiam = getEquivalentDiameterM(n);
      const sortedCurve = sortVolumeCurve(n.volumeCurve);
      const curveId = sortedCurve.length >= 2 ? `VC_${n.id}` : '';
      if (curveId) {
        tankCurvesToExport.push({ id: curveId, points: sortedCurve });
      }
      const minVolExport =
        n.geometryType === 'volume' && Number.isFinite(Number(n.minVolume)) && Number(n.minVolume) >= 0
          ? Number(n.minVolume)
          : 0;
      lines.push(
        curveId
          ? `${n.id}\t${n.elevation}\t${n.initialLevel}\t${n.minLevel}\t${n.maxLevel}\t${eqDiam}\t${minVolExport}\t${curveId}`
          : `${n.id}\t${n.elevation}\t${n.initialLevel}\t${n.minLevel}\t${n.maxLevel}\t${eqDiam}\t${minVolExport}`
      );
    }
  }
  lines.push('');

  if (tankCurvesToExport.length > 0) {
    lines.push('[CURVES]');
    lines.push(';ID\tX-Value\tY-Value');
    for (const c of tankCurvesToExport) {
      lines.push(`;VOLUME: Tank volume curve ${c.id}`);
      for (const pt of c.points) {
        lines.push(`${c.id}\t${pt.level}\t${pt.volume}`);
      }
    }
    lines.push('');
  }

  lines.push('[PIPES]');
  lines.push(';ID\tNode1\tNode2\tLength\tDiameter\tRoughness\tMinorLoss\tStatus');
  for (const l of network.links) {
    if (l.type === 'pipe') {
      lines.push(
        `${l.id}\t${l.startNode}\t${l.endNode}\t${l.length}\t${l.diameter}\t${l.roughness}\t0\t${l.status}`
      );
    }
  }
  lines.push('');

  lines.push('[PUMPS]');
  lines.push(';ID\tNode1\tNode2\tParameters');
  for (const l of network.links) {
    if (l.type === 'pump') {
      const h = l.pumpMode === 'curve' ? l.designHead : l.fixedHead;
      lines.push(`${l.id}\t${l.startNode}\t${l.endNode}\tHEAD ${h}`);
    }
  }
  lines.push('');

  lines.push('[STATUS]');
  for (const l of network.links) {
    if (l.type === 'pump' && l.status === 'OFF') {
      lines.push(`${l.id}\tCLOSED`);
    }
  }
  lines.push('');

  lines.push('[COORDINATES]');
  lines.push(';Node\tX-Coord\tY-Coord');
  for (const n of network.nodes) {
    lines.push(`${n.id}\t${n.lng.toFixed(6)}\t${n.lat.toFixed(6)}`);
  }
  lines.push('');

  lines.push('[VERTICES]');
  lines.push(';Link\tX-Coord\tY-Coord');
  for (const l of network.links) {
    if (l.type === 'pipe' && l.vertices && l.vertices.length > 0) {
      for (const [lat, lng] of l.vertices) {
        lines.push(`${l.id}\t${lng.toFixed(6)}\t${lat.toFixed(6)}`);
      }
    }
  }
  lines.push('');
  lines.push('[END]');

  return lines.join('\n');
}

/**
 * Validates and parses a HydroTwin JSON network export.
 */
export function parseNetworkJson(jsonText: string): HydraulicNetwork {
  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.links)) {
    throw new Error('Format JSON tidak valid: properti "nodes" dan "links" wajib berupa array.');
  }

  const nodeMap = new Map<string, HydraulicNode>();
  const nodes: HydraulicNode[] = parsed.nodes.map((n: Record<string, unknown>, idx: number) => {
    const id = String(n.id || `N-${idx + 1}`);
    const lat = Number(n.lat ?? DEFAULT_ORIGIN_LAT);
    const lng = Number(n.lng ?? DEFAULT_ORIGIN_LNG);
    let normalized: HydraulicNode;
    if (n.type === 'reservoir') {
      normalized = {
        id,
        label: n.label ? String(n.label) : undefined,
        type: 'reservoir',
        lat,
        lng,
        head: Number(n.head ?? 80),
      };
    } else if (n.type === 'tank') {
      const rawShape = String(n.tankShape ?? 'circular');
      const tankShape: TankShape =
        rawShape === 'rectangular' || rawShape === 'uniform_area'
          ? rawShape
          : 'circular';
      const rawGeom = String(n.geometryType ?? '');
      const geometryType: TankGeometryType =
        rawGeom === 'circular' || rawGeom === 'uniform_area' || rawGeom === 'volume'
          ? rawGeom
          : tankShape === 'uniform_area'
            ? 'uniform_area'
            : 'circular';
      const sortedCurve = sortVolumeCurve(
        Array.isArray(n.volumeCurve)
          ? (n.volumeCurve as TankVolumeCurvePoint[])
          : undefined
      );
      const parsedWidth = Number(n.width);
      const parsedLength = Number(n.length);
      const parsedArea = Number(n.area);
      const parsedMinVol = Number(n.minVolume);
      const parsedMaxVol = Number(n.maxVolume);
      const parsedDiam = Number(n.diameter);
      const minLevel = Math.max(0, Number.isFinite(Number(n.minLevel)) ? Number(n.minLevel) : 1);
      const maxLevel = Math.max(
        minLevel + 0.01,
        Number.isFinite(Number(n.maxLevel)) ? Number(n.maxLevel) : 10
      );
      const initialLevel = Math.max(
        0,
        Number.isFinite(Number(n.initialLevel)) ? Number(n.initialLevel) : 5
      );
      normalized = {
        id,
        label: n.label ? String(n.label) : undefined,
        type: 'tank',
        lat,
        lng,
        elevation: Number.isFinite(Number(n.elevation)) ? Number(n.elevation) : 90,
        initialLevel,
        minLevel,
        maxLevel,
        diameter: Number.isFinite(parsedDiam) && parsedDiam > 0 ? parsedDiam : 12,
        geometryType,
        tankShape,
        ...(Number.isFinite(parsedWidth) && parsedWidth > 0 ? { width: parsedWidth } : {}),
        ...(Number.isFinite(parsedLength) && parsedLength > 0 ? { length: parsedLength } : {}),
        ...(Number.isFinite(parsedArea) && parsedArea > 0 ? { area: parsedArea } : {}),
        ...(Number.isFinite(parsedMinVol) && parsedMinVol >= 0 ? { minVolume: parsedMinVol } : {}),
        ...(Number.isFinite(parsedMaxVol) && parsedMaxVol > 0 ? { maxVolume: parsedMaxVol } : {}),
        ...(sortedCurve.length > 0 ? { volumeCurve: sortedCurve } : {}),
      };
    } else {
      const parsedMinP = Number(n.minPressureBar);
      normalized = {
        id,
        label: n.label ? String(n.label) : undefined,
        type: 'junction',
        lat,
        lng,
        elevation: Number(n.elevation ?? 70),
        baseDemand: Number(n.baseDemand ?? 5),
        demandMultiplier: Number(n.demandMultiplier ?? 1),
        minPressureBar:
          Number.isFinite(parsedMinP) && parsedMinP >= 0 ? parsedMinP : 0.2,
      };
    }
    nodeMap.set(id, normalized);
    return normalized;
  });

  const links: HydraulicLink[] = parsed.links
    .filter((l: Record<string, unknown>) => nodeMap.has(String(l.startNode)) && nodeMap.has(String(l.endNode)))
    .map((l: Record<string, unknown>, idx: number) => {
      const start = nodeMap.get(String(l.startNode))!;
      const end = nodeMap.get(String(l.endNode))!;
      if (l.type === 'pump') {
        return {
          id: String(l.id || `PMP-${idx + 1}`),
          type: 'pump',
          startNode: start.id,
          endNode: end.id,
          status: l.status === 'OFF' ? 'OFF' : 'ON',
          pumpMode: l.pumpMode === 'curve' ? 'curve' : 'fixed',
          fixedHead: Number(l.fixedHead ?? 30),
          designFlow: Number(l.designFlow ?? 60),
          designHead: Number(l.designHead ?? 30),
        };
      }
      const rawVerts = Array.isArray(l.vertices)
        ? l.vertices
            .filter(
              (pt: unknown): pt is [number, number] =>
                Array.isArray(pt) &&
                pt.length >= 2 &&
                Number.isFinite(Number(pt[0])) &&
                Number.isFinite(Number(pt[1]))
            )
            .map((pt: [number, number]): [number, number] => [Number(pt[0]), Number(pt[1])])
        : undefined;
      const computedLen = haversinePolylineLengthMeters([
        [start.lat, start.lng],
        ...(rawVerts ?? []),
        [end.lat, end.lng],
      ]);
      return {
        id: String(l.id || `P-${idx + 1}`),
        type: 'pipe',
        startNode: start.id,
        endNode: end.id,
        length: Number(l.length ?? computedLen),
        diameter: Number(l.diameter ?? 150),
        roughness: Number(l.roughness ?? 120),
        status: l.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
        ...(rawVerts && rawVerts.length > 0 ? { vertices: rawVerts } : {}),
      };
    });

  return {
    name: String(parsed.name || 'Imported JSON Network'),
    demandMultiplierGlobal: Number(parsed.demandMultiplierGlobal ?? 1.0),
    nodes,
    links,
  };
}
