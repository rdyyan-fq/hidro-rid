import {
  CircleDot,
  Database,
  Gauge,
  GitCommitHorizontal,
  Layers,
  Map as MapIcon,
  Maximize2,
  Moon,
  MousePointer2,
  Mountain,
  Waves,
} from 'lucide-react';
import type { BasemapStyle, EditorTool } from '../types/network';

interface EditorToolbarProps {
  activeTool: EditorTool;
  basemap: BasemapStyle;
  onSelectTool: (tool: EditorTool) => void;
  onCycleBasemap: () => void;
  onFitBounds: () => void;
}

const TOOL_ITEMS: {
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}[] = [
  { id: 'select', label: 'Pilih & Geser (Drag)', shortcut: 'V', icon: MousePointer2 },
  { id: 'add-junction', label: 'Tambah Junction', shortcut: 'J', icon: CircleDot },
  { id: 'add-tank', label: 'Tambah Tank', shortcut: 'T', icon: Database },
  { id: 'add-reservoir', label: 'Tambah Reservoir', shortcut: 'R', icon: Waves },
  { id: 'add-pipe', label: 'Gambar Pipa Ikuti Jalan (Vertices)', shortcut: 'P', icon: GitCommitHorizontal },
  { id: 'add-pump', label: 'Pasang Pompa (2 Node)', shortcut: 'M', icon: Gauge },
];

export default function EditorToolbar({
  activeTool,
  basemap,
  onSelectTool,
  onCycleBasemap,
  onFitBounds,
}: EditorToolbarProps) {
  const nextLabel =
    basemap === 'osm'
      ? 'Ganti ke Satelit (Esri)'
      : basemap === 'satellite'
        ? 'Ganti ke Dark Mode'
        : basemap === 'dark'
          ? 'Ganti ke Topografi (OpenTopoMap)'
          : 'Ganti ke Street Map (OSM)';

  return (
    <aside
      aria-label="Alat Gambar Jaringan"
      className="z-20 flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-800 bg-[#0B111D] py-3"
    >
      <div className="flex flex-col items-center gap-1.5">
        {TOOL_ITEMS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              title={`${tool.label} (${tool.shortcut})`}
              aria-label={tool.label}
              aria-pressed={isActive}
              className={`group relative flex h-10 w-10 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                isActive
                  ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} />
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1.5 border-t border-slate-800 pt-3">
        <button
          type="button"
          onClick={onFitBounds}
          title="Paskan tampilan ke seluruh jaringan"
          aria-label="Paskan tampilan peta"
          className="flex h-10 w-10 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <Maximize2 className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>

        <button
          type="button"
          onClick={onCycleBasemap}
          title={nextLabel}
          aria-label={nextLabel}
          className="flex h-10 w-10 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          {basemap === 'osm' ? (
            <MapIcon className="h-[18px] w-[18px] text-cyan-400" strokeWidth={1.8} />
          ) : basemap === 'satellite' ? (
            <Layers className="h-[18px] w-[18px] text-emerald-400" strokeWidth={1.8} />
          ) : basemap === 'dark' ? (
            <Moon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          ) : (
            <Mountain className="h-[18px] w-[18px] text-amber-400" strokeWidth={1.8} />
          )}
        </button>
      </div>
    </aside>
  );
}
