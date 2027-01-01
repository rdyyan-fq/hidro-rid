import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Droplets,
  Gauge,
  ShieldCheck,
} from 'lucide-react';
import type {
  HydraulicNetwork,
  SimulationResult,
  TankNode,
} from '../types/network';
import { computeTankVolumeSummary } from '../utils/tank';
import type { HudTheme } from './DashboardHudHeader';

interface DashboardKpiDockProps {
  network: HydraulicNetwork;
  simulation: SimulationResult;
  demandHistory: number[];
  hudTheme: HudTheme;
  dummyActive: boolean;
  onToggleDummy: () => void;
  onOpenAnomalies: () => void;
  onOpenNetworkList: () => void;
}

function Sparkline({
  values,
  isDark,
}: {
  values: number[];
  isDark: boolean;
}) {
  const safeVals = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const min = Math.min(...safeVals);
  const max = Math.max(...safeVals);
  const span = Math.max(0.5, max - min);
  const w = 112;
  const h = 30;
  const padY = 3;

  const points = safeVals.map((v, i) => {
    const x = (i / Math.max(1, safeVals.length - 1)) * w;
    const y = padY + (1 - (v - min) / span) * (h - padY * 2);
    return { x, y };
  });

  const lineD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${w} ${h} L 0 ${h} Z`;
  const lastPt = points[points.length - 1];
  const stroke = isDark ? '#22d3ee' : '#0284c7';

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-7 w-28 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="kpi-demand-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaD} fill="url(#kpi-demand-grad)" />
      <path
        d={lineD}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={lastPt.x}
        cy={lastPt.y}
        r="2.6"
        fill={stroke}
      />
    </svg>
  );
}

export default function DashboardKpiDock({
  network,
  simulation,
  demandHistory,
  hudTheme,
  dummyActive,
  onToggleDummy,
  onOpenAnomalies,
  onOpenNetworkList,
}: DashboardKpiDockProps) {
  const [collapsed, setCollapsed] = useState(false);

  const isDark = hudTheme === 'dark';
  const glassClass = isDark
    ? 'bg-slate-900/75 text-slate-100 border-white/10 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.8)]'
    : 'bg-white/84 text-slate-900 border-slate-900/12 shadow-[0_14px_34px_-12px_rgba(15,23,42,0.24)]';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const dividerClass = isDark ? 'border-white/10' : 'border-slate-900/10';
  const cardHover = isDark ? 'hover:bg-white/5' : 'hover:bg-slate-900/5';

  const stats = useMemo(() => {
    const pumps = network.links.filter((l) => l.type === 'pump');
    const pumpsOn = pumps.filter((p) => p.status === 'ON').length;
    const tanks = network.nodes.filter((n): n is TankNode => n.type === 'tank');
    const avgTankPct =
      tanks.length > 0
        ? tanks.reduce((acc, t) => acc + computeTankVolumeSummary(t).fillPercent, 0) /
          tanks.length
        : 0;

    const junctionResults = network.nodes
      .filter((n) => n.type === 'junction')
      .map((n) => simulation.nodes[n.id])
      .filter((r) => r && r.connected && Number.isFinite(r.pressureBar));

    const avgPressure =
      junctionResults.length > 0
        ? junctionResults.reduce((acc, r) => acc + r.pressureBar, 0) /
          junctionResults.length
        : null;

    const minP = simulation.summary.minPressureBar;
    const maxP = simulation.summary.maxPressureBar;

    const criticalCount = simulation.anomalies.filter(
      (a) => a.severity === 'critical'
    ).length;
    const warningCount = simulation.anomalies.filter(
      (a) => a.severity === 'warning'
    ).length;

    return {
      pumpCount: pumps.length,
      pumpsOn,
      tankCount: tanks.length,
      avgTankPct,
      avgPressure,
      minP,
      maxP,
      criticalCount,
      warningCount,
      totalAnomalies: simulation.anomalies.length,
    };
  }, [network, simulation]);

  const stopMapEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  if (collapsed) {
    return (
      <div
        onClick={stopMapEvent}
        onMouseDown={stopMapEvent}
        onDoubleClick={stopMapEvent}
        className={`fixed bottom-4 left-1/2 z-[560] flex -translate-x-1/2 items-center gap-3 rounded-full border px-4 py-2 backdrop-blur-md transition-all ${glassClass}`}
      >
        <div className="flex items-center gap-2 text-xs">
          <Droplets className={`h-3.5 w-3.5 ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`} />
          <span className="font-mono font-semibold tabular-nums">
            {simulation.summary.totalDemandLps.toFixed(1)} L/s
          </span>
        </div>
        <span className={`h-3.5 w-px ${isDark ? 'bg-white/15' : 'bg-slate-900/15'}`} />
        <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums">
          <Gauge className={`h-3.5 w-3.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
          <span>
            {stats.minP !== null ? stats.minP.toFixed(1) : '—'}–{stats.maxP !== null ? stats.maxP.toFixed(1) : '—'} bar
          </span>
        </div>
        {stats.totalAnomalies > 0 && (
          <>
            <span className={`h-3.5 w-px ${isDark ? 'bg-white/15' : 'bg-slate-900/15'}`} />
            <button
              type="button"
              onClick={onOpenAnomalies}
              className={`hydro-alert-blink flex items-center gap-1 text-xs font-semibold ${
                stats.criticalCount > 0 ? 'text-red-400' : 'text-amber-400'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{stats.totalAnomalies} Anomali</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Tampilkan kartu KPI"
          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${cardHover}`}
        >
          <span>KPI</span>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  // Color bar position for pressure range (0..6 bar scale)
  const scaleMax = 6;
  const minPct =
    stats.minP !== null ? Math.max(0, Math.min(100, (stats.minP / scaleMax) * 100)) : 0;
  const maxPct =
    stats.maxP !== null ? Math.max(minPct + 4, Math.min(100, (stats.maxP / scaleMax) * 100)) : 0;
  const avgPct =
    stats.avgPressure !== null
      ? Math.max(0, Math.min(100, (stats.avgPressure / scaleMax) * 100))
      : null;

  return (
    <section
      aria-label="Ringkasan KPI Jaringan"
      onClick={stopMapEvent}
      onMouseDown={stopMapEvent}
      onDoubleClick={stopMapEvent}
      onWheel={stopMapEvent}
      className={`fixed bottom-4 left-1/2 z-[560] w-[calc(100%-1.5rem)] max-w-[1040px] -translate-x-1/2 overflow-hidden rounded-2xl border backdrop-blur-md transition-colors duration-200 ${glassClass}`}
    >
      {/* Top thin control row */}
      <div className={`flex items-center justify-between gap-2 border-b px-4 py-1.5 text-[11px] ${dividerClass}`}>
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-wide">Ringkasan Runtime</span>
          <span className={mutedText}>·</span>
          <span className={`truncate max-w-[200px] sm:max-w-none ${mutedText}`}>
            {network.name}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleDummy}
            className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors ${
              dummyActive
                ? 'bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40'
                : `${mutedText} ${cardHover}`
            }`}
          >
            <Activity className="h-3 w-3" />
            <span>{dummyActive ? 'Stop Dummy' : 'Simulasi Sensor'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenNetworkList}
            className={`whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors ${mutedText} ${cardHover}`}
          >
            Daftar Aset
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Sembunyikan / perkecil kartu KPI"
            aria-label="Perkecil kartu KPI"
            className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors ${mutedText} ${cardHover}`}
          >
            <span className="hidden sm:inline">Tutup</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4 Modern KPI Columns */}
      <div className={`grid grid-cols-2 divide-y lg:grid-cols-4 lg:divide-x lg:divide-y-0 ${dividerClass}`}>
        {/* 1. Total Demand + Sparkline */}
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <div className={`text-[11px] font-medium ${mutedText}`}>Total Demand</div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-xl font-bold tracking-tight">
                {simulation.summary.totalDemandLps.toFixed(1)}
              </span>
              <span className={`text-[11px] ${mutedText}`}>L/s</span>
            </div>
            <div className={`mt-0.5 text-[10px] font-mono tabular-nums ${mutedText}`}>
              Suplai {simulation.summary.totalSupplyLps.toFixed(1)} L/s
            </div>
          </div>
          <Sparkline values={demandHistory} isDark={isDark} />
        </div>

        {/* 2. Tekanan Sistem (Min / Avg / Max) + Color Range Bar */}
        <div className="px-4 py-3">
          <div className="flex items-center justify-between">
            <span className={`text-[11px] font-medium ${mutedText}`}>Tekanan Sistem</span>
            <span className={`font-mono text-[10px] tabular-nums ${mutedText}`}>
              Avg {stats.avgPressure !== null ? stats.avgPressure.toFixed(2) : '—'} bar
            </span>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-xl font-bold tracking-tight">
              {stats.minP !== null ? stats.minP.toFixed(2) : '—'}
            </span>
            <span className={`text-xs ${mutedText}`}>–</span>
            <span className="text-xl font-bold tracking-tight">
              {stats.maxP !== null ? stats.maxP.toFixed(2) : '—'}
            </span>
            <span className={`text-[11px] ${mutedText}`}>bar</span>
          </div>
          {/* Color zone gradient bar */}
          <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-gradient-to-r from-red-500/75 via-emerald-500/80 to-indigo-500/80">
            {/* Active range dim mask outside [min, max] */}
            <div
              className="absolute inset-y-0 left-0 bg-slate-950/60"
              style={{ width: `${minPct}%` }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-slate-950/60"
              style={{ width: `${Math.max(0, 100 - maxPct)}%` }}
            />
            {avgPct !== null && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white shadow"
                style={{ left: `${avgPct}%` }}
              />
            )}
          </div>
        </div>

        {/* 3. Status Aset (Pompa ON/OFF & Tank Aktif) */}
        <button
          type="button"
          onClick={onOpenNetworkList}
          className={`flex flex-col justify-between px-4 py-3 text-left transition-colors ${cardHover}`}
        >
          <div className={`text-[11px] font-medium ${mutedText}`}>Status Aset</div>
          <div className="mt-1 flex items-center gap-4">
            <div>
              <div className="font-mono text-lg font-bold tabular-nums">
                <span className={stats.pumpsOn > 0 ? (isDark ? 'text-cyan-300' : 'text-cyan-700') : ''}>
                  {stats.pumpsOn}
                </span>
                <span className={`text-xs font-normal ${mutedText}`}>/{stats.pumpCount}</span>
              </div>
              <div className={`text-[10px] ${mutedText}`}>Pompa ON</div>
            </div>
            <div className={`h-7 w-px ${isDark ? 'bg-white/10' : 'bg-slate-900/10'}`} />
            <div>
              <div className="font-mono text-lg font-bold tabular-nums">
                {stats.tankCount}
                <span className={`ml-1 text-xs font-medium ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                  {Math.round(stats.avgTankPct)}%
                </span>
              </div>
              <div className={`text-[10px] ${mutedText}`}>Bak / Tank Aktif</div>
            </div>
          </div>
        </button>

        {/* 4. Status Peringatan */}
        <button
          type="button"
          onClick={onOpenAnomalies}
          className={`flex flex-col justify-between px-4 py-3 text-left transition-colors ${cardHover}`}
        >
          <div className={`text-[11px] font-medium ${mutedText}`}>Status Peringatan</div>
          {stats.totalAnomalies === 0 ? (
            <div className="mt-1 flex items-center gap-2">
              <ShieldCheck className={`h-5 w-5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
              <div>
                <div className={`text-sm font-bold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                  Sistem Normal
                </div>
                <div className={`text-[10px] ${mutedText}`}>Tidak ada anomali aktif</div>
              </div>
            </div>
          ) : (
            <div className="mt-1 flex items-center gap-2.5">
              <span
                className={`hydro-alert-blink flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  stats.criticalCount > 0
                    ? 'bg-red-500/20 text-red-400 ring-1 ring-red-500/40'
                    : 'bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40'
                }`}
              >
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    stats.criticalCount > 0
                      ? isDark
                        ? 'text-red-300'
                        : 'text-red-600'
                      : isDark
                        ? 'text-amber-300'
                        : 'text-amber-700'
                  }`}
                >
                  {stats.totalAnomalies} Peringatan
                </div>
                <div className={`truncate text-[10px] ${mutedText}`}>
                  {stats.criticalCount > 0 ? `${stats.criticalCount} kritis` : ''}
                  {stats.criticalCount > 0 && stats.warningCount > 0 ? ' · ' : ''}
                  {stats.warningCount > 0 ? `${stats.warningCount} waspada` : ''}
                </div>
              </div>
            </div>
          )}
        </button>
      </div>
    </section>
  );
}
