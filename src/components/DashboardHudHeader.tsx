import { useEffect, useState } from 'react';
import {
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  Sun,
} from 'lucide-react';
import type { AppMode } from '../types/network';

export type HudTheme = 'dark' | 'light';

interface DashboardHudHeaderProps {
  hudTheme: HudTheme;
  appMode: AppMode;
  connectedBrokerCount: number;
  totalBrokerCount: number;
  connectingBrokerCount: number;
  dummyActive: boolean;
  onToggleHudTheme: () => void;
  onSwitchMode: (mode: AppMode) => void;
  onOpenMqttHint: () => void;
  embedded?: boolean;
}

export default function DashboardHudHeader({
  hudTheme,
  appMode,
  connectedBrokerCount,
  totalBrokerCount,
  connectingBrokerCount,
  dummyActive,
  onToggleHudTheme,
  onSwitchMode,
  onOpenMqttHint,
  embedded = false,
}: DashboardHudHeaderProps) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  );
  const [isFullscreen, setIsFullscreen] = useState(
    () => Boolean(document.fullscreenElement)
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback silently when browser/iframe blocks fullscreen API
    }
  };

  const isDark = hudTheme === 'dark';
  const glassClass = isDark
    ? 'bg-slate-900/78 text-slate-100 border-white/10 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.75)]'
    : 'bg-white/85 text-slate-900 border-slate-900/12 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.22)]';
  const dividerClass = isDark ? 'bg-white/10' : 'bg-slate-900/12';

  const isLive = connectedBrokerCount > 0 || dummyActive;
  const mqttLabel =
    connectedBrokerCount > 0
      ? `MQTT ${connectedBrokerCount}/${totalBrokerCount}`
      : dummyActive
        ? 'Dummy Live'
        : connectingBrokerCount > 0
          ? 'Connecting'
          : 'MQTT Off';

  const mqttDotClass =
    connectedBrokerCount > 0
      ? 'hydro-mqtt-live-dot'
      : dummyActive
        ? 'bg-amber-400 animate-pulse'
        : connectingBrokerCount > 0
          ? 'bg-cyan-400 animate-pulse'
          : isDark
            ? 'bg-slate-500'
            : 'bg-slate-400';

  return (
    <header
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`${
        embedded
          ? 'pointer-events-auto h-11'
          : 'fixed top-4 left-1/2 z-[620] h-11 -translate-x-1/2'
      } flex shrink-0 items-center gap-2.5 rounded-full border px-3.5 backdrop-blur-md transition-colors duration-200 ${glassClass}`}
    >
      {/* Brand Wordmark */}
      <span className="pl-1.5 text-sm font-bold tracking-tight whitespace-nowrap shrink-0">
        HydroTwin
      </span>

      <span className={`h-4 w-px shrink-0 ${dividerClass}`} />

      {/* Live MQTT Telemetry Status */}
      <button
        type="button"
        onClick={onOpenMqttHint}
        title="Status koneksi MQTT (kelola broker di Mode Edit)"
        className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium transition-colors ${
          isLive
            ? isDark
              ? 'text-emerald-300 hover:bg-white/5'
              : 'text-emerald-700 hover:bg-slate-900/5'
            : isDark
              ? 'text-slate-300 hover:bg-white/5'
              : 'text-slate-600 hover:bg-slate-900/5'
        }`}
      >
        <span className={`h-2 w-2 rounded-full shrink-0 ${mqttDotClass}`} />
        <span className="hidden sm:inline">{mqttLabel}</span>
      </button>

      <span className={`hidden h-4 w-px shrink-0 md:inline-block ${dividerClass}`} />

      {/* Realtime Clock */}
      <span
        className={`hidden font-mono text-xs tabular-nums whitespace-nowrap shrink-0 md:inline ${
          isDark ? 'text-slate-300' : 'text-slate-600'
        }`}
      >
        {clock}
      </span>

      <span className={`h-4 w-px shrink-0 ${dividerClass}`} />

      {/* Segmented Dashboard | Edit Mode Switch */}
      <div
        role="group"
        aria-label="Pilih mode aplikasi"
        className={`inline-flex items-center rounded-full border p-0.5 shrink-0 ${
          isDark
            ? 'border-white/10 bg-slate-950/60'
            : 'border-slate-900/10 bg-slate-200/70'
        }`}
      >
        <button
          type="button"
          onClick={() => onSwitchMode('dashboard')}
          aria-pressed={appMode === 'dashboard'}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
            appMode === 'dashboard'
              ? isDark
                ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                : 'bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-600/25'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Lock className="h-3 w-3 shrink-0" />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          onClick={() => onSwitchMode('edit')}
          aria-pressed={appMode === 'edit'}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
            appMode === 'edit'
              ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/50'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Pencil className="h-3 w-3 shrink-0" />
          <span>Edit Mode</span>
        </button>
      </div>

      {/* Quick Theme Contrast Toggle */}
      <button
        type="button"
        onClick={onToggleHudTheme}
        title={isDark ? 'Ganti tampilan kartu ke terang' : 'Ganti tampilan kartu ke gelap'}
        aria-label={isDark ? 'Mode kartu terang' : 'Mode kartu gelap'}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
          isDark
            ? 'text-slate-300 hover:bg-white/10 hover:text-amber-300'
            : 'text-slate-600 hover:bg-slate-900/8 hover:text-slate-900'
        }`}
      >
        {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>

      {/* Fullscreen Toggle */}
      <button
        type="button"
        onClick={handleToggleFullscreen}
        title={isFullscreen ? 'Keluar Fullscreen' : 'Layar Penuh (Fullscreen)'}
        aria-label={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
          isDark
            ? 'text-slate-300 hover:bg-white/10 hover:text-cyan-300'
            : 'text-slate-600 hover:bg-slate-900/8 hover:text-cyan-700'
        }`}
      >
        {isFullscreen ? (
          <Minimize2 className="h-3.5 w-3.5" />
        ) : (
          <Maximize2 className="h-3.5 w-3.5" />
        )}
      </button>
    </header>
  );
}
