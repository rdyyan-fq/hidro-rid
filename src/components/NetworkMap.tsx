import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type {
  AppMode,
  BasemapStyle,
  EditorTool,
  HydraulicLink,
  HydraulicNetwork,
  HydraulicNode,
  LinkSimulationResult,
  MqttTargetIndicator,
  NodeSimulationResult,
  SimulationResult,
} from '../types/network';
import {
  computeMidpoint,
  computePolylineMidpointAndAngle,
  haversinePolylineLengthMeters,
  isValidLatLng,
  sanitizeVertices,
} from '../utils/geo';
import {
  computeTankVolumeSummary,
  formatVolumeM3,
  getTankGeometryBadgeText,
} from '../utils/tank';
import LocationSearchControl, { type SearchLocationResult } from './LocationSearchControl';

export interface SelectionTarget {
  kind: 'node' | 'link';
  id: string;
}

interface NetworkMapProps {
  network: HydraulicNetwork;
  simulation: SimulationResult;
  appMode?: AppMode;
  hudTheme?: 'dark' | 'light';
  activeTool: EditorTool;
  basemap: BasemapStyle;
  selection: SelectionTarget | null;
  mqttStatusByTarget?: Record<string, MqttTargetIndicator>;
  focusRequest: { lat: number; lng: number; seq: number } | null;
  fitBoundsSeq: number;
  dashboardHeaderSlot?: React.ReactNode;
  onSelect: (target: SelectionTarget | null) => void;
  onChangeBasemap: (basemap: BasemapStyle) => void;
  onAddNode: (type: 'junction' | 'tank' | 'reservoir', lat: number, lng: number) => void;
  onAddLink: (
    type: 'pipe' | 'pump',
    startNodeId: string,
    endNodeId: string,
    vertices?: [number, number][]
  ) => void;
  onAddJunctionAndConnectPipe: (
    lat: number,
    lng: number,
    startNodeId: string | null,
    vertices?: [number, number][]
  ) => string | null;
  onUpdatePipeVertices: (pipeId: string, vertices: [number, number][]) => void;
  onMoveNode: (nodeId: string, lat: number, lng: number) => void;
  onCancelTool: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error') => void;
}

const BASEMAP_CONFIG: Record<
  BasemapStyle,
  { url: string; subdomains?: string; attribution: string; maxZoom: number }
> = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; World Imagery',
    maxZoom: 19,
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 19,
  },
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '&copy; OpenStreetMap &copy; OpenTopoMap',
    maxZoom: 17,
  },
};

const OSM_FALLBACK: {
  url: string;
  subdomains?: string;
  attribution: string;
  maxZoom: number;
} = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; OpenStreetMap contributors',
  maxZoom: 19,
};

function getPipeColor(res: LinkSimulationResult | undefined, isSelected: boolean): string {
  if (isSelected) return '#38BDF8';
  if (!res || res.velocityZone === 'closed') return '#64748B';
  if (res.velocityZone === 'normal') return '#22D3EE';
  if (res.velocityZone === 'high') return '#F59E0B';
  return '#EF4444';
}

function getJunctionColor(res: NodeSimulationResult | undefined): string {
  if (!res || !res.connected) return '#64748B';
  if (res.pressureBar < 1.0) return '#EF4444';
  if (res.pressureBar <= 4.0) return '#10B981';
  return '#818CF8';
}

function getNodeElevationValue(node: HydraulicNode): number {
  return node.type === 'reservoir' ? node.head : node.elevation;
}

function formatElev(m: number): string {
  return Number.isInteger(m) ? `${m}` : m.toFixed(1);
}

function buildNodeTooltipHtml(
  node: HydraulicNode,
  res?: NodeSimulationResult,
  mqttStatus?: MqttTargetIndicator
): string {
  const typeLabel =
    node.type === 'reservoir'
      ? 'Reservoir'
      : node.type === 'tank'
        ? 'Tank'
        : 'Junction';

  const lbl = 'color:#cbd5e1;font-weight:400;';
  const valBase = 'font-family:var(--font-mono);font-weight:600;';

  let rows = '';
  if (node.type === 'reservoir') {
    rows = `
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Elevasi Muka Air</span>
        <span style="${valBase}color:#7dd3fc;">${node.head.toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Total Head</span>
        <span style="${valBase}color:#ffffff;">${node.head.toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Suplai</span>
        <span style="${valBase}color:#6ee7b7;">${Math.abs(res?.actualDemandLps ?? 0).toFixed(2)} L/s</span>
      </div>`;
  } else if (node.type === 'tank') {
    const vol = computeTankVolumeSummary(node);
    const netLps = res?.actualDemandLps ?? 0;
    const flowMode = netLps < -0.01 ? 'Suplai keluar' : netLps > 0.01 ? 'Pengisian' : 'Seimbang';
    rows = `
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Geometri</span>
        <span style="color:#f8fafc;font-weight:600;">${getTankGeometryBadgeText(node)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Elevasi Dasar</span>
        <span style="${valBase}color:#ffffff;">${node.elevation.toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Level Air</span>
        <span style="${valBase}color:#7dd3fc;">${node.initialLevel.toFixed(2)} m (${vol.fillPercent.toFixed(0)}%)</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Volume</span>
        <span style="${valBase}color:#6ee7b7;">${formatVolumeM3(vol.currentVolumeM3)} / ${formatVolumeM3(vol.totalVolumeM3)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Total Head</span>
        <span style="${valBase}color:#ffffff;">${(res?.head ?? node.elevation + node.initialLevel).toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">${flowMode}</span>
        <span style="${valBase}color:#ffffff;">${Math.abs(netLps).toFixed(2)} L/s</span>
      </div>`;
  } else {
    const pBar = res?.pressureBar ?? 0;
    const minBar = res?.minPressureBar ?? node.minPressureBar ?? 0.2;
    const pColor = pBar < minBar ? '#fca5a5' : pBar <= 4 ? '#6ee7b7' : '#c7d2fe';
    rows = `
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Tekanan</span>
        <span style="${valBase}color:${pColor};">${pBar.toFixed(2)} bar (${(res?.pressureM ?? 0).toFixed(1)} m)</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Elevasi Tanah</span>
        <span style="${valBase}color:#ffffff;">${node.elevation.toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Total Head</span>
        <span style="${valBase}color:#ffffff;">${(res?.head ?? node.elevation).toFixed(2)} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:14px;">
        <span style="${lbl}">Demand</span>
        <span style="${valBase}color:#7dd3fc;">${(res?.actualDemandLps ?? node.baseDemand).toFixed(2)} L/s</span>
      </div>`;

    if (res?.sensorPressureBar !== undefined) {
      const delta = res.pressureDeltaBar ?? 0;
      const isAlert = res.anomalyKind === 'sensor_mismatch';
      rows += `
        <div style="margin-top:5px;padding-top:5px;border-top:1px solid #334155;display:flex;justify-content:space-between;gap:14px;">
          <span style="color:${isAlert ? '#fca5a5' : '#cbd5e1'};font-weight:500;">Sensor Aktual</span>
          <span style="${valBase}color:${isAlert ? '#fca5a5' : '#67e8f9'};">${res.sensorPressureBar.toFixed(2)} bar (Δ ${delta.toFixed(2)})</span>
        </div>`;
    }
  }

  const mqttRow = mqttStatus?.bound
    ? `<div style="margin-top:5px;padding-top:5px;border-top:1px solid #334155;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="${lbl}">MQTT</span>
        <span style="font-size:11px;font-weight:600;color:${mqttStatus.active ? '#6ee7b7' : '#cbd5e1'};">${mqttStatus.active ? '● Aktif menerima data' : '○ Terpasang (menunggu)'}</span>
      </div>`
    : '';

  return `
    <div style="min-width:190px;opacity:1;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;gap:12px;">
        <span style="font-weight:700;color:#ffffff;font-size:13px;">${node.id}</span>
        <span style="font-size:11px;font-weight:500;color:#cbd5e1;">${typeLabel}</span>
      </div>
      ${node.label ? `<div style="font-size:11px;color:#cbd5e1;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid #334155;">${node.label}</div>` : ''}
      ${rows}
      ${mqttRow}
    </div>
  `;
}

function buildLinkTooltipHtml(
  link: HydraulicLink,
  res?: LinkSimulationResult,
  mqttStatus?: MqttTargetIndicator,
  startNode?: HydraulicNode,
  endNode?: HydraulicNode
): string {
  const lbl = 'color:#cbd5e1;font-weight:400;';
  const valBase = 'font-family:var(--font-mono);font-weight:600;';

  const dirText =
    res && res.direction !== 0
      ? res.direction > 0
        ? `${link.startNode} → ${link.endNode}`
        : `${link.endNode} → ${link.startNode}`
      : 'Tidak ada aliran';

  const mqttRow = mqttStatus?.bound
    ? `<div style="margin-top:5px;padding-top:5px;border-top:1px solid #334155;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="${lbl}">MQTT</span>
        <span style="font-size:11px;font-weight:600;color:${mqttStatus.active ? '#6ee7b7' : '#cbd5e1'};">${mqttStatus.active ? '● Aktif menerima data' : '○ Terpasang (menunggu)'}</span>
      </div>`
    : '';

  if (link.type === 'pump') {
    const headGain = res ? Math.abs(res.headloss) : 0;
    const z1 = startNode ? getNodeElevationValue(startNode) : null;
    const z2 = endNode ? getNodeElevationValue(endNode) : null;
    const deltaZ = z1 !== null && z2 !== null ? z2 - z1 : null;
    const elevRows =
      z1 !== null && z2 !== null && deltaZ !== null
        ? `<div style="display:flex;justify-content:space-between;gap:12px;">
            <span style="${lbl}">Elevasi Hisap → Tekan</span>
            <span style="${valBase}color:#ffffff;">${formatElev(z1)} → ${formatElev(z2)} m</span>
          </div>
          <div style="display:flex;justify-content:space-between;gap:12px;">
            <span style="${lbl}">Beda Elevasi (ΔZ)</span>
            <span style="${valBase}color:#7dd3fc;">${deltaZ >= 0 ? '+' : ''}${deltaZ.toFixed(1)} m</span>
          </div>`
        : '';
    return `
      <div style="min-width:205px;opacity:1;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid #334155;">
          <span style="font-weight:700;color:#ffffff;font-size:13px;">${link.id}</span>
          <span style="font-size:11px;font-weight:600;color:${link.status === 'ON' ? '#6ee7b7' : '#cbd5e1'};">Pompa · ${link.status}</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:12px;">
          <span style="${lbl}">Debit (Q)</span>
          <span style="${valBase}color:#7dd3fc;">${(res?.absFlowLps ?? 0).toFixed(2)} L/s</span>
        </div>
        <div style="display:flex;justify-content:space-between;gap:12px;">
          <span style="${lbl}">Head Tambahan</span>
          <span style="${valBase}color:#ffffff;">+${headGain.toFixed(2)} m</span>
        </div>
        ${elevRows}
        <div style="display:flex;justify-content:space-between;gap:12px;">
          <span style="${lbl}">Arah</span>
          <span style="${valBase}color:#f1f5f9;">${dirText}</span>
        </div>
        ${mqttRow}
      </div>
    `;
  }

  const velColor =
    !res || res.velocityZone === 'closed'
      ? '#cbd5e1'
      : res.velocityZone === 'normal'
        ? '#67e8f9'
        : res.velocityZone === 'high'
          ? '#fcd34d'
          : '#fca5a5';

  return `
    <div style="min-width:195px;opacity:1;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid #334155;">
        <span style="font-weight:700;color:#ffffff;font-size:13px;">${link.id}</span>
        <span style="font-size:11px;font-weight:500;color:#cbd5e1;">Ø${link.diameter} mm · ${link.length} m</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <span style="${lbl}">Debit (Q)</span>
        <span style="${valBase}color:#ffffff;">${(res?.absFlowLps ?? 0).toFixed(2)} L/s</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <span style="${lbl}">Kecepatan (v)</span>
        <span style="${valBase}color:${velColor};">${(res?.velocity ?? 0).toFixed(2)} m/s</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <span style="${lbl}">Headloss</span>
        <span style="${valBase}color:#ffffff;">${(res?.unitHeadloss ?? 0).toFixed(2)} m/km</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <span style="${lbl}">Arah</span>
        <span style="${valBase}color:#f1f5f9;">${dirText}</span>
      </div>
      ${mqttRow}
    </div>
  `;
}

function createNodeIcon(
  node: HydraulicNode,
  res: NodeSimulationResult | undefined,
  isSelected: boolean,
  isPendingStart: boolean,
  basemap: BasemapStyle,
  mqttStatus?: MqttTargetIndicator,
  appMode: AppMode = 'dashboard'
): L.DivIcon {
  const isDarkLabel = basemap === 'dark' || basemap === 'satellite';
  const labelColor = isDarkLabel ? '#f1f5f9' : '#0f172a';
  const labelBg = isDarkLabel ? 'rgba(7,11,18,0.86)' : 'rgba(255,255,255,0.92)';
  const ringBorder = isPendingStart
    ? '0 0 0 3px #f59e0b'
    : isSelected
      ? '0 0 0 3px #38bdf8'
      : 'none';

  const hasCriticalAlarm =
    res?.anomalyKind === 'negative_pressure' ||
    res?.anomalyKind === 'low_pressure' ||
    res?.anomalyKind === 'sensor_mismatch' ||
    res?.anomalyKind === 'disconnected';

  const hasAnyAnomaly = Boolean(res?.anomalyKind);

  const alarmRingHtml = hasCriticalAlarm
    ? `<span class="hydro-alarm-pulse" style="position:absolute;inset:-5px;border-radius:9999px;border:2px solid #ef4444;pointer-events:none;"></span>`
    : '';

  const mqttDotHtml = mqttStatus?.bound
    ? `<span class="${
        mqttStatus.active ? 'hydro-mqtt-live-dot' : 'hydro-mqtt-idle-dot'
      }" style="position:absolute;top:-4px;right:-4px;width:9px;height:9px;border-radius:9999px;border:1.5px solid #070b12;z-index:5;"></span>`
    : '';

  if (node.type === 'reservoir') {
    const html = `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
        <div style="position:relative;width:28px;height:28px;border-radius:6px;background:#0284c7;border:2px solid #e0f2fe;display:flex;align-items:center;justify-content:center;box-shadow:${ringBorder !== 'none' ? ringBorder : '0 2px 8px rgba(0,0,0,0.45)'};">
          ${alarmRingHtml}
          ${mqttDotHtml}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>
            <path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>
            <path d="M2 7h20"/>
          </svg>
        </div>
        <span style="margin-top:3px;padding:1px 5px;border-radius:4px;background:${labelBg};color:${labelColor};font-family:var(--font-mono);font-size:10px;font-weight:600;white-space:nowrap;border:1px solid rgba(148,163,184,0.22);">${node.id} <span style="opacity:0.75;font-weight:500;">${formatElev(node.head)}m</span></span>
      </div>`;
    return L.divIcon({
      className: 'hydro-node-icon',
      html,
      iconSize: [28, 44],
      iconAnchor: [14, 14],
    });
  }

  if (node.type === 'tank') {
    const volSummary = computeTankVolumeSummary(node);
    const fillPct = volSummary.fillPercent;
    const html = `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
        <div style="position:relative;">
          ${mqttDotHtml}
          <div style="position:relative;width:28px;height:28px;border-radius:6px;background:#0f172a;border:2px solid #38bdf8;overflow:hidden;box-shadow:${ringBorder !== 'none' ? ringBorder : '0 2px 8px rgba(0,0,0,0.45)'};">
            ${alarmRingHtml}
            <div style="position:absolute;bottom:0;left:0;right:0;height:${fillPct.toFixed(0)}%;background:linear-gradient(180deg,#38bdf8,#0284c7);transition:height 250ms ease;"></div>
            <div style="position:relative;z-index:1;width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-family:var(--font-mono);font-size:9px;font-weight:700;color:#ffffff;text-shadow:0 1px 2px rgba(0,0,0,0.85);">${Math.round(fillPct)}%</div>
          </div>
        </div>
        <span style="margin-top:3px;padding:1px 5px;border-radius:4px;background:${labelBg};color:${labelColor};font-family:var(--font-mono);font-size:10px;font-weight:600;white-space:nowrap;border:1px solid rgba(148,163,184,0.22);">${node.id} <span style="opacity:0.75;font-weight:500;">${formatElev(node.elevation)}m</span></span>
      </div>`;
    return L.divIcon({
      className: 'hydro-node-icon',
      html,
      iconSize: [28, 44],
      iconAnchor: [14, 14],
    });
  }

  // Junction node
  const fillColor = getJunctionColor(res);
  const pText = res && res.connected ? `${res.pressureBar.toFixed(1)}b` : '—';
  const badgeDot = mqttStatus?.bound
    ? mqttDotHtml
    : res?.sensorPressureBar !== undefined
      ? `<span style="position:absolute;top:-3px;right:-3px;width:7px;height:7px;border-radius:9999px;background:${res.anomalyKind === 'sensor_mismatch' ? '#ef4444' : '#38bdf8'};border:1.5px solid #070b12;"></span>`
      : '';

  // In Mode Dashboard, only display label badges on important junctions (MQTT, sensor, anomaly, or selected)
  const showJunctionLabel =
    appMode === 'edit' ||
    isSelected ||
    isPendingStart ||
    Boolean(mqttStatus?.active) ||
    Boolean(mqttStatus?.bound) ||
    res?.sensorPressureBar !== undefined ||
    hasAnyAnomaly;

  const labelHtml = showJunctionLabel
    ? `<span style="margin-top:3px;padding:1px 4px;border-radius:4px;background:${labelBg};color:${labelColor};font-family:var(--font-mono);font-size:10px;font-weight:500;white-space:nowrap;border:1px solid rgba(148,163,184,0.2);">${node.id} <span style="opacity:0.85;">${pText}</span>${appMode === 'edit' ? ` <span style="opacity:0.62;">· ${formatElev(node.elevation)}m</span>` : ''}</span>`
    : '';

  const html = `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
      <div style="position:relative;width:${showJunctionLabel ? 18 : 14}px;height:${showJunctionLabel ? 18 : 14}px;border-radius:9999px;background:${fillColor};border:2px solid #070b12;box-shadow:${ringBorder !== 'none' ? ringBorder : '0 0 0 1.5px rgba(255,255,255,0.45)'};">
        ${alarmRingHtml}
        ${badgeDot}
      </div>
      ${labelHtml}
    </div>`;

  return L.divIcon({
    className: 'hydro-node-icon',
    html,
    iconSize: showJunctionLabel ? [18, 36] : [14, 14],
    iconAnchor: showJunctionLabel ? [9, 9] : [7, 7],
  });
}

function createArrowIcon(
  angleDeg: number,
  color: string,
  isPump: boolean,
  pumpStatus?: 'ON' | 'OFF',
  pumpLabel?: string,
  basemap?: BasemapStyle
): L.DivIcon {
  if (isPump) {
    const bg = pumpStatus === 'ON' ? '#0e7490' : '#334155';
    const stroke = pumpStatus === 'ON' ? '#67e8f9' : '#94a3b8';
    const isDarkLabel = basemap === 'dark' || basemap === 'satellite';
    const labelColor = isDarkLabel ? '#f1f5f9' : '#0f172a';
    const labelBg = isDarkLabel ? 'rgba(7,11,18,0.86)' : 'rgba(255,255,255,0.92)';
    const labelHtml = pumpLabel
      ? `<span style="margin-top:2px;padding:1px 4px;border-radius:3px;background:${labelBg};color:${labelColor};font-family:var(--font-mono);font-size:9px;font-weight:600;white-space:nowrap;border:1px solid rgba(148,163,184,0.22);">${pumpLabel}</span>`
      : '';
    return L.divIcon({
      className: 'hydro-arrow-icon',
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;">
          <div style="width:24px;height:24px;border-radius:9999px;background:${bg};border:2px solid ${stroke};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.5);">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="${stroke}" style="transform:rotate(${angleDeg}deg);">
              <polygon points="6,4 20,12 6,20" />
            </svg>
          </div>
          ${labelHtml}
        </div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }

  return L.divIcon({
    className: 'hydro-arrow-icon',
    html: `
      <div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
        <svg width="14" height="14" viewBox="0 0 16 16" style="transform:rotate(${angleDeg}deg);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));">
          <path d="M3 2.5 L13.5 8 L3 13.5 L6 8 Z" fill="${color}" stroke="#070b12" stroke-width="1" />
        </svg>
      </div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

export default function NetworkMap({
  network,
  simulation,
  appMode = 'dashboard',
  hudTheme = 'dark',
  activeTool,
  basemap,
  selection,
  mqttStatusByTarget,
  focusRequest,
  fitBoundsSeq,
  dashboardHeaderSlot,
  onSelect,
  onChangeBasemap,
  onAddNode,
  onAddLink,
  onAddJunctionAndConnectPipe,
  onUpdatePipeVertices,
  onMoveNode,
  onCancelTool,
  onNotify,
}: NetworkMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const linkLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const vertexLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const draftLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const nodeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const searchLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const gpsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const rubberBandLayerRef = useRef<L.Polyline | null>(null);
  const rubberBandTooltipRef = useRef<L.Tooltip | null>(null);
  const pendingClickTimerRef = useRef<number | null>(null);

  // Track live dragged positions so connected pipes smoothly follow the cursor before React state commits
  const livePolylinesRef = useRef<
    Map<
      string,
      {
        startNode: string;
        endNode: string;
        vertices: [number, number][];
        casingLine: L.Polyline | null;
        baseLine: L.Polyline;
        animLine: L.Polyline | null;
        arrowMarker: L.Marker | null;
        mqttDotMarker: L.Marker | null;
        direction: 1 | -1 | 0;
        isPump: boolean;
      }
    >
  >(new Map());

  const [pendingStartNodeId, setPendingStartNodeId] = useState<string | null>(null);
  const [pendingVertices, setPendingVertices] = useState<[number, number][]>([]);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [cartoFallbackActive, setCartoFallbackActive] = useState(false);
  const [searchPin, setSearchPin] = useState<SearchLocationResult | null>(null);
  const [gpsLocation, setGpsLocation] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  const didInitialFitRef = useRef(false);
  const tileLoadedRef = useRef(false);
  const tileErrorCountRef = useRef(0);

  // Refs for latest callbacks and state inside Leaflet listeners
  const appModeRef = useRef<AppMode>(appMode);
  appModeRef.current = appMode;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const pendingStartRef = useRef(pendingStartNodeId);
  pendingStartRef.current = pendingStartNodeId;
  const pendingVerticesRef = useRef(pendingVertices);
  pendingVerticesRef.current = pendingVertices;
  const networkRef = useRef(network);
  networkRef.current = network;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onAddNodeRef = useRef(onAddNode);
  onAddNodeRef.current = onAddNode;
  const onAddLinkRef = useRef(onAddLink);
  onAddLinkRef.current = onAddLink;
  const onAddJunctionAndConnectPipeRef = useRef(onAddJunctionAndConnectPipe);
  onAddJunctionAndConnectPipeRef.current = onAddJunctionAndConnectPipe;
  const onUpdatePipeVerticesRef = useRef(onUpdatePipeVertices);
  onUpdatePipeVerticesRef.current = onUpdatePipeVertices;
  const onMoveNodeRef = useRef(onMoveNode);
  onMoveNodeRef.current = onMoveNode;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const clearPendingClickTimer = useCallback(() => {
    if (pendingClickTimerRef.current !== null) {
      window.clearTimeout(pendingClickTimerRef.current);
      pendingClickTimerRef.current = null;
    }
  }, []);

  // Clear pending state and toggle doubleClickZoom strictly while drawing pipes
  useEffect(() => {
    clearPendingClickTimer();
    setPendingStartNodeId(null);
    setPendingVertices([]);
    if (rubberBandLayerRef.current) {
      rubberBandLayerRef.current.remove();
      rubberBandLayerRef.current = null;
    }
    if (rubberBandTooltipRef.current) {
      rubberBandTooltipRef.current.remove();
      rubberBandTooltipRef.current = null;
    }
    if (mapRef.current) {
      if (activeTool === 'add-pipe') {
        mapRef.current.doubleClickZoom.disable();
      } else {
        mapRef.current.doubleClickZoom.enable();
      }
    }
  }, [activeTool, clearPendingClickTimer]);

  // Keyboard helpers for pipe drawing: Escape cancels, Backspace removes last bend vertex
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        clearPendingClickTimer();
        setPendingStartNodeId(null);
        setPendingVertices([]);
        if (activeToolRef.current !== 'select') {
          onCancelTool();
        }
      } else if (
        e.key === 'Backspace' &&
        activeToolRef.current === 'add-pipe' &&
        pendingStartRef.current
      ) {
        if (pendingVerticesRef.current.length > 0) {
          e.preventDefault();
          clearPendingClickTimer();
          setPendingVertices((prev) => prev.slice(0, -1));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancelTool]);

  // Initialize Leaflet Map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [-6.9115, 107.6082],
      zoom: 15,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const linkGroup = L.layerGroup().addTo(map);
    const draftGroup = L.layerGroup().addTo(map);
    const nodeGroup = L.layerGroup().addTo(map);
    const vertexGroup = L.layerGroup().addTo(map);
    const searchGroup = L.layerGroup().addTo(map);
    const gpsGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    linkLayerGroupRef.current = linkGroup;
    draftLayerGroupRef.current = draftGroup;
    nodeLayerGroupRef.current = nodeGroup;
    vertexLayerGroupRef.current = vertexGroup;
    searchLayerGroupRef.current = searchGroup;
    gpsLayerGroupRef.current = gpsGroup;

    const fitInitialNetwork = () => {
      if (!mapRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      mapRef.current.invalidateSize({ animate: false });
      if (!didInitialFitRef.current && networkRef.current.nodes.length > 0) {
        const validCoords = networkRef.current.nodes
          .filter((n) => isValidLatLng(n.lat, n.lng))
          .map((n) => [n.lat, n.lng] as [number, number]);
        if (validCoords.length > 0) {
          didInitialFitRef.current = true;
          const bounds = L.latLngBounds(validCoords);
          mapRef.current.fitBounds(bounds.pad(0.22), { animate: false, maxZoom: 16 });
        }
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      fitInitialNetwork();
    });
    resizeObserver.observe(container);

    const rafId = window.requestAnimationFrame(fitInitialNetwork);
    const timerId = window.setTimeout(fitInitialNetwork, 200);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!e.latlng || !isValidLatLng(e.latlng.lat, e.latlng.lng)) return;
      if (appModeRef.current !== 'edit') {
        onSelectRef.current(null);
        return;
      }
      const tool = activeToolRef.current;
      if (tool === 'add-junction') {
        onAddNodeRef.current('junction', e.latlng.lat, e.latlng.lng);
      } else if (tool === 'add-tank') {
        onAddNodeRef.current('tank', e.latlng.lat, e.latlng.lng);
      } else if (tool === 'add-reservoir') {
        onAddNodeRef.current('reservoir', e.latlng.lat, e.latlng.lng);
      } else if (tool === 'add-pipe') {
        // Debounce single-click (~220ms) so double-click never drops an extra vertex underneath the new Junction
        if (pendingClickTimerRef.current !== null) {
          window.clearTimeout(pendingClickTimerRef.current);
          pendingClickTimerRef.current = null;
        }
        if (((e.originalEvent as MouseEvent | undefined)?.detail ?? 0) >= 2) {
          return;
        }
        if (pendingStartRef.current) {
          const lat = Number(e.latlng.lat.toFixed(6));
          const lng = Number(e.latlng.lng.toFixed(6));
          if (isValidLatLng(lat, lng)) {
            pendingClickTimerRef.current = window.setTimeout(() => {
              pendingClickTimerRef.current = null;
              if (activeToolRef.current !== 'add-pipe' || !pendingStartRef.current) return;
              setPendingVertices((prev) => {
                const last = prev[prev.length - 1];
                if (last && last[0] === lat && last[1] === lng) return prev;
                return [...prev, [lat, lng]];
              });
            }, 220);
          }
        }
      } else if (tool === 'add-pump') {
        setPendingStartNodeId(null);
      } else {
        onSelectRef.current(null);
      }
    });

    // Double-click on empty map in Add Pipe mode creates a new Junction and connects the pipe with all recorded vertices
    map.on('dblclick', (e: L.LeafletMouseEvent) => {
      if (appModeRef.current !== 'edit' || activeToolRef.current !== 'add-pipe') return;
      L.DomEvent.stopPropagation(e);
      if (e.originalEvent) {
        L.DomEvent.preventDefault(e.originalEvent);
      }
      if (pendingClickTimerRef.current !== null) {
        window.clearTimeout(pendingClickTimerRef.current);
        pendingClickTimerRef.current = null;
      }
      if (!e.latlng || !isValidLatLng(e.latlng.lat, e.latlng.lng)) return;

      const currentStart = pendingStartRef.current;
      const verts =
        currentStart && pendingVerticesRef.current.length > 0
          ? sanitizeVertices(pendingVerticesRef.current)
          : undefined;

      const createdId = onAddJunctionAndConnectPipeRef.current(
        e.latlng.lat,
        e.latlng.lng,
        currentStart,
        verts
      );

      if (currentStart) {
        setPendingStartNodeId(null);
        setPendingVertices([]);
      } else if (createdId) {
        setPendingStartNodeId(createdId);
        setPendingVertices([]);
      }
    });

    // Right-click while drawing a pipe pops the last road bend vertex (or cancels if none)
    map.on('contextmenu', (e: L.LeafletMouseEvent) => {
      if (activeToolRef.current === 'add-pipe' && pendingStartRef.current) {
        L.DomEvent.preventDefault(e.originalEvent);
        if (pendingClickTimerRef.current !== null) {
          window.clearTimeout(pendingClickTimerRef.current);
          pendingClickTimerRef.current = null;
        }
        if (pendingVerticesRef.current.length > 0) {
          setPendingVertices((prev) => prev.slice(0, -1));
        } else {
          setPendingStartNodeId(null);
        }
      }
    });

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      if (!e.latlng || !isValidLatLng(e.latlng.lat, e.latlng.lng)) return;
      setCursorCoords({ lat: e.latlng.lat, lng: e.latlng.lng });

      const startId = pendingStartRef.current;
      const tool = activeToolRef.current;
      if (!startId || (tool !== 'add-pipe' && tool !== 'add-pump')) {
        if (rubberBandLayerRef.current) {
          rubberBandLayerRef.current.remove();
          rubberBandLayerRef.current = null;
        }
        if (rubberBandTooltipRef.current) {
          rubberBandTooltipRef.current.remove();
          rubberBandTooltipRef.current = null;
        }
        return;
      }

      const startNode = networkRef.current.nodes.find((n) => n.id === startId);
      if (!startNode || !isValidLatLng(startNode.lat, startNode.lng)) return;

      const verts =
        tool === 'add-pipe' ? sanitizeVertices(pendingVerticesRef.current) : [];
      const lastPoint: [number, number] =
        verts.length > 0 ? verts[verts.length - 1] : [startNode.lat, startNode.lng];

      const rubberLatLngs: [number, number][] = [
        lastPoint,
        [e.latlng.lat, e.latlng.lng],
      ];

      if (!rubberBandLayerRef.current) {
        rubberBandLayerRef.current = L.polyline(rubberLatLngs, {
          color: tool === 'add-pump' ? '#c084fc' : '#38bdf8',
          weight: 3,
          dashArray: '8 6',
          opacity: 0.92,
          interactive: false,
        }).addTo(map);
      } else {
        rubberBandLayerRef.current.setLatLngs(rubberLatLngs);
      }

      const totalDistM = haversinePolylineLengthMeters([
        [startNode.lat, startNode.lng],
        ...verts,
        [e.latlng.lat, e.latlng.lng],
      ]);

      const vertexNote = verts.length > 0 ? ` · ${verts.length} belokan` : '';
      const tipHtml = `<span style="font-family:var(--font-mono);font-size:11px;">${startNode.id} → ? · <strong>${totalDistM} m</strong>${vertexNote}</span>`;

      if (!rubberBandTooltipRef.current) {
        rubberBandTooltipRef.current = L.tooltip({
          permanent: true,
          direction: 'top',
          offset: [0, -10],
          className: 'hydro-tooltip',
        })
          .setLatLng(e.latlng)
          .setContent(tipHtml)
          .addTo(map);
      } else {
        rubberBandTooltipRef.current.setLatLng(e.latlng).setContent(tipHtml);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      if (pendingClickTimerRef.current !== null) {
        window.clearTimeout(pendingClickTimerRef.current);
        pendingClickTimerRef.current = null;
      }
      resizeObserver.disconnect();
      rubberBandLayerRef.current = null;
      rubberBandTooltipRef.current = null;
      tileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
      didInitialFitRef.current = false;
    };
  }, []);

  // Render committed road-contour draft polyline and vertex dots while drawing a pipe
  useEffect(() => {
    const draftGroup = draftLayerGroupRef.current;
    if (!draftGroup) return;
    draftGroup.clearLayers();

    if (!pendingStartNodeId || activeTool !== 'add-pipe') {
      if (!pendingStartNodeId) {
        if (rubberBandLayerRef.current) {
          rubberBandLayerRef.current.remove();
          rubberBandLayerRef.current = null;
        }
        if (rubberBandTooltipRef.current) {
          rubberBandTooltipRef.current.remove();
          rubberBandTooltipRef.current = null;
        }
      }
      return;
    }

    const startNode = network.nodes.find((n) => n.id === pendingStartNodeId);
    if (!startNode || !isValidLatLng(startNode.lat, startNode.lng)) return;

    const validPendingVertices = sanitizeVertices(pendingVertices);

    // Immediately snap the dashed rubber-band segment's origin to the newest last vertex
    if (rubberBandLayerRef.current) {
      const rawPts = rubberBandLayerRef.current.getLatLngs();
      const currentPts = (Array.isArray(rawPts) ? rawPts : []) as L.LatLng[];
      const lastPt = currentPts[currentPts.length - 1];
      if (
        currentPts.length >= 2 &&
        lastPt instanceof L.LatLng &&
        isValidLatLng(lastPt.lat, lastPt.lng)
      ) {
        const lastAnchor: [number, number] =
          validPendingVertices.length > 0
            ? validPendingVertices[validPendingVertices.length - 1]
            : [startNode.lat, startNode.lng];
        rubberBandLayerRef.current.setLatLngs([lastAnchor, lastPt]);
      }
    }

    if (validPendingVertices.length === 0) return;

    const draftPath: [number, number][] = [
      [startNode.lat, startNode.lng],
      ...validPendingVertices,
    ];

    L.polyline(draftPath, {
      color: '#070b12',
      weight: 6.5,
      opacity: 0.65,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(draftGroup);

    L.polyline(draftPath, {
      color: '#38bdf8',
      weight: 3.5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(draftGroup);

    for (const [vLat, vLng] of validPendingVertices) {
      L.circleMarker([vLat, vLng], {
        radius: 4,
        color: 'rgba(56, 189, 248, 0.95)',
        weight: 1.5,
        fillColor: '#f8fafc',
        fillOpacity: 0.72,
        interactive: false,
      }).addTo(draftGroup);
    }
  }, [pendingStartNodeId, pendingVertices, activeTool, network.nodes]);

  // Switch basemap tiles cleanly (OSM / Satellite / Dark / Topo + Carto->OSM fallback)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const useFallbackOsm = basemap === 'dark' && cartoFallbackActive;
    const cfg = useFallbackOsm ? OSM_FALLBACK : BASEMAP_CONFIG[basemap];

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }

    tileLoadedRef.current = false;
    tileErrorCountRef.current = 0;

    const nextTile = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    }).addTo(map);

    nextTile.on('tileload', () => {
      tileLoadedRef.current = true;
    });

    if (basemap === 'dark' && !useFallbackOsm) {
      nextTile.on('tileerror', () => {
        tileErrorCountRef.current += 1;
        if (!tileLoadedRef.current && tileErrorCountRef.current >= 3) {
          setCartoFallbackActive(true);
        }
      });
    }

    tileLayerRef.current = nextTile;

    const container = map.getContainer();
    container.classList.remove(
      'hydro-basemap-light',
      'hydro-tiles-carto-dark',
      'hydro-tiles-osm-dark'
    );
    if (basemap === 'osm' || basemap === 'topo') {
      container.classList.add('hydro-basemap-light');
    } else if (useFallbackOsm) {
      container.classList.add('hydro-tiles-osm-dark');
    } else if (basemap === 'dark') {
      container.classList.add('hydro-tiles-carto-dark');
    }
  }, [basemap, cartoFallbackActive]);

  // Render searched location pin marker
  useEffect(() => {
    const searchGroup = searchLayerGroupRef.current;
    if (!searchGroup) return;
    searchGroup.clearLayers();
    if (!searchPin) return;

    const pinIcon = L.divIcon({
      className: 'hydro-search-pin',
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
          <div style="width:26px;height:26px;border-radius:9999px 9999px 9999px 0;background:#06b6d4;border:2px solid #070b12;transform:rotate(-45deg);box-shadow:0 3px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
            <div style="width:8px;height:8px;border-radius:9999px;background:#ffffff;transform:rotate(45deg);"></div>
          </div>
        </div>`,
      iconSize: [26, 34],
      iconAnchor: [13, 30],
    });

    const marker = L.marker([searchPin.lat, searchPin.lng], {
      icon: pinIcon,
      zIndexOffset: 700,
    }).addTo(searchGroup);

    const safeName = searchPin.name
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    marker.bindTooltip(
      `<div style="max-width:220px;">
        <div style="font-weight:600;color:#f8fafc;margin-bottom:2px;">${safeName}</div>
        <div style="font-family:var(--font-mono);font-size:10px;color:#38bdf8;">${searchPin.lat.toFixed(5)}, ${searchPin.lng.toFixed(5)}</div>
      </div>`,
      {
        direction: 'top',
        offset: [0, -28],
        className: 'hydro-tooltip',
      }
    );
  }, [searchPin]);

  // Render GPS current-device marker and accuracy radius
  useEffect(() => {
    const gpsGroup = gpsLayerGroupRef.current;
    if (!gpsGroup) return;
    gpsGroup.clearLayers();
    if (!gpsLocation) return;

    L.circle([gpsLocation.lat, gpsLocation.lng], {
      radius: Math.max(10, Math.min(gpsLocation.accuracy, 500)),
      color: '#38bdf8',
      weight: 1.5,
      fillColor: '#38bdf8',
      fillOpacity: 0.14,
      interactive: false,
    }).addTo(gpsGroup);

    const gpsIcon = L.divIcon({
      className: 'hydro-gps-dot',
      html: `
        <div style="width:16px;height:16px;border-radius:9999px;background:#0284c7;border:2.5px solid #ffffff;box-shadow:0 0 0 4px rgba(56,189,248,0.35),0 2px 6px rgba(0,0,0,0.45);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });

    const marker = L.marker([gpsLocation.lat, gpsLocation.lng], {
      icon: gpsIcon,
      zIndexOffset: 750,
    }).addTo(gpsGroup);

    marker.bindTooltip(
      `<div style="font-size:11px;">
        <div style="font-weight:600;color:#f8fafc;">Lokasi Perangkat (GPS)</div>
        <div style="font-family:var(--font-mono);font-size:10px;color:#38bdf8;">${gpsLocation.lat.toFixed(5)}, ${gpsLocation.lng.toFixed(5)}</div>
      </div>`,
      { direction: 'top', offset: [0, -10], className: 'hydro-tooltip' }
    );
  }, [gpsLocation]);

  const handleSelectSearchLocation = useCallback((loc: SearchLocationResult) => {
    setSearchPin(loc);
    const map = mapRef.current;
    if (map) {
      map.flyTo([loc.lat, loc.lng], Math.max(map.getZoom(), 16), {
        animate: true,
        duration: 0.65,
      });
    }
  }, []);

  const handleClearSearchLocation = useCallback(() => {
    setSearchPin(null);
    setGpsLocation(null);
  }, []);

  const handleLocateMe = useCallback(() => {
    if (!navigator.geolocation) {
      onNotifyRef.current?.('Browser tidak mendukung layanan GPS/Geolocation.', 'error');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const { latitude, longitude, accuracy } = pos.coords;
        setGpsLocation({ lat: latitude, lng: longitude, accuracy });
        const map = mapRef.current;
        if (map) {
          map.flyTo([latitude, longitude], Math.max(map.getZoom(), 17), {
            animate: true,
            duration: 0.7,
          });
        }
        onNotifyRef.current?.(
          `Lokasi GPS ditemukan (${latitude.toFixed(5)}, ${longitude.toFixed(5)}).`
        );
      },
      (err) => {
        setLocatingGps(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Izin akses lokasi GPS ditolak oleh browser.'
            : 'Gagal mendapatkan koordinat GPS perangkat.';
        onNotifyRef.current?.(msg, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, []);

  // Handle fit-to-network button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitBoundsSeq === 0 || network.nodes.length === 0) return;
    const validCoords = network.nodes
      .filter((n) => isValidLatLng(n.lat, n.lng))
      .map((n) => [n.lat, n.lng] as [number, number]);
    if (validCoords.length === 0) return;
    const bounds = L.latLngBounds(validCoords);
    map.fitBounds(bounds.pad(0.22), { animate: true, duration: 0.4 });
  }, [fitBoundsSeq, network.nodes]);

  // Handle smooth flyTo pan-to-node / alarm focus
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest || !isValidLatLng(focusRequest.lat, focusRequest.lng)) return;
    map.flyTo([focusRequest.lat, focusRequest.lng], Math.max(map.getZoom(), 16), {
      animate: true,
      duration: 0.65,
    });
  }, [focusRequest]);

  // Render Links, Editable Vertices & Nodes
  useEffect(() => {
    const linkGroup = linkLayerGroupRef.current;
    const nodeGroup = nodeLayerGroupRef.current;
    const vertexGroup = vertexLayerGroupRef.current;
    if (!linkGroup || !nodeGroup || !vertexGroup) return;

    linkGroup.clearLayers();
    nodeGroup.clearLayers();
    vertexGroup.clearLayers();
    livePolylinesRef.current.clear();

    const nodeLookup = new Map<string, HydraulicNode>();
    network.nodes.forEach((n) => nodeLookup.set(n.id, n));

    // 1. Render Pipes & Pumps (with multi-vertex road contour polylines)
    for (const link of network.links) {
      const start = nodeLookup.get(link.startNode);
      const end = nodeLookup.get(link.endNode);
      if (
        !start ||
        !end ||
        !isValidLatLng(start.lat, start.lng) ||
        !isValidLatLng(end.lat, end.lng)
      ) {
        continue;
      }

      const linkRes = simulation.links[link.id];
      const isSelected = selection?.kind === 'link' && selection.id === link.id;
      const verts: [number, number][] =
        link.type === 'pipe' && link.vertices ? sanitizeVertices(link.vertices) : [];
      const latlngs: [number, number][] = [
        [start.lat, start.lng],
        ...verts,
        [end.lat, end.lng],
      ];

      const isClosedOrZero =
        link.type === 'pipe'
          ? link.status === 'CLOSED' || !linkRes || linkRes.velocityZone === 'closed'
          : link.status === 'OFF';

      const color =
        link.type === 'pump'
          ? isSelected
            ? '#38BDF8'
            : link.status === 'ON'
              ? '#06B6D4'
              : '#64748B'
          : getPipeColor(linkRes, isSelected);

      const baseWeight =
        link.type === 'pump'
          ? isSelected
            ? 7
            : 5.5
          : isSelected
            ? 6.5
            : Math.min(6, Math.max(3, Math.round(link.diameter / 65) + 1.5));

      // Subtle dark casing on light basemaps OR soft glowing halo on dark basemap for active pipes
      let casingLine: L.Polyline | null = null;
      if (basemap !== 'dark') {
        casingLine = L.polyline(latlngs, {
          color: '#070b12',
          weight: baseWeight + 3,
          opacity: isClosedOrZero ? 0.38 : 0.76,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(linkGroup);
      } else if (!isClosedOrZero) {
        casingLine = L.polyline(latlngs, {
          color,
          weight: baseWeight + 8,
          opacity: isSelected ? 0.36 : 0.2,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(linkGroup);
      }

      const baseLine = L.polyline(latlngs, {
        color,
        weight: baseWeight,
        opacity: isClosedOrZero ? 0.75 : 0.96,
        dashArray: isClosedOrZero ? '6 8' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(linkGroup);

      const linkMqttStatus = mqttStatusByTarget?.[link.id];

      baseLine.bindTooltip(buildLinkTooltipHtml(link, linkRes, linkMqttStatus, start, end), {
        sticky: true,
        direction: 'top',
        offset: [0, -8],
        className: 'hydro-tooltip',
      });

      baseLine.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent?.stopPropagation?.();
        if (activeToolRef.current === 'select') {
          onSelectRef.current({ kind: 'link', id: link.id });
        }
      });

      // Animated Flow Overlay Line
      let animLine: L.Polyline | null = null;
      const direction = linkRes?.direction ?? 0;

      if (!isClosedOrZero && direction !== 0) {
        const vel = linkRes?.velocity ?? 0.8;
        const durationSec = Math.max(0.32, Math.min(2.4, 1.5 / Math.max(0.35, vel)));
        animLine = L.polyline(latlngs, {
          color: '#f8fafc',
          weight: Math.max(1.5, baseWeight - 2.3),
          opacity: basemap === 'dark' ? 0.86 : 0.72,
          dashArray: '4 12',
          lineJoin: 'round',
          interactive: false,
          className:
            direction > 0 ? 'hydro-pipe-flow-forward' : 'hydro-pipe-flow-reverse',
        }).addTo(linkGroup);

        const pathEl = animLine.getElement() as SVGPathElement | null;
        if (pathEl) {
          pathEl.style.setProperty('--flow-duration', `${durationSec.toFixed(2)}s`);
        }
      }

      // Directional Flow Arrow or Pump Symbol at true midpoint along polyline
      let arrowMarker: L.Marker | null = null;
      const { point: midpoint, angleDeg: rawAngle } =
        computePolylineMidpointAndAngle(latlngs);
      const flowAngle = direction === -1 ? rawAngle + 180 : rawAngle;

      if (link.type === 'pump' || (!isClosedOrZero && direction !== 0)) {
        const pumpLabel =
          link.type === 'pump'
            ? `${link.id} · ${formatElev(getNodeElevationValue(start))}→${formatElev(getNodeElevationValue(end))}m`
            : undefined;
        arrowMarker = L.marker(midpoint, {
          icon: createArrowIcon(
            flowAngle,
            color,
            link.type === 'pump',
            link.type === 'pump' ? link.status : undefined,
            pumpLabel,
            basemap
          ),
          interactive: link.type === 'pump',
          zIndexOffset: 200,
        }).addTo(linkGroup);

        if (link.type === 'pump') {
          arrowMarker.bindTooltip(buildLinkTooltipHtml(link, linkRes, linkMqttStatus, start, end), {
            direction: 'top',
            offset: [0, -10],
            className: 'hydro-tooltip',
          });
          arrowMarker.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            e.originalEvent?.stopPropagation?.();
            if (activeToolRef.current === 'select') {
              onSelectRef.current({ kind: 'link', id: link.id });
            }
          });
        }
      }

      // Small green blinking MQTT telemetry dot beside bound pipes/pumps
      let mqttDotMarker: L.Marker | null = null;
      if (linkMqttStatus?.bound) {
        const dotOffset = link.type === 'pump' ? [-11, 11] : [-8, 8];
        mqttDotMarker = L.marker(midpoint, {
          icon: L.divIcon({
            className: 'hydro-link-mqtt-dot',
            html: `<span class="${
              linkMqttStatus.active ? 'hydro-mqtt-live-dot' : 'hydro-mqtt-idle-dot'
            }" style="display:block;width:9px;height:9px;border-radius:9999px;border:1.5px solid #070b12;transform:translate(${dotOffset[0]}px, ${dotOffset[1]}px);"></span>`,
            iconSize: [9, 9],
            iconAnchor: [4.5, 4.5],
          }),
          interactive: false,
          zIndexOffset: 350,
        }).addTo(linkGroup);
      }

      livePolylinesRef.current.set(link.id, {
        startNode: link.startNode,
        endNode: link.endNode,
        vertices: verts.map((pt) => [pt[0], pt[1]] as [number, number]),
        casingLine,
        baseLine,
        animLine,
        arrowMarker,
        mqttDotMarker,
        direction,
        isPump: link.type === 'pump',
      });

      // Render draggable bend vertex handles + insert-bend '+' handles strictly in Edit mode
      if (
        appMode === 'edit' &&
        isSelected &&
        link.type === 'pipe' &&
        activeTool === 'select'
      ) {
        // Existing draggable vertex dots
        verts.forEach(([vLat, vLng], vIdx) => {
          const vIcon = L.divIcon({
            className: 'hydro-vertex-handle',
            html: `<div style="width:12px;height:12px;border-radius:9999px;background:#ffffff;border:2.5px solid #0284c7;box-shadow:0 1px 4px rgba(0,0,0,0.55);cursor:move;"></div>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6],
          });

          const vMarker = L.marker([vLat, vLng], {
            icon: vIcon,
            draggable: true,
            zIndexOffset: 650,
          }).addTo(vertexGroup);

          vMarker.bindTooltip(
            `<span style="font-size:10px;color:#e2e8f0;">Titik #${vIdx + 1} · Drag untuk geser · Klik kanan untuk hapus</span>`,
            { direction: 'top', offset: [0, -8], className: 'hydro-tooltip' }
          );

          vMarker.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            e.originalEvent?.stopPropagation?.();
          });

          vMarker.on('drag', () => {
            const pos = vMarker.getLatLng();
            if (!pos || !isValidLatLng(pos.lat, pos.lng)) return;
            const live = livePolylinesRef.current.get(link.id);
            if (!live) return;
            live.vertices[vIdx] = [pos.lat, pos.lng];
            const nextLatLngs: [number, number][] = [
              [start.lat, start.lng],
              ...sanitizeVertices(live.vertices),
              [end.lat, end.lng],
            ];
            if (live.casingLine) live.casingLine.setLatLngs(nextLatLngs);
            live.baseLine.setLatLngs(nextLatLngs);
            if (live.animLine) live.animLine.setLatLngs(nextLatLngs);
            if (live.arrowMarker || live.mqttDotMarker) {
              const midInfo = computePolylineMidpointAndAngle(nextLatLngs);
              if (live.arrowMarker) live.arrowMarker.setLatLng(midInfo.point);
              if (live.mqttDotMarker) live.mqttDotMarker.setLatLng(midInfo.point);
            }
          });

          vMarker.on('dragend', () => {
            const pos = vMarker.getLatLng();
            if (!pos || !isValidLatLng(pos.lat, pos.lng)) return;
            const nextVerts: [number, number][] = verts.map((pt, i) =>
              i === vIdx
                ? [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))]
                : pt
            );
            onUpdatePipeVerticesRef.current(link.id, sanitizeVertices(nextVerts));
          });

          // Right-click or double-click removes this bend vertex
          const removeThisVertex = (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            e.originalEvent?.stopPropagation?.();
            L.DomEvent.preventDefault(e.originalEvent);
            const nextVerts = verts.filter((_, i) => i !== vIdx);
            onUpdatePipeVerticesRef.current(link.id, sanitizeVertices(nextVerts));
          };
          vMarker.on('contextmenu', removeThisVertex);
          vMarker.on('dblclick', removeThisVertex);
        });

        // Subtle mid-segment '+' handles to insert a new road bend anywhere along the pipe
        for (let segIdx = 0; segIdx < latlngs.length - 1; segIdx++) {
          const [aLat, aLng] = latlngs[segIdx];
          const [bLat, bLng] = latlngs[segIdx + 1];
          const midPt = computeMidpoint(aLat, aLng, bLat, bLng);
          if (!isValidLatLng(midPt[0], midPt[1])) continue;

          const addIcon = L.divIcon({
            className: 'hydro-vertex-add',
            html: `<div style="width:12px;height:12px;border-radius:9999px;background:rgba(15,23,42,0.85);border:1.5px dashed #38bdf8;color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;line-height:1;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,0.45);">+</div>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6],
          });

          const addMarker = L.marker(midPt, {
            icon: addIcon,
            zIndexOffset: 620,
          }).addTo(vertexGroup);

          addMarker.bindTooltip(
            `<span style="font-size:10px;color:#e2e8f0;">Klik untuk menambah belokan baru</span>`,
            { direction: 'top', offset: [0, -8], className: 'hydro-tooltip' }
          );

          addMarker.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            e.originalEvent?.stopPropagation?.();
            const newPt: [number, number] = [
              Number(midPt[0].toFixed(6)),
              Number(midPt[1].toFixed(6)),
            ];
            if (!isValidLatLng(newPt[0], newPt[1])) return;
            const nextVerts: [number, number][] = [
              ...verts.slice(0, segIdx),
              newPt,
              ...verts.slice(segIdx),
            ];
            onUpdatePipeVerticesRef.current(link.id, sanitizeVertices(nextVerts));
          });
        }
      }
    }

    // 2. Render Nodes (Junctions, Tanks, Reservoirs)
    for (const node of network.nodes) {
      if (!isValidLatLng(node.lat, node.lng)) continue;
      const nodeRes = simulation.nodes[node.id];
      const isSelected = selection?.kind === 'node' && selection.id === node.id;
      const isPendingStart = pendingStartNodeId === node.id;

      const nodeMqttStatus = mqttStatusByTarget?.[node.id];

      const marker = L.marker([node.lat, node.lng], {
        icon: createNodeIcon(
          node,
          nodeRes,
          isSelected,
          isPendingStart,
          basemap,
          nodeMqttStatus,
          appMode
        ),
        draggable: appMode === 'edit' && activeTool === 'select',
        zIndexOffset: node.type === 'junction' ? 400 : 500,
      }).addTo(nodeGroup);

      marker.bindTooltip(buildNodeTooltipHtml(node, nodeRes, nodeMqttStatus), {
        direction: 'top',
        offset: [0, -14],
        className: 'hydro-tooltip',
      });

      marker.on('dblclick', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        if (e.originalEvent) {
          L.DomEvent.preventDefault(e.originalEvent);
          e.originalEvent.stopPropagation?.();
        }
        clearPendingClickTimer();
      });

      marker.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent?.stopPropagation?.();
        clearPendingClickTimer();
        if (appModeRef.current === 'edit') {
          const tool = activeToolRef.current;
          if (tool === 'add-pipe' || tool === 'add-pump') {
            const currentStart = pendingStartRef.current;
            if (!currentStart) {
              setPendingStartNodeId(node.id);
              setPendingVertices([]);
            } else if (currentStart === node.id) {
              setPendingStartNodeId(null);
              setPendingVertices([]);
              onNotifyRef.current?.(
                'Node awal dan akhir tidak boleh sama. Pemilihan dibatalkan.',
                'info'
              );
            } else {
              const verts =
                tool === 'add-pipe' && pendingVerticesRef.current.length > 0
                  ? sanitizeVertices(pendingVerticesRef.current)
                  : undefined;
              onAddLinkRef.current(
                tool === 'add-pipe' ? 'pipe' : 'pump',
                currentStart,
                node.id,
                verts
              );
              setPendingStartNodeId(null);
              setPendingVertices([]);
            }
            return;
          }
        }
        onSelectRef.current({ kind: 'node', id: node.id });
      });

      // Smooth real-time pipe dragging: only endpoint moves, middle road bends stay fixed
      marker.on('drag', () => {
        const pos = marker.getLatLng();
        if (!pos || !isValidLatLng(pos.lat, pos.lng)) return;
        for (const item of livePolylinesRef.current.values()) {
          if (item.startNode !== node.id && item.endNode !== node.id) continue;
          const otherId = item.startNode === node.id ? item.endNode : item.startNode;
          const otherNode = nodeLookup.get(otherId);
          if (!otherNode || !isValidLatLng(otherNode.lat, otherNode.lng)) continue;

          const sLat = item.startNode === node.id ? pos.lat : otherNode.lat;
          const sLng = item.startNode === node.id ? pos.lng : otherNode.lng;
          const eLat = item.endNode === node.id ? pos.lat : otherNode.lat;
          const eLng = item.endNode === node.id ? pos.lng : otherNode.lng;

          const nextLatLngs: [number, number][] = [
            [sLat, sLng],
            ...sanitizeVertices(item.vertices),
            [eLat, eLng],
          ];
          if (item.casingLine) item.casingLine.setLatLngs(nextLatLngs);
          item.baseLine.setLatLngs(nextLatLngs);
          if (item.animLine) item.animLine.setLatLngs(nextLatLngs);
          if (item.arrowMarker || item.mqttDotMarker) {
            const midInfo = computePolylineMidpointAndAngle(nextLatLngs);
            if (item.arrowMarker) item.arrowMarker.setLatLng(midInfo.point);
            if (item.mqttDotMarker) item.mqttDotMarker.setLatLng(midInfo.point);
          }
        }
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        if (!pos || !isValidLatLng(pos.lat, pos.lng)) return;
        onMoveNodeRef.current(node.id, Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
    }
  }, [network, simulation, appMode, selection, activeTool, basemap, pendingStartNodeId, mqttStatusByTarget]);

  const wrapperToolClass =
    appMode === 'edit' && activeTool !== 'select'
      ? 'hydro-tool-draw'
      : 'hydro-tool-select';

  const modeHint =
    appMode !== 'edit'
      ? null
      : activeTool === 'add-junction'
        ? 'Klik di peta untuk menambahkan Junction baru'
        : activeTool === 'add-tank'
          ? 'Klik di peta untuk menambahkan Tank baru'
          : activeTool === 'add-reservoir'
            ? 'Klik di peta untuk menambahkan Reservoir baru'
            : activeTool === 'add-pipe'
              ? pendingStartNodeId
                ? `Dari ${pendingStartNodeId} (${pendingVertices.length} belokan) — klik 1× belokan · double-click Junction baru · klik Node akhir selesai · Esc batal`
                : 'Klik Node awal (atau double-click area kosong utk Junction baru), lalu klik jalan utk belokan pipa'
              : activeTool === 'add-pump'
                ? pendingStartNodeId
                  ? `Node hisap ${pendingStartNodeId} dipilih — klik node tekan untuk memasang Pompa (Esc batal)`
                  : 'Klik node hisap lalu node tekan untuk memasang Pompa'
                : null;

  return (
    <div className={`relative h-full w-full min-h-[320px] overflow-hidden ${wrapperToolClass}`}>
      <div
        ref={containerRef}
        className="absolute inset-0 h-full w-full"
      />

      {/* Mode Dashboard: Unified single-row floating top bar (Search + GPS | Main Pill | Basemap) */}
      {appMode === 'dashboard' ? (
        <div className="pointer-events-none fixed top-4 left-4 right-4 z-[1000] flex flex-wrap items-center justify-between gap-3">
          {/* Sisi Kiri: Pencarian Lokasi + GPS */}
          <div className="pointer-events-auto flex items-center">
            <LocationSearchControl
              onSelectLocation={handleSelectSearchLocation}
              onClearLocation={handleClearSearchLocation}
              onLocateMe={handleLocateMe}
              locatingGps={locatingGps}
              hasActivePin={searchPin !== null || gpsLocation !== null}
              hudTheme={hudTheme}
              isDashboardHud
              embedded
            />
          </div>

          {/* Bagian Tengah: Bar Menu Utama (HydroTwin) */}
          {dashboardHeaderSlot && (
            <div className="pointer-events-auto order-first flex w-full items-center justify-center lg:order-none lg:w-auto">
              {dashboardHeaderSlot}
            </div>
          )}

          {/* Sisi Kanan: Pemilih Basemap (Street | Satelit | Dark | Topo) */}
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className={`pointer-events-auto flex h-11 shrink-0 items-center gap-0.5 rounded-full border p-1 text-xs backdrop-blur-md transition-colors duration-200 ${
              hudTheme === 'light'
                ? 'border-slate-900/12 bg-white/85 text-slate-800 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.22)]'
                : 'border-white/10 bg-slate-900/78 text-slate-200 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.75)]'
            }`}
            role="group"
            aria-label="Pilih Jenis Peta (Basemap)"
          >
            {(
              [
                { id: 'osm', label: 'Street', title: 'Street Map (OpenStreetMap)' },
                { id: 'satellite', label: 'Satelit', title: 'Citra Satelit (Esri World Imagery)' },
                { id: 'dark', label: 'Dark', title: 'Dark Mode (CartoDB Dark Matter)' },
                { id: 'topo', label: 'Topo', title: 'Topografi & Kontur (OpenTopoMap)' },
              ] as { id: BasemapStyle; label: string; title: string }[]
            ).map((item) => {
              const active = basemap === item.id;
              const isLightHud = hudTheme === 'light';
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  onClick={() => onChangeBasemap(item.id)}
                  className={`flex h-full items-center whitespace-nowrap rounded-full px-3 font-medium transition-colors ${
                    active
                      ? 'bg-cyan-500 text-slate-950'
                      : isLightHud
                        ? 'text-slate-700 hover:bg-slate-900/8'
                        : 'text-slate-300 hover:bg-white/10 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Mode Edit: Classic corner Search Bar + GPS */}
          <LocationSearchControl
            onSelectLocation={handleSelectSearchLocation}
            onClearLocation={handleClearSearchLocation}
            onLocateMe={handleLocateMe}
            locatingGps={locatingGps}
            hasActivePin={searchPin !== null || gpsLocation !== null}
            hudTheme="dark"
          />

          {/* Mode Edit: Classic corner 4-Layer Basemap Switcher */}
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 z-[550] flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-900/78 p-0.5 text-xs text-slate-200 shadow-lg backdrop-blur-md transition-colors"
            role="group"
            aria-label="Pilih Jenis Peta (Basemap)"
          >
            {(
              [
                { id: 'osm', label: 'Street', title: 'Street Map (OpenStreetMap)' },
                { id: 'satellite', label: 'Satelit', title: 'Citra Satelit (Esri World Imagery)' },
                { id: 'dark', label: 'Dark', title: 'Dark Mode (CartoDB Dark Matter)' },
                { id: 'topo', label: 'Topo', title: 'Topografi & Kontur (OpenTopoMap)' },
              ] as { id: BasemapStyle; label: string; title: string }[]
            ).map((item) => {
              const active = basemap === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  onClick={() => onChangeBasemap(item.id)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors ${
                    active
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Active Drawing Mode Hint */}
      {modeHint && (
        <div className="pointer-events-none absolute top-14 left-1/2 z-[500] max-w-[calc(100%-2rem)] -translate-x-1/2 truncate rounded-md border border-cyan-500/40 bg-[#0b111d]/95 px-3.5 py-1.5 text-xs font-medium text-cyan-200 shadow-lg">
          {modeHint}
        </div>
      )}

      {/* Coordinate Readout Overlay */}
      {cursorCoords && (
        <div
          className={`pointer-events-none absolute bottom-3 left-3 z-[500] w-fit border px-2.5 py-1 font-mono text-[11px] backdrop-blur-md ${
            appMode === 'dashboard' ? 'hidden rounded-full xl:block' : 'rounded'
          } ${
            appMode === 'dashboard' && hudTheme === 'light'
              ? 'border-slate-900/12 bg-white/80 text-slate-700'
              : 'border-white/10 bg-slate-900/75 text-slate-300'
          }`}
        >
          {cursorCoords.lat.toFixed(5)}, {cursorCoords.lng.toFixed(5)}
        </div>
      )}
    </div>
  );
}
