import { useMemo } from 'react';
import type { JunctionPressurePoint } from '../types/network';

interface JunctionPressureTrendChartProps {
  history: JunctionPressurePoint[];
  minPressureBar: number;
  currentSimBar: number;
  currentSensorBar?: number;
  isDark: boolean;
}

export default function JunctionPressureTrendChart({
  history,
  minPressureBar,
  currentSimBar,
  currentSensorBar,
  isDark,
}: JunctionPressureTrendChartProps) {
  const safeMin = Number.isFinite(minPressureBar) ? Math.max(0, minPressureBar) : 0.2;

  const series = useMemo(() => {
    const pts: JunctionPressurePoint[] =
      history.length > 0
        ? history
        : [
            {
              timestamp: Date.now(),
              simBar: currentSimBar,
              ...(currentSensorBar !== undefined ? { sensorBar: currentSensorBar } : {}),
            },
          ];

    const hasSensor =
      currentSensorBar !== undefined || pts.some((p) => p.sensorBar !== undefined);

    const allVals: number[] = [safeMin];
    for (const p of pts) {
      if (Number.isFinite(p.simBar)) allVals.push(p.simBar);
      if (p.sensorBar !== undefined && Number.isFinite(p.sensorBar)) {
        allVals.push(p.sensorBar);
      }
    }

    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const span = Math.max(0.4, rawMax - rawMin);
    const yMin = Math.min(rawMin - span * 0.14, safeMin - 0.1);
    const yMax = Math.max(rawMax + span * 0.16, safeMin + 0.25);

    const width = 296;
    const height = 104;
    const padL = 32;
    const padR = 8;
    const padT = 10;
    const padB = 18;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const toY = (val: number) => {
      const clamped = Math.max(yMin, Math.min(yMax, val));
      const ratio = (clamped - yMin) / Math.max(0.0001, yMax - yMin);
      return padT + (1 - ratio) * plotH;
    };

    const toX = (idx: number, total: number) => {
      if (total <= 1) return padL + plotW;
      return padL + (idx / (total - 1)) * plotW;
    };

    // Duplicate single point horizontally so user sees a crisp trend line right away
    const simCoords =
      pts.length === 1
        ? [
            { x: padL, y: toY(pts[0].simBar), v: pts[0].simBar },
            { x: padL + plotW, y: toY(pts[0].simBar), v: pts[0].simBar },
          ]
        : pts.map((p, i) => ({ x: toX(i, pts.length), y: toY(p.simBar), v: p.simBar }));

    const simPath = simCoords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const simArea = `${simPath} L ${simCoords[simCoords.length - 1].x.toFixed(1)} ${(
      padT + plotH
    ).toFixed(1)} L ${simCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const sensorEntries: { x: number; y: number; v: number }[] = [];
    if (hasSensor) {
      if (pts.length === 1 && pts[0].sensorBar !== undefined) {
        const yVal = toY(pts[0].sensorBar);
        sensorEntries.push(
          { x: padL, y: yVal, v: pts[0].sensorBar },
          { x: padL + plotW, y: yVal, v: pts[0].sensorBar }
        );
      } else {
        pts.forEach((p, i) => {
          if (p.sensorBar !== undefined && Number.isFinite(p.sensorBar)) {
            sensorEntries.push({
              x: toX(i, pts.length),
              y: toY(p.sensorBar),
              v: p.sensorBar,
            });
          }
        });
      }
    }

    const sensorPath =
      sensorEntries.length > 0
        ? sensorEntries
            .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
            .join(' ')
        : '';

    const thresholdY = toY(safeMin);
    const lastSim = simCoords[simCoords.length - 1];
    const lastSensor =
      sensorEntries.length > 0 ? sensorEntries[sensorEntries.length - 1] : null;

    const firstTime = pts[0]?.timestamp;
    const lastTime = pts[pts.length - 1]?.timestamp;

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      yMin,
      yMax,
      thresholdY,
      simPath,
      simArea,
      sensorPath,
      hasSensor,
      lastSim,
      lastSensor,
      count: pts.length,
      firstTime,
      lastTime,
    };
  }, [history, currentSimBar, currentSensorBar, safeMin]);

  const formatClock = (ts?: number) => {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  };

  const simColor = isDark ? '#22d3ee' : '#0284c7';
  const sensorColor = isDark ? '#fbbf24' : '#d97706';
  const gridStroke = isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.1)';
  const axisText = isDark ? '#94a3b8' : '#64748b';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const isSimBelowMin = currentSimBar < safeMin;
  const isSensorBelowMin = currentSensorBar !== undefined && currentSensorBar < safeMin;

  return (
    <div
      className={`rounded-xl border p-2.5 ${
        isDark
          ? 'border-white/10 bg-slate-950/55'
          : 'border-slate-900/10 bg-slate-100/80'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className={`text-[10px] font-semibold tracking-wide uppercase ${mutedText}`}>
          Tren Tekanan Realtime
        </span>
        <span className={`font-mono text-[10px] tabular-nums ${mutedText}`}>
          {series.count}/30 titik
        </span>
      </div>

      <svg
        viewBox={`0 0 ${series.width} ${series.height}`}
        className="h-[104px] w-full overflow-visible"
        role="img"
        aria-label="Grafik tren tekanan junction"
      >
        <defs>
          <linearGradient id="junc-sim-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={simColor} stopOpacity={isDark ? 0.28 : 0.2} />
            <stop offset="100%" stopColor={simColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal grid lines */}
        <line
          x1={series.padL}
          y1={series.padT}
          x2={series.width - series.padR}
          y2={series.padT}
          stroke={gridStroke}
          strokeWidth="1"
        />
        <line
          x1={series.padL}
          y1={series.padT + series.plotH / 2}
          x2={series.width - series.padR}
          y2={series.padT + series.plotH / 2}
          stroke={gridStroke}
          strokeWidth="1"
        />
        <line
          x1={series.padL}
          y1={series.padT + series.plotH}
          x2={series.width - series.padR}
          y2={series.padT + series.plotH}
          stroke={gridStroke}
          strokeWidth="1"
        />

        {/* Y-axis scale labels */}
        <text
          x={series.padL - 4}
          y={series.padT + 3}
          textAnchor="end"
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fill={axisText}
        >
          {series.yMax.toFixed(1)}
        </text>
        <text
          x={series.padL - 4}
          y={series.padT + series.plotH + 3}
          textAnchor="end"
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fill={axisText}
        >
          {series.yMin.toFixed(1)}
        </text>

        {/* Minimum pressure dashed red threshold line */}
        <line
          x1={series.padL}
          y1={series.thresholdY}
          x2={series.width - series.padR}
          y2={series.thresholdY}
          stroke="#ef4444"
          strokeWidth="1.25"
          strokeDasharray="4 3"
        />
        <text
          x={series.padL + 3}
          y={Math.max(series.padT + 8, series.thresholdY - 3)}
          fontSize="8"
          fontWeight="600"
          fontFamily="var(--font-mono)"
          fill={isDark ? '#fca5a5' : '#dc2626'}
        >
          Min {safeMin.toFixed(2)} bar
        </text>

        {/* Simulated pressure area & line */}
        <path d={series.simArea} fill="url(#junc-sim-area)" />
        <path
          d={series.simPath}
          fill="none"
          stroke={simColor}
          strokeWidth="1.9"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* MQTT Sensor pressure line */}
        {series.sensorPath && (
          <path
            d={series.sensorPath}
            fill="none"
            stroke={sensorColor}
            strokeWidth="1.9"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Latest point indicators */}
        {series.lastSim && (
          <circle
            cx={series.lastSim.x}
            cy={series.lastSim.y}
            r="3.2"
            fill={isSimBelowMin ? '#ef4444' : simColor}
            stroke={isDark ? '#020617' : '#ffffff'}
            strokeWidth="1.2"
          />
        )}
        {series.lastSensor && (
          <circle
            cx={series.lastSensor.x}
            cy={series.lastSensor.y}
            r="3.2"
            fill={isSensorBelowMin ? '#ef4444' : sensorColor}
            stroke={isDark ? '#020617' : '#ffffff'}
            strokeWidth="1.2"
          />
        )}

        {/* Time axis labels */}
        <text
          x={series.padL}
          y={series.height - 3}
          fontSize="8"
          fontFamily="var(--font-mono)"
          fill={axisText}
        >
          {formatClock(series.firstTime)}
        </text>
        <text
          x={series.width - series.padR}
          y={series.height - 3}
          textAnchor="end"
          fontSize="8"
          fontFamily="var(--font-mono)"
          fill={axisText}
        >
          {formatClock(series.lastTime)}
        </text>
      </svg>

      {/* Legend */}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: simColor }}
          />
          <span className={mutedText}>Simulasi</span>
          <span className="font-mono font-semibold tabular-nums">
            {currentSimBar.toFixed(2)}
          </span>
        </span>
        {series.hasSensor && (
          <span className="inline-flex items-center gap-1">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: sensorColor }}
            />
            <span className={mutedText}>Sensor</span>
            <span className="font-mono font-semibold tabular-nums">
              {currentSensorBar !== undefined ? currentSensorBar.toFixed(2) : '—'}
            </span>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-0 w-3 border-t border-dashed border-red-500" />
          <span className={isDark ? 'text-red-300' : 'text-red-600'}>
            Min {safeMin.toFixed(2)} bar
          </span>
        </span>
      </div>
    </div>
  );
}
