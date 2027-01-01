import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Crosshair,
  Minus,
  Search,
  X,
} from 'lucide-react';
import type {
  HydraulicNetwork,
  JunctionPressurePoint,
  MqttBrokerProfile,
  MqttConnectionState,
  MqttTargetIndicator,
  MqttTopicMapping,
  NodeSimulationResult,
  SimulationResult,
  TankNode,
} from '../types/network';
import type { SelectionTarget } from './NetworkMap';
import type { HudTheme } from './DashboardHudHeader';
import JunctionPressureTrendChart from './JunctionPressureTrendChart';
import ReadOnlyMqttCard from './ReadOnlyMqttCard';
import {
  computeTankVolumeSummary,
  formatVolumeM3,
  getTankDimensions,
  getTankGeometryBadgeText,
  getTankGeometryLabel,
} from '../utils/tank';

export type FloatingPanelView = 'inspector' | 'network' | 'anomalies';

interface FloatingInspectorCardProps {
  network: HydraulicNetwork;
  simulation: SimulationResult;
  selection: SelectionTarget | null;
  view: FloatingPanelView;
  hudTheme: HudTheme;
  mqttBrokers: MqttBrokerProfile[];
  mqttBrokerStates: Record<string, MqttConnectionState>;
  mqttMappings: MqttTopicMapping[];
  mqttStatusByTarget: Record<string, MqttTargetIndicator>;
  pressureHistory?: JunctionPressurePoint[];
  onChangeView: (view: FloatingPanelView) => void;
  onSelect: (target: SelectionTarget | null) => void;
  onFocusNodeOrLink: (target: SelectionTarget) => void;
  onClose: () => void;
}

/** Animated liquid fill vessel visual tailored to tank geometryType (cylinder / box / beveled volume tank) */
function TankLiquidCylinder({
  tank,
  res,
  isDark,
}: {
  tank: TankNode;
  res: NodeSimulationResult | undefined;
  isDark: boolean;
}) {
  const dims = getTankDimensions(tank);
  const vol = computeTankVolumeSummary(tank);
  const tm = res?.tankMetrics;

  const pct = Math.max(0, Math.min(100, tm?.fillPercent ?? vol.fillPercent));
  const currentLvlM = tm?.currentLevelM ?? dims.currentLevel;
  const currentVolM3 = tm?.currentVolumeM3 ?? vol.currentVolumeM3;
  const maxVolM3 = tm?.maxVolumeM3 ?? vol.totalVolumeM3;
  const levelRateMPerHr = tm?.levelRateMPerHr ?? 0;

  const netLps = res?.actualDemandLps ?? 0;
  const trend =
    netLps > 0.01 ? 'filling' : netLps < -0.01 ? 'draining' : 'steady';

  const liquidBottom =
    pct < 15 ? '#b45309' : pct > 90 ? '#0369a1' : '#0284c7';
  const liquidTop =
    pct < 15 ? '#f59e0b' : pct > 90 ? '#38bdf8' : '#22d3ee';

  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const vesselStroke = isDark ? 'rgba(56,189,248,0.65)' : 'rgba(2,132,199,0.55)';
  const vesselBg = isDark ? '#0f172a' : '#e2e8f0';
  const gradId = `tank-fill-grad-${tank.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const clipId = `tank-clip-${tank.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  // Vessel geometry silhouette path/shape in a 100x128 viewBox
  const geom = dims.geometryType;
  const liquidY = 18 + (1 - pct / 100) * 96; // top=18, bottom=114
  const liquidH = Math.max(4, 114 - liquidY);

  return (
    <div
      className={`rounded-xl border p-3 ${
        isDark
          ? 'border-white/10 bg-slate-950/50'
          : 'border-slate-900/10 bg-slate-100/80'
      }`}
    >
      {/* Geometry Badge Strip */}
      <div className="mb-2.5 flex items-center justify-between gap-2 text-[10px]">
        <span className={`font-medium uppercase tracking-wide ${mutedText}`}>
          Tipe Geometri
        </span>
        <span
          className={`rounded-md px-2 py-0.5 font-mono font-semibold ${
            isDark
              ? 'bg-cyan-500/15 text-cyan-300'
              : 'bg-cyan-100 text-cyan-800'
          }`}
        >
          {getTankGeometryBadgeText(tank)}
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        {/* Adaptive Silhouette Vessel SVG */}
        <div className="relative h-32 w-[96px] shrink-0">
          <svg viewBox="0 0 100 128" className="h-full w-full overflow-visible">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={liquidTop} />
                <stop offset="100%" stopColor={liquidBottom} />
              </linearGradient>

              <clipPath id={clipId}>
                {geom === 'circular' ? (
                  <path d="M 10 20 A 40 9 0 0 1 90 20 L 90 108 A 40 9 0 0 1 10 108 Z" />
                ) : geom === 'volume' ? (
                  <path d="M 18 16 L 82 16 L 90 28 L 90 104 L 82 114 L 18 114 L 10 104 L 10 28 Z" />
                ) : (
                  <rect x="10" y="16" width="80" height="98" rx="4" />
                )}
              </clipPath>
            </defs>

            {/* Vessel Back Fill */}
            {geom === 'circular' ? (
              <path
                d="M 10 20 A 40 9 0 0 1 90 20 L 90 108 A 40 9 0 0 1 10 108 Z"
                fill={vesselBg}
              />
            ) : geom === 'volume' ? (
              <path
                d="M 18 16 L 82 16 L 90 28 L 90 104 L 82 114 L 18 114 L 10 104 L 10 28 Z"
                fill={vesselBg}
              />
            ) : (
              <rect x="10" y="16" width="80" height="98" rx="4" fill={vesselBg} />
            )}

            {/* Clipped Animated Liquid */}
            <g clipPath={`url(#${clipId})`}>
              <rect
                x="0"
                y={liquidY}
                width="100"
                height={liquidH + 10}
                fill={`url(#${gradId})`}
                style={{ transition: 'y 450ms ease-out, height 450ms ease-out' }}
              />
              {/* Liquid top ellipse meniscus for cylindrical tank */}
              {geom === 'circular' && (
                <ellipse
                  cx="50"
                  cy={liquidY}
                  rx="40"
                  ry="5.5"
                  fill={liquidTop}
                  fillOpacity="0.92"
                  style={{ transition: 'cy 450ms ease-out' }}
                />
              )}
              {/* Gentle specular reflection for cylinder */}
              {geom === 'circular' && (
                <rect x="18" y="14" width="9" height="106" fill="#ffffff" fillOpacity="0.12" />
              )}
              {/* Horizontal level graduation ticks */}
              {[0.25, 0.5, 0.75].map((ratio) => {
                const ty = 114 - ratio * 96;
                return (
                  <g key={ratio}>
                    <line x1="12" y1={ty} x2="21" y2={ty} stroke="#ffffff" strokeOpacity="0.38" strokeWidth="1.2" />
                    <line x1="79" y1={ty} x2="88" y2={ty} stroke="#ffffff" strokeOpacity="0.38" strokeWidth="1.2" />
                  </g>
                );
              })}
            </g>

            {/* Vessel Outer Stroke & Structural Cap */}
            {geom === 'circular' ? (
              <>
                <path
                  d="M 10 20 A 40 9 0 0 1 90 20 L 90 108 A 40 9 0 0 1 10 108 Z"
                  fill="none"
                  stroke={vesselStroke}
                  strokeWidth="2.2"
                />
                <ellipse
                  cx="50"
                  cy="20"
                  rx="40"
                  ry="9"
                  fill="none"
                  stroke={vesselStroke}
                  strokeWidth="1.6"
                />
              </>
            ) : geom === 'volume' ? (
              <path
                d="M 18 16 L 82 16 L 90 28 L 90 104 L 82 114 L 18 114 L 10 104 L 10 28 Z"
                fill="none"
                stroke={vesselStroke}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
            ) : (
              <>
                <rect
                  x="10"
                  y="16"
                  width="80"
                  height="98"
                  rx="4"
                  fill="none"
                  stroke={vesselStroke}
                  strokeWidth="2.2"
                />
                <line x1="10" y1="24" x2="90" y2="24" stroke={vesselStroke} strokeWidth="1" strokeOpacity="0.5" />
              </>
            )}
          </svg>

          {/* Simultaneous Overlaid Fill % & Level */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1">
            <span className="font-mono text-2xl font-bold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tabular-nums">
              {Math.round(pct)}%
            </span>
            <span className="font-mono text-[10px] font-semibold text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] tabular-nums">
              {currentLvlM.toFixed(2)} m
            </span>
          </div>
        </div>

        {/* Simultaneous Readouts: Level Aktual, Volume Aktual / Maksimum, Persentase Isi */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className={`text-[10px] font-medium ${mutedText}`}>Level Aktual</div>
              <div className="font-mono text-sm font-bold text-cyan-400 tabular-nums">
                {currentLvlM.toFixed(2)} m
              </div>
            </div>
            <div className="text-right">
              <div className={`text-[10px] font-medium ${mutedText}`}>Isi Tangki</div>
              <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                {pct.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className={`border-t pt-1.5 ${isDark ? 'border-white/10' : 'border-slate-900/10'}`}>
            <div className={`text-[10px] font-medium ${mutedText}`}>
              Volume Aktual / Maksimum
            </div>
            <div className="font-mono text-xs font-bold tabular-nums">
              {formatVolumeM3(currentVolM3)}{' '}
              <span className={`font-normal ${mutedText}`}>
                / {formatVolumeM3(maxVolM3)}
              </span>
            </div>
          </div>

          <div
            className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium ${
              trend === 'filling'
                ? isDark
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-100 text-emerald-800'
                : trend === 'draining'
                  ? isDark
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-amber-100 text-amber-800'
                  : isDark
                    ? 'bg-slate-800 text-slate-300'
                    : 'bg-slate-200 text-slate-700'
            }`}
          >
            {trend === 'filling' ? (
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            ) : trend === 'draining' ? (
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Minus className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate font-mono text-[10px] tabular-nums">
              {trend === 'filling'
                ? `Naik · +${Math.abs(netLps).toFixed(1)} L/s (+${Math.abs(levelRateMPerHr).toFixed(2)} m/jam)`
                : trend === 'draining'
                  ? `Turun · -${Math.abs(netLps).toFixed(1)} L/s (-${Math.abs(levelRateMPerHr).toFixed(2)} m/jam)`
                  : 'Seimbang'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Semi-circular SVG radial gauge comparing Simulated vs Sensor pressure */
function PressureRadialGauge({
  simBar,
  sensorBar,
  deltaBar,
  isDark,
}: {
  simBar: number;
  sensorBar?: number;
  deltaBar?: number;
  isDark: boolean;
}) {
  const maxBar = Math.max(6, Math.ceil(Math.max(simBar, sensorBar ?? 0) + 0.5));
  const cx = 120;
  const cy = 108;
  const r = 78;

  const valueToAngleRad = (v: number) => {
    const ratio = Math.max(0, Math.min(1, v / maxBar));
    // PI (left, 0 bar) -> 0 (right, maxBar)
    return Math.PI * (1 - ratio);
  };

  const arcPoint = (v: number, radius = r) => {
    const rad = valueToAngleRad(v);
    return {
      x: cx + radius * Math.cos(rad),
      y: cy - radius * Math.sin(rad),
    };
  };

  const startPt = arcPoint(0);
  const endPt = arcPoint(maxBar);
  const bgArc = `M ${startPt.x} ${startPt.y} A ${r} ${r} 0 0 1 ${endPt.x} ${endPt.y}`;

  const simPt = arcPoint(simBar);
  const simLargeArc = 0;
  const simArc = `M ${startPt.x} ${startPt.y} A ${r} ${r} 0 ${simLargeArc} 1 ${simPt.x} ${simPt.y}`;

  const simColor =
    simBar < 1 ? '#f87171' : simBar <= 4 ? '#34d399' : '#818cf8';
  const trackColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  const sensorPt = sensorBar !== undefined ? arcPoint(sensorBar, r) : null;
  const sensorOuter = sensorBar !== undefined ? arcPoint(sensorBar, r + 10) : null;
  const sensorInner = sensorBar !== undefined ? arcPoint(sensorBar, r - 10) : null;

  return (
    <div
      className={`rounded-xl border p-3 ${
        isDark
          ? 'border-white/10 bg-slate-950/50'
          : 'border-slate-900/10 bg-slate-100/80'
      }`}
    >
      <svg viewBox="0 0 240 132" className="mx-auto h-auto w-full max-w-[240px]">
        {/* Background Arc */}
        <path
          d={bgArc}
          fill="none"
          stroke={trackColor}
          strokeWidth="14"
          strokeLinecap="round"
        />

        {/* Simulated Pressure Active Arc */}
        <path
          d={simArc}
          fill="none"
          stroke={simColor}
          strokeWidth="14"
          strokeLinecap="round"
        />

        {/* Min/Max labels */}
        <text
          x={startPt.x}
          y={cy + 16}
          textAnchor="middle"
          fill={isDark ? '#94a3b8' : '#64748b'}
          fontSize="10"
          fontFamily="monospace"
        >
          0
        </text>
        <text
          x={endPt.x}
          y={cy + 16}
          textAnchor="middle"
          fill={isDark ? '#94a3b8' : '#64748b'}
          fontSize="10"
          fontFamily="monospace"
        >
          {maxBar} bar
        </text>

        {/* Secondary Sensor Marker Tick */}
        {sensorOuter && sensorInner && sensorPt && (
          <g>
            <line
              x1={sensorInner.x}
              y1={sensorInner.y}
              x2={sensorOuter.x}
              y2={sensorOuter.y}
              stroke="#fbbf24"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <circle cx={sensorPt.x} cy={sensorPt.y} r="4" fill="#fbbf24" />
          </g>
        )}

        {/* Center Readout */}
        <text
          x={cx}
          y={cy - 18}
          textAnchor="middle"
          fill={isDark ? '#f8fafc' : '#0f172a'}
          fontSize="26"
          fontWeight="700"
          fontFamily="monospace"
        >
          {simBar.toFixed(2)}
        </text>
        <text
          x={cx}
          y={cy - 2}
          textAnchor="middle"
          fill={isDark ? '#94a3b8' : '#64748b'}
          fontSize="10"
        >
          Tekanan Simulasi (bar)
        </text>
      </svg>

      {/* Side-by-side comparison */}
      <div
        className={`mt-2 grid ${
          sensorBar !== undefined ? 'grid-cols-3' : 'grid-cols-1'
        } gap-2 border-t pt-2.5 text-center ${
          isDark ? 'border-white/10' : 'border-slate-900/10'
        }`}
      >
        <div>
          <div className={`text-[10px] ${mutedText}`}>Simulasi</div>
          <div
            className="font-mono text-xs font-bold tabular-nums"
            style={{ color: simColor }}
          >
            {simBar.toFixed(2)} bar
          </div>
        </div>
        {sensorBar !== undefined && (
          <>
            <div>
              <div className={`text-[10px] ${mutedText}`}>Sensor MQTT</div>
              <div className="font-mono text-xs font-bold text-amber-400 tabular-nums">
                {sensorBar.toFixed(2)} bar
              </div>
            </div>
            <div>
              <div className={`text-[10px] ${mutedText}`}>Selisih</div>
              <div
                className={`font-mono text-xs font-bold tabular-nums ${
                  Math.abs(deltaBar ?? 0) > 0.5
                    ? 'text-red-400'
                    : isDark
                      ? 'text-emerald-300'
                      : 'text-emerald-700'
                }`}
              >
                {(deltaBar ?? 0) >= 0 ? '+' : ''}
                {(deltaBar ?? 0).toFixed(2)}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Industrial rocker switch & spinning impeller visual for Pump links */
function PumpIndustrialCard({
  isOn,
  flowLps,
  addedHeadM,
  isDark,
}: {
  isOn: boolean;
  flowLps: number;
  addedHeadM: number;
  isDark: boolean;
}) {
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  return (
    <div
      className={`rounded-xl border p-3 ${
        isDark
          ? 'border-white/10 bg-slate-950/50'
          : 'border-slate-900/10 bg-slate-100/80'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        {/* Spinning Impeller Visual */}
        <div
          className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 ${
            isOn
              ? isDark
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300'
                : 'border-cyan-600/50 bg-cyan-100 text-cyan-700'
              : isDark
                ? 'border-slate-700 bg-slate-800/80 text-slate-500'
                : 'border-slate-300 bg-slate-200 text-slate-500'
          }`}
        >
          <svg
            viewBox="0 0 48 48"
            className={`h-11 w-11 ${isOn ? 'hydro-impeller-active' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          >
            <circle cx="24" cy="24" r="5" fill="currentColor" />
            <path d="M24 19 C24 10, 32 8, 35 13" />
            <path d="M29 24 C38 24, 40 32, 35 35" />
            <path d="M24 29 C24 38, 16 40, 13 35" />
            <path d="M19 24 C10 24, 8 16, 13 13" />
          </svg>
        </div>

        {/* Industrial Switch Plate */}
        <div className="flex-1">
          <div className={`text-[10px] font-medium ${mutedText}`}>
            Sakelar Status Pompa
          </div>
          <div
            className={`mt-1.5 inline-flex w-full items-center justify-between rounded-lg border p-1 font-mono text-xs font-bold ${
              isDark
                ? 'border-white/10 bg-slate-900'
                : 'border-slate-900/12 bg-white'
            }`}
          >
            <span
              className={`flex-1 rounded px-2 py-1 text-center transition-colors ${
                !isOn
                  ? 'bg-slate-600 text-white'
                  : isDark
                    ? 'text-slate-500'
                    : 'text-slate-400'
              }`}
            >
              OFF
            </span>
            <span
              className={`flex-1 rounded px-2 py-1 text-center transition-colors ${
                isOn
                  ? 'bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                  : isDark
                    ? 'text-slate-500'
                    : 'text-slate-400'
              }`}
            >
              ON
            </span>
          </div>
        </div>
      </div>

      <div
        className={`mt-3 grid grid-cols-2 gap-2 border-t pt-2.5 text-xs ${
          isDark ? 'border-white/10' : 'border-slate-900/10'
        }`}
      >
        <div>
          <span className={`block text-[10px] ${mutedText}`}>Debit Pompa</span>
          <span className="font-mono font-bold text-cyan-400 tabular-nums">
            {flowLps.toFixed(2)} L/s
          </span>
        </div>
        <div className="text-right">
          <span className={`block text-[10px] ${mutedText}`}>Head Tambahan</span>
          <span className="font-mono font-bold tabular-nums">
            +{addedHeadM.toFixed(2)} m
          </span>
        </div>
      </div>
    </div>
  );
}

export default function FloatingInspectorCard({
  network,
  simulation,
  selection,
  view,
  hudTheme,
  mqttBrokers,
  mqttBrokerStates,
  mqttMappings,
  mqttStatusByTarget,
  pressureHistory = [],
  onChangeView,
  onSelect,
  onFocusNodeOrLink,
  onClose,
}: FloatingInspectorCardProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const isDark = hudTheme === 'dark';
  const glassClass = isDark
    ? 'bg-slate-900/78 text-slate-100 border-white/10 shadow-[0_20px_48px_-14px_rgba(0,0,0,0.8)]'
    : 'bg-white/86 text-slate-900 border-slate-900/12 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.24)]';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const dividerClass = isDark ? 'border-white/10' : 'border-slate-900/10';
  const rowBg = isDark ? 'hover:bg-white/5' : 'hover:bg-slate-900/5';

  const selectedNode =
    selection?.kind === 'node'
      ? network.nodes.find((n) => n.id === selection.id) ?? null
      : null;
  const selectedLink =
    selection?.kind === 'link'
      ? network.links.find((l) => l.id === selection.id) ?? null
      : null;

  const stopMapEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredNodes = network.nodes.filter(
    (n) =>
      !q ||
      n.id.toLowerCase().includes(q) ||
      (n.label ?? '').toLowerCase().includes(q) ||
      n.type.toLowerCase().includes(q)
  );
  const filteredLinks = network.links.filter(
    (l) =>
      !q ||
      l.id.toLowerCase().includes(q) ||
      l.startNode.toLowerCase().includes(q) ||
      l.endNode.toLowerCase().includes(q) ||
      l.type.toLowerCase().includes(q)
  );

  return (
    <aside
      aria-label="Floating Inspector Telemetry"
      onClick={stopMapEvent}
      onMouseDown={stopMapEvent}
      onDoubleClick={stopMapEvent}
      onWheel={stopMapEvent}
      className={`fixed top-32 lg:top-[4.5rem] right-4 z-[570] flex max-h-[calc(100vh-14.5rem)] lg:max-h-[calc(100vh-12.5rem)] w-[336px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border backdrop-blur-md transition-colors duration-200 ${glassClass}`}
    >
      {/* Top tab strip + Close */}
      <div className={`flex items-center justify-between gap-1 border-b px-2.5 py-2 ${dividerClass}`}>
        <div
          className={`flex flex-1 items-center gap-0.5 rounded-xl p-0.5 ${
            isDark ? 'bg-slate-950/55' : 'bg-slate-200/70'
          }`}
        >
          {(
            [
              { id: 'inspector', label: 'Telemetri' },
              { id: 'network', label: 'Aset' },
              {
                id: 'anomalies',
                label:
                  simulation.anomalies.length > 0
                    ? `Anomali (${simulation.anomalies.length})`
                    : 'Anomali',
              },
            ] as { id: FloatingPanelView; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeView(tab.id)}
              className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                view === tab.id
                  ? isDark
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'bg-white text-cyan-700 shadow-sm'
                  : mutedText
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Tutup panel"
          aria-label="Tutup panel"
          className={`ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${mutedText} ${rowBg}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
        {view === 'inspector' && selectedNode && (() => {
          const nodeRes = simulation.nodes[selectedNode.id];
          const mqttInd = mqttStatusByTarget[selectedNode.id];
          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono text-base font-bold tracking-tight">
                      {selectedNode.id}
                    </h2>
                    {mqttInd?.bound && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          mqttInd.active ? 'hydro-mqtt-live-dot' : 'hydro-mqtt-idle-dot'
                        }`}
                        title={mqttInd.active ? 'MQTT aktif' : 'MQTT menunggu data'}
                      />
                    )}
                  </div>
                  <div className={`truncate text-[11px] ${mutedText}`}>
                    {selectedNode.type === 'tank'
                      ? `Tank · ${getTankGeometryLabel(getTankDimensions(selectedNode).geometryType)}`
                      : selectedNode.type === 'reservoir'
                        ? 'Reservoir Sumber'
                        : 'Junction Distribusi'}
                    {selectedNode.label ? ` · ${selectedNode.label}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onFocusNodeOrLink({ kind: 'node', id: selectedNode.id })}
                  title="Fokus ke lokasi"
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${dividerClass} ${rowBg}`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Tank Animated Liquid Cylinder */}
              {selectedNode.type === 'tank' && (
                <>
                  <TankLiquidCylinder
                    tank={selectedNode}
                    res={nodeRes}
                    isDark={isDark}
                  />
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}
                    >
                      <span className={`block text-[10px] ${mutedText}`}>Elevasi Dasar</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {selectedNode.elevation.toFixed(2)} m
                      </span>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}
                    >
                      <span className={`block text-[10px] ${mutedText}`}>Total Head</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {(nodeRes?.head ?? selectedNode.elevation + selectedNode.initialLevel).toFixed(2)} m
                      </span>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}
                    >
                      <span className={`block text-[10px] ${mutedText}`}>Sisa Kapasitas</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatVolumeM3(
                          nodeRes?.tankMetrics?.remainingVolumeM3 ??
                            computeTankVolumeSummary(selectedNode).remainingVolumeM3
                        )}
                      </span>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}
                    >
                      <span className={`block text-[10px] ${mutedText}`}>Rentang Level</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {selectedNode.minLevel}–{selectedNode.maxLevel} m
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* Junction Radial Pressure Gauge + Alarm Status + Live Trend Chart */}
              {selectedNode.type === 'junction' && (() => {
                const minThreshold =
                  nodeRes?.minPressureBar ?? selectedNode.minPressureBar ?? 0.2;
                const isLowAlarm =
                  nodeRes?.anomalyKind === 'low_pressure' ||
                  nodeRes?.anomalyKind === 'negative_pressure';

                return (
                  <>
                    {isLowAlarm && (
                      <div
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                          isDark
                            ? 'border-red-500/40 bg-red-500/15 text-red-300'
                            : 'border-red-500/40 bg-red-50 text-red-700'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>ANOMALI / LOW PRESSURE</span>
                        <span className="ml-auto font-mono text-[10px] opacity-85">
                          min {minThreshold.toFixed(2)} bar
                        </span>
                      </div>
                    )}
                    <PressureRadialGauge
                      simBar={nodeRes?.pressureBar ?? 0}
                      sensorBar={nodeRes?.sensorPressureBar}
                      deltaBar={nodeRes?.pressureDeltaBar}
                      isDark={isDark}
                    />
                    <JunctionPressureTrendChart
                      history={pressureHistory}
                      minPressureBar={minThreshold}
                      currentSimBar={nodeRes?.pressureBar ?? 0}
                      currentSensorBar={nodeRes?.sensorPressureBar}
                      isDark={isDark}
                    />
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                        <span className={`block text-[10px] ${mutedText}`}>Elevasi Tanah</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {selectedNode.elevation.toFixed(2)} m
                        </span>
                      </div>
                      <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                        <span className={`block text-[10px] ${mutedText}`}>Total Head</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {(nodeRes?.head ?? selectedNode.elevation).toFixed(2)} m
                        </span>
                      </div>
                      <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                        <span className={`block text-[10px] ${mutedText}`}>Demand Aktual</span>
                        <span className="font-mono font-semibold text-cyan-400 tabular-nums">
                          {(nodeRes?.actualDemandLps ?? selectedNode.baseDemand).toFixed(2)} L/s
                        </span>
                      </div>
                      <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                        <span className={`block text-[10px] ${mutedText}`}>Batas Alarm Min</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            isLowAlarm
                              ? isDark
                                ? 'text-red-300'
                                : 'text-red-600'
                              : isDark
                                ? 'text-amber-300'
                                : 'text-amber-700'
                          }`}
                        >
                          {minThreshold.toFixed(2)} bar
                        </span>
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Reservoir Readout */}
              {selectedNode.type === 'reservoir' && (
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className={`rounded-xl border px-3 py-2.5 ${dividerClass}`}>
                    <span className={`block text-[10px] ${mutedText}`}>Elevasi Muka Air</span>
                    <span className="mt-0.5 block font-mono text-lg font-bold text-cyan-400 tabular-nums">
                      {selectedNode.head.toFixed(2)} m
                    </span>
                  </div>
                  <div className={`rounded-xl border px-3 py-2.5 ${dividerClass}`}>
                    <span className={`block text-[10px] ${mutedText}`}>Suplai Keluar</span>
                    <span className="mt-0.5 block font-mono text-lg font-bold text-emerald-400 tabular-nums">
                      {Math.abs(nodeRes?.actualDemandLps ?? 0).toFixed(1)} L/s
                    </span>
                  </div>
                </div>
              )}

              <ReadOnlyMqttCard
                targetId={selectedNode.id}
                elementType={selectedNode.type}
                brokers={mqttBrokers}
                brokerStates={mqttBrokerStates}
                mappings={mqttMappings}
                hudTheme={hudTheme}
              />
            </>
          );
        })()}

        {view === 'inspector' && selectedLink && (() => {
          const linkRes = simulation.links[selectedLink.id];
          const startNode = network.nodes.find((n) => n.id === selectedLink.startNode);
          const endNode = network.nodes.find((n) => n.id === selectedLink.endNode);
          const getElev = (n: typeof startNode) =>
            !n ? 0 : n.type === 'reservoir' ? n.head : n.elevation;
          const elevA = getElev(startNode);
          const elevB = getElev(endNode);
          const mqttInd = mqttStatusByTarget[selectedLink.id];

          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono text-base font-bold tracking-tight">
                      {selectedLink.id}
                    </h2>
                    {mqttInd?.bound && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          mqttInd.active ? 'hydro-mqtt-live-dot' : 'hydro-mqtt-idle-dot'
                        }`}
                      />
                    )}
                  </div>
                  <div className={`flex items-center gap-1 text-[11px] ${mutedText}`}>
                    <span>{selectedLink.type === 'pump' ? 'Pompa' : 'Pipa Distribusi'}</span>
                    <span>·</span>
                    <span className="font-mono">{selectedLink.startNode}</span>
                    <ArrowRight className="h-3 w-3" />
                    <span className="font-mono">{selectedLink.endNode}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onFocusNodeOrLink({ kind: 'link', id: selectedLink.id })}
                  title="Fokus ke lokasi"
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${dividerClass} ${rowBg}`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
              </div>

              {selectedLink.type === 'pump' ? (
                <PumpIndustrialCard
                  isOn={selectedLink.status === 'ON'}
                  flowLps={linkRes?.absFlowLps ?? 0}
                  addedHeadM={Math.max(0, -(linkRes?.headloss ?? 0))}
                  isDark={isDark}
                />
              ) : (
                <div
                  className={`rounded-xl border p-3 ${
                    isDark
                      ? 'border-white/10 bg-slate-950/50'
                      : 'border-slate-900/10 bg-slate-100/80'
                  }`}
                >
                  <div className="flex items-baseline justify-between">
                    <span className={`text-[10px] ${mutedText}`}>Kecepatan Aliran</span>
                    <span className="font-mono text-xs font-semibold tabular-nums">
                      {selectedLink.status}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
                    <span className="text-2xl font-bold text-cyan-400">
                      {(linkRes?.velocity ?? 0).toFixed(2)}
                    </span>
                    <span className={`text-xs ${mutedText}`}>m/s</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-700/40">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        (linkRes?.velocity ?? 0) > 2.5
                          ? 'bg-red-400'
                          : (linkRes?.velocity ?? 0) > 1.8
                            ? 'bg-amber-400'
                            : 'bg-cyan-400'
                      }`}
                      style={{
                        width: `${Math.min(100, ((linkRes?.velocity ?? 0) / 3.5) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className={`block text-[10px] ${mutedText}`}>Debit</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {(linkRes?.absFlowLps ?? 0).toFixed(2)} L/s
                      </span>
                    </div>
                    <div className="text-right">
                      <span className={`block text-[10px] ${mutedText}`}>Headloss</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {(linkRes?.headloss ?? 0).toFixed(2)} m
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                  <span className={`block text-[10px] ${mutedText}`}>Elevasi Ujung</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {elevA.toFixed(1)} → {elevB.toFixed(1)} m
                  </span>
                </div>
                <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                  <span className={`block text-[10px] ${mutedText}`}>Beda Tinggi (ΔZ)</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {elevB - elevA >= 0 ? '+' : ''}
                    {(elevB - elevA).toFixed(1)} m
                  </span>
                </div>
                {selectedLink.type === 'pipe' && (
                  <>
                    <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                      <span className={`block text-[10px] ${mutedText}`}>Diameter</span>
                      <span className="font-mono font-semibold tabular-nums">
                        Ø {selectedLink.diameter} mm
                      </span>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-1.5 ${dividerClass}`}>
                      <span className={`block text-[10px] ${mutedText}`}>Panjang</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {selectedLink.length} m
                      </span>
                    </div>
                  </>
                )}
              </div>

              <ReadOnlyMqttCard
                targetId={selectedLink.id}
                elementType={selectedLink.type}
                brokers={mqttBrokers}
                brokerStates={mqttBrokerStates}
                mappings={mqttMappings}
                hudTheme={hudTheme}
              />
            </>
          );
        })()}

        {view === 'inspector' && !selectedNode && !selectedLink && (
          <div className={`py-8 text-center text-xs ${mutedText}`}>
            Klik Tank, Junction, Pompa, atau Pipa pada peta untuk melihat telemetri visual.
          </div>
        )}

        {/* Asset List View */}
        {view === 'network' && (
          <div className="space-y-2.5">
            <div
              className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${dividerClass} ${
                isDark ? 'bg-slate-950/50' : 'bg-slate-100/80'
              }`}
            >
              <Search className={`h-3.5 w-3.5 shrink-0 ${mutedText}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari node, tank, pompa..."
                className="w-full bg-transparent text-xs focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <div className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                Node ({filteredNodes.length})
              </div>
              {filteredNodes.map((n) => {
                const r = simulation.nodes[n.id];
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      onSelect({ kind: 'node', id: n.id });
                      onFocusNodeOrLink({ kind: 'node', id: n.id });
                      onChangeView('inspector');
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${dividerClass} ${rowBg}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold">
                        <span>{n.id}</span>
                        {mqttStatusByTarget[n.id]?.bound && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              mqttStatusByTarget[n.id].active
                                ? 'hydro-mqtt-live-dot'
                                : 'hydro-mqtt-idle-dot'
                            }`}
                          />
                        )}
                      </div>
                      <div className={`truncate text-[10px] ${mutedText}`}>
                        {n.type} · Elev {(n.type === 'reservoir' ? n.head : n.elevation).toFixed(1)}m
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-cyan-400 tabular-nums">
                      {n.type === 'tank'
                        ? `${Math.round(computeTankVolumeSummary(n).fillPercent)}%`
                        : n.type === 'reservoir'
                          ? `${n.head} m`
                          : `${(r?.pressureBar ?? 0).toFixed(2)} b`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1 pt-1">
              <div className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                Pipa &amp; Pompa ({filteredLinks.length})
              </div>
              {filteredLinks.map((l) => {
                const lr = simulation.links[l.id];
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      onSelect({ kind: 'link', id: l.id });
                      onFocusNodeOrLink({ kind: 'link', id: l.id });
                      onChangeView('inspector');
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${dividerClass} ${rowBg}`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold">{l.id}</div>
                      <div className={`truncate text-[10px] ${mutedText}`}>
                        {l.startNode} → {l.endNode}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      {l.type === 'pump'
                        ? l.status
                        : `${(lr?.absFlowLps ?? 0).toFixed(1)} L/s`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Anomalies View */}
        {view === 'anomalies' && (
          <div className="space-y-2">
            {simulation.anomalies.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedText}`}>
                Seluruh node dan pipa berada dalam rentang operasi normal.
              </div>
            ) : (
              simulation.anomalies.map((anom) => (
                <button
                  key={anom.id}
                  type="button"
                  onClick={() => {
                    onSelect({ kind: anom.targetKind, id: anom.targetId });
                    onFocusNodeOrLink({ kind: anom.targetKind, id: anom.targetId });
                    onChangeView('inspector');
                  }}
                  className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                    anom.severity === 'critical'
                      ? isDark
                        ? 'border-red-500/35 bg-red-500/10 hover:bg-red-500/15'
                        : 'border-red-500/30 bg-red-50 hover:bg-red-100'
                      : isDark
                        ? 'border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/15'
                        : 'border-amber-500/30 bg-amber-50 hover:bg-amber-100'
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      anom.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold">{anom.targetId}</span>
                      <span className="font-mono text-[11px] font-semibold tabular-nums">
                        {anom.value.toFixed(2)} {anom.unit}
                      </span>
                    </div>
                    <p className={`mt-0.5 text-[11px] leading-snug ${mutedText}`}>
                      {anom.message}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
