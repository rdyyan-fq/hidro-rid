import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { HydraulicAnomaly } from '../types/network';
import type { HudTheme } from './DashboardHudHeader';
import type { SelectionTarget } from './NetworkMap';

export interface AlarmDrawerItem extends HydraulicAnomaly {
  triggeredAt: number;
}

interface AlarmPanelDrawerProps {
  open: boolean;
  alarms: AlarmDrawerItem[];
  hudTheme: HudTheme;
  onSelectAlarm: (target: SelectionTarget) => void;
  onClose: () => void;
}

type AlarmFilter = 'all' | 'pressure' | 'other';

function formatAlarmTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function getAlarmTypeLabel(kind: HydraulicAnomaly['kind']): string {
  switch (kind) {
    case 'low_pressure':
      return 'LOW PRESSURE';
    case 'negative_pressure':
      return 'TEKANAN NEGATIF';
    case 'sensor_mismatch':
      return 'SELISIH SENSOR';
    case 'disconnected':
      return 'TERISOLASI';
    case 'high_velocity':
      return 'KECEPATAN TINGGI';
    default:
      return 'ANOMALI';
  }
}

export default function AlarmPanelDrawer({
  open,
  alarms,
  hudTheme,
  onSelectAlarm,
  onClose,
}: AlarmPanelDrawerProps) {
  const [filter, setFilter] = useState<AlarmFilter>('all');
  const isDark = hudTheme === 'dark';

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let pressure = 0;
    for (const a of alarms) {
      if (a.severity === 'critical') critical++;
      else warning++;
      if (a.kind === 'low_pressure' || a.kind === 'negative_pressure') pressure++;
    }
    return { critical, warning, pressure, other: alarms.length - pressure };
  }, [alarms]);

  const filteredAlarms = useMemo(() => {
    if (filter === 'pressure') {
      return alarms.filter(
        (a) => a.kind === 'low_pressure' || a.kind === 'negative_pressure'
      );
    }
    if (filter === 'other') {
      return alarms.filter(
        (a) => a.kind !== 'low_pressure' && a.kind !== 'negative_pressure'
      );
    }
    return alarms;
  }, [alarms, filter]);

  if (!open) return null;

  const stopMapEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const glassClass = isDark
    ? 'border-white/12 bg-slate-900/86 text-slate-100 shadow-2xl shadow-black/50'
    : 'border-slate-900/12 bg-white/92 text-slate-900 shadow-2xl shadow-slate-900/15';

  const dividerClass = isDark ? 'border-white/10' : 'border-slate-900/10';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const hoverRow = isDark ? 'hover:bg-white/6' : 'hover:bg-slate-900/5';

  return (
    <aside
      aria-label="Panel Daftar Alarm"
      onClick={stopMapEvent}
      onMouseDown={stopMapEvent}
      onDoubleClick={stopMapEvent}
      onWheel={stopMapEvent}
      className={`fixed top-32 lg:top-[4.5rem] left-4 z-[590] flex max-h-[calc(100vh-12rem)] w-[356px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border backdrop-blur-md transition-all ${glassClass}`}
    >
      {/* Header */}
      <div className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${dividerClass}`}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
              alarms.length === 0
                ? isDark
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-emerald-500/15 text-emerald-600'
                : counts.critical > 0
                  ? 'bg-red-500/20 text-red-400'
                  : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            {alarms.length === 0 ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold tracking-tight">Daftar Alarm</h2>
            <p className={`text-[10px] ${mutedText}`}>
              {alarms.length === 0
                ? 'Semua tekanan dalam batas aman'
                : `${counts.critical} kritis · ${counts.warning} waspada · klik baris untuk zoom`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup panel alarm"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${mutedText} ${hoverRow}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Tabs */}
      {alarms.length > 0 && (
        <div className={`flex items-center gap-1 border-b px-3 py-2 text-[11px] ${dividerClass}`}>
          {(
            [
              { id: 'all', label: `Semua (${alarms.length})` },
              { id: 'pressure', label: `Tekanan (${counts.pressure})` },
              { id: 'other', label: `Lainnya (${counts.other})` },
            ] as { id: AlarmFilter; label: string }[]
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  active
                    ? isDark
                      ? 'bg-white/12 text-white'
                      : 'bg-slate-900 text-white'
                    : `${mutedText} ${hoverRow}`
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Alarm List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {filteredAlarms.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
            <ShieldCheck
              className={`mb-2 h-8 w-8 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}
            />
            <div className="text-xs font-semibold">Tidak Ada Alarm Aktif</div>
            <p className={`mt-1 text-[11px] ${mutedText}`}>
              Seluruh junction memenuhi batas tekanan minimum yang ditentukan.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {filteredAlarms.map((alarm) => {
              const isCritical = alarm.severity === 'critical';
              const isMqtt = alarm.source === 'MQTT';
              const hasThreshold = alarm.thresholdBar !== undefined;

              return (
                <button
                  key={alarm.id}
                  type="button"
                  onClick={() =>
                    onSelectAlarm({
                      kind: alarm.targetKind,
                      id: alarm.targetId,
                    })
                  }
                  className={`group flex w-full flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    isDark
                      ? isCritical
                        ? 'border-red-500/30 bg-red-500/8 hover:bg-red-500/14'
                        : 'border-amber-500/25 bg-amber-500/8 hover:bg-amber-500/14'
                      : isCritical
                        ? 'border-red-500/30 bg-red-50 hover:bg-red-100/80'
                        : 'border-amber-500/30 bg-amber-50 hover:bg-amber-100/80'
                  }`}
                >
                  {/* Top Row: ID Junction + Type + Trigger Time */}
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isCritical ? 'bg-red-500' : 'bg-amber-400'
                        }`}
                      />
                      <span className="font-mono text-xs font-bold">
                        {alarm.targetId}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wide uppercase ${
                          isCritical
                            ? isDark
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-red-200/80 text-red-800'
                            : isDark
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-amber-200/80 text-amber-900'
                        }`}
                      >
                        {getAlarmTypeLabel(alarm.kind)}
                      </span>
                    </div>
                    <span className={`shrink-0 font-mono text-[10px] tabular-nums ${mutedText}`}>
                      {formatAlarmTime(alarm.triggeredAt)}
                    </span>
                  </div>

                  {/* Bottom Row: Current vs Min Threshold + Source + Zoom Icon */}
                  <div className="flex w-full items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <span
                        className={`font-semibold ${
                          isCritical
                            ? isDark
                              ? 'text-red-300'
                              : 'text-red-700'
                            : isDark
                              ? 'text-amber-300'
                              : 'text-amber-800'
                        }`}
                      >
                        {alarm.value.toFixed(2)} {alarm.unit}
                      </span>
                      {hasThreshold && (
                        <span className={`text-[10px] ${mutedText}`}>
                          / min {alarm.thresholdBar!.toFixed(2)} bar
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          isMqtt
                            ? isDark
                              ? 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300'
                              : 'border-cyan-600/30 bg-cyan-100 text-cyan-800'
                            : isDark
                              ? 'border-white/15 bg-white/8 text-slate-300'
                              : 'border-slate-900/15 bg-slate-200/80 text-slate-700'
                        }`}
                      >
                        {alarm.source ?? 'Simulasi'}
                      </span>
                      <Crosshair
                        className={`h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100 ${
                          isDark ? 'text-cyan-300' : 'text-cyan-700'
                        }`}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
