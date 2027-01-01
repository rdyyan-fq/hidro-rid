import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Crosshair,
  Lock,
  PanelRightClose,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AppMode,
  HydraulicLink,
  HydraulicNetwork,
  HydraulicNode,
  MqttBrokerProfile,
  MqttConnectionState,
  MqttMappingType,
  MqttTargetIndicator,
  MqttTopicMapping,
  SimulationResult,
  TankNode,
} from '../types/network';
import type { SelectionTarget } from './NetworkMap';
import MqttBindingSection from './MqttBindingSection';
import ReadOnlyMqttCard from './ReadOnlyMqttCard';
import { haversinePolylineLengthMeters } from '../utils/geo';
import {
  computeTankVolumeSummary,
  convertTankGeometryPatch,
  formatVolumeM3,
  getTankDimensions,
  getTankGeometryBadgeText,
  TANK_GEOMETRY_OPTIONS,
} from '../utils/tank';
import type { TankGeometryType } from '../types/network';

export type InspectorTab = 'properties' | 'network' | 'anomalies';

interface InspectorSidebarProps {
  network: HydraulicNetwork;
  simulation: SimulationResult;
  appMode?: AppMode;
  selection: SelectionTarget | null;
  activeTab: InspectorTab;
  mqttBrokers: MqttBrokerProfile[];
  mqttBrokerStates: Record<string, MqttConnectionState>;
  mqttMappings: MqttTopicMapping[];
  mqttStatusByTarget: Record<string, MqttTargetIndicator>;
  onChangeTab: (tab: InspectorTab) => void;
  onSelect: (target: SelectionTarget | null) => void;
  onFocusNodeOrLink: (target: SelectionTarget) => void;
  onUpdateNode: (oldId: string, updated: HydraulicNode) => void;
  onUpdateLink: (oldId: string, updated: HydraulicLink) => void;
  onDeleteSelection: () => void;
  onUpdateNetworkMeta: (patch: Partial<Pick<HydraulicNetwork, 'name' | 'demandMultiplierGlobal'>>) => void;
  onResetSample: () => void;
  onUpsertMqttBinding: (
    targetId: string,
    type: MqttMappingType,
    patch: { brokerId?: string; topic?: string; jsonKey?: string }
  ) => void;
  onRemoveMqttBinding: (targetId: string, type: MqttMappingType) => void;
  onOpenMqttManager: () => void;
  onClose?: () => void;
}

export default function InspectorSidebar({
  network,
  simulation,
  appMode = 'dashboard',
  selection,
  activeTab,
  mqttBrokers,
  mqttBrokerStates,
  mqttMappings,
  mqttStatusByTarget,
  onChangeTab,
  onSelect,
  onFocusNodeOrLink,
  onUpdateNode,
  onUpdateLink,
  onDeleteSelection,
  onUpdateNetworkMeta,
  onResetSample,
  onUpsertMqttBinding,
  onRemoveMqttBinding,
  onOpenMqttManager,
  onClose,
}: InspectorSidebarProps) {
  const isEditMode = appMode === 'edit';
  const [searchQuery, setSearchQuery] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'nodes' | 'links'>('all');

  const selectedNode =
    selection?.kind === 'node'
      ? network.nodes.find((n) => n.id === selection.id) ?? null
      : null;

  const selectedLink =
    selection?.kind === 'link'
      ? network.links.find((l) => l.id === selection.id) ?? null
      : null;

  const nodeRes = selectedNode ? simulation.nodes[selectedNode.id] : undefined;
  const linkRes = selectedLink ? simulation.links[selectedLink.id] : undefined;

  const handleRecalcHaversine = () => {
    if (!selectedLink || selectedLink.type !== 'pipe') return;
    const start = network.nodes.find((n) => n.id === selectedLink.startNode);
    const end = network.nodes.find((n) => n.id === selectedLink.endNode);
    if (!start || !end) return;
    const dist = haversinePolylineLengthMeters([
      [start.lat, start.lng],
      ...(selectedLink.vertices ?? []),
      [end.lat, end.lng],
    ]);
    onUpdateLink(selectedLink.id, { ...selectedLink, length: dist });
  };

  const handleClearVertices = () => {
    if (!selectedLink || selectedLink.type !== 'pipe') return;
    const start = network.nodes.find((n) => n.id === selectedLink.startNode);
    const end = network.nodes.find((n) => n.id === selectedLink.endNode);
    if (!start || !end) return;
    const dist = haversinePolylineLengthMeters([
      [start.lat, start.lng],
      [end.lat, end.lng],
    ]);
    onUpdateLink(selectedLink.id, { ...selectedLink, vertices: undefined, length: dist });
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredNodes = network.nodes.filter(
    (n) =>
      n.id.toLowerCase().includes(normalizedQuery) ||
      (n.label && n.label.toLowerCase().includes(normalizedQuery))
  );
  const filteredLinks = network.links.filter(
    (l) =>
      l.id.toLowerCase().includes(normalizedQuery) ||
      l.startNode.toLowerCase().includes(normalizedQuery) ||
      l.endNode.toLowerCase().includes(normalizedQuery)
  );

  return (
    <aside className="z-20 flex h-full w-[350px] shrink-0 flex-col border-l border-slate-800 bg-[#0B111D]">
      {/* Segmented Inspector Tabs */}
      <div className="flex shrink-0 items-center border-b border-slate-800 px-3 pt-2.5">
        <button
          type="button"
          onClick={() => onChangeTab('properties')}
          className={`flex-1 whitespace-nowrap border-b-2 pb-2.5 text-xs font-medium transition-colors ${
            activeTab === 'properties'
              ? 'border-cyan-400 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {isEditMode ? 'Properti' : 'Telemetri'}
        </button>
        <button
          type="button"
          onClick={() => onChangeTab('network')}
          className={`flex-1 whitespace-nowrap border-b-2 pb-2.5 text-xs font-medium transition-colors ${
            activeTab === 'network'
              ? 'border-cyan-400 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Jaringan ({network.nodes.length + network.links.length})
        </button>
        <button
          type="button"
          onClick={() => onChangeTab('anomalies')}
          className={`flex-1 whitespace-nowrap border-b-2 pb-2.5 text-xs font-medium transition-colors ${
            activeTab === 'anomalies'
              ? 'border-cyan-400 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Anomali
          {simulation.anomalies.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-semibold text-amber-400">
              {simulation.anomalies.length}
            </span>
          )}
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Sembunyikan panel kanan"
            aria-label="Sembunyikan panel"
            className="mb-1.5 ml-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'properties' && (
          <>
            {!selectedNode && !selectedLink && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-100">
                      {isEditMode ? 'Parameter Jaringan Global' : 'Ringkasan Jaringan (Runtime)'}
                    </h2>
                    {!isEditMode && (
                      <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#070B12] px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                        <Lock className="h-2.5 w-2.5" />
                        Terkunci
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {isEditMode
                      ? 'Klik Node atau Pipa di peta untuk mengedit properti hidrolika, atau geser node langsung untuk memperbarui geometri pipa.'
                      : 'Klik Node atau Pipa di peta untuk memantau tekanan, head, elevasi, debit, kecepatan, dan data sensor MQTT secara read-only.'}
                  </p>
                </div>

                {isEditMode ? (
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <label className="block">
                      <span className="text-xs font-medium text-slate-400">Nama Jaringan</span>
                      <input
                        type="text"
                        value={network.name}
                        onChange={(e) => onUpdateNetworkMeta({ name: e.target.value })}
                        className="mt-1.5 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                      />
                    </label>

                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-400">
                          Faktor Beban Global (Demand Pattern)
                        </span>
                        <span className="font-mono text-xs font-semibold text-cyan-400">
                          {network.demandMultiplierGlobal.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={2.5}
                        step={0.05}
                        value={network.demandMultiplierGlobal}
                        onChange={(e) =>
                          onUpdateNetworkMeta({ demandMultiplierGlobal: Number(e.target.value) })
                        }
                        className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-cyan-400"
                      />
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                        <span>0.20× (Malam)</span>
                        <span>1.00× (Normal)</span>
                        <span>2.50× (Puncak)</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 border-t border-slate-800 pt-4 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Nama Jaringan</span>
                      <span className="truncate font-medium text-slate-100">{network.name}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Faktor Beban Global</span>
                      <span className="font-mono font-semibold text-cyan-400">
                        {network.demandMultiplierGlobal.toFixed(2)}×
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Tekanan Min / Max</span>
                      <span className="font-mono text-slate-200">
                        {simulation.summary.minPressureBar !== null
                          ? simulation.summary.minPressureBar.toFixed(2)
                          : '—'}{' '}
                        /{' '}
                        {simulation.summary.maxPressureBar !== null
                          ? simulation.summary.maxPressureBar.toFixed(2)
                          : '—'}{' '}
                        bar
                      </span>
                    </div>
                  </div>
                )}

                <div className="space-y-2 border-t border-slate-800 pt-4 text-xs text-slate-400">
                  <div className="flex justify-between">
                    <span>Total Suplai Sumber</span>
                    <span className="font-mono text-slate-200">
                      {simulation.summary.totalSupplyLps.toFixed(2)} L/s
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Total Demand Node</span>
                    <span className="font-mono text-slate-200">
                      {simulation.summary.totalDemandLps.toFixed(2)} L/s
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Konvergensi Solver (GGA)</span>
                    <span className="font-mono text-slate-200">
                      {simulation.iterations} iter · {simulation.solveTimeMs} ms
                    </span>
                  </div>
                </div>

                {isEditMode ? (
                  <div className="border-t border-slate-800 pt-4">
                    <button
                      type="button"
                      onClick={onResetSample}
                      className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Muat Ulang Jaringan Sampel Bawaan
                    </button>
                  </div>
                ) : (
                  <div className="rounded-md border border-slate-800 bg-[#070B12] p-3 text-[11px] leading-relaxed text-slate-400">
                    Anda berada di <strong className="text-slate-200">Mode Dashboard</strong> (view-only). Gunakan tombol <strong className="text-amber-300">Mode Edit</strong> di pojok kanan atas untuk mengubah jaringan atau broker MQTT.
                  </div>
                )}
              </div>
            )}

            {/* Selected Node Editor */}
            {selectedNode && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-400">
                      {selectedNode.type === 'reservoir'
                        ? 'Reservoir (Fixed Head)'
                        : selectedNode.type === 'tank'
                          ? 'Tank Penyimpanan'
                          : 'Junction Distribusi'}
                    </div>
                    <h2 className="mt-0.5 font-mono text-base font-semibold text-slate-100">
                      {selectedNode.id}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onFocusNodeOrLink({ kind: 'node', id: selectedNode.id })}
                      title="Fokuskan di peta"
                      className="rounded-md border border-slate-700 p-1.5 text-slate-300 transition-colors hover:bg-slate-800"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </button>
                    {isEditMode && (
                      <button
                        type="button"
                        onClick={onDeleteSelection}
                        title="Hapus node dan pipa terhubung"
                        className="rounded-md border border-red-500/30 bg-red-500/10 p-1.5 text-red-400 transition-colors hover:bg-red-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Calculated Output Readout */}
                {nodeRes && (
                  <div className="grid grid-cols-2 gap-3 border-y border-slate-800 py-3.5">
                    <div>
                      <div className="text-[11px] text-slate-400">Total Head</div>
                      <div className="mt-0.5 font-mono text-lg font-semibold text-slate-100">
                        {nodeRes.head.toFixed(2)}
                        <span className="ml-1 text-xs font-normal text-slate-400">m</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Tekanan</div>
                      <div
                        className={`mt-0.5 font-mono text-lg font-semibold ${
                          selectedNode.type === 'reservoir'
                            ? 'text-slate-300'
                            : nodeRes.pressureBar < 1
                              ? 'text-red-400'
                              : nodeRes.pressureBar <= 4
                                ? 'text-emerald-400'
                                : 'text-indigo-400'
                        }`}
                      >
                        {nodeRes.pressureBar.toFixed(2)}
                        <span className="ml-1 text-xs font-normal text-slate-400">bar</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {nodeRes.pressureM.toFixed(2)} m H₂O
                      </div>
                    </div>

                    {/* Elevation Readout Row (Junction / Tank / Reservoir) */}
                    <div className="col-span-2 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-xs">
                      <span className="text-slate-400">
                        {selectedNode.type === 'reservoir'
                          ? 'Elevasi Muka Air'
                          : selectedNode.type === 'tank'
                            ? 'Elevasi Dasar / Muka Air'
                            : 'Elevasi Tanah'}
                      </span>
                      <span className="font-mono font-semibold text-sky-300">
                        {selectedNode.type === 'reservoir'
                          ? `${selectedNode.head.toFixed(2)} m`
                          : selectedNode.type === 'tank'
                            ? `${selectedNode.elevation.toFixed(2)} m / ${(selectedNode.elevation + selectedNode.initialLevel).toFixed(2)} m`
                            : `${selectedNode.elevation.toFixed(2)} m`}
                      </span>
                    </div>

                    {nodeRes.sensorPressureBar !== undefined && (
                      <div className="col-span-2 border-t border-slate-800/80 pt-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400">Sensor Lapangan (MQTT)</span>
                          <span
                            className={`font-mono font-semibold ${
                              nodeRes.anomalyKind === 'sensor_mismatch'
                                ? 'text-red-400'
                                : 'text-cyan-400'
                            }`}
                          >
                            {nodeRes.sensorPressureBar.toFixed(2)} bar · Δ{' '}
                            {(nodeRes.pressureDeltaBar ?? 0).toFixed(2)} bar
                          </span>
                        </div>
                        {nodeRes.anomalyKind === 'sensor_mismatch' && (
                          <p className="mt-1 text-[11px] text-red-400">
                            Selisih tekanan melebihi ambang — indikasi potensi kebocoran pipa.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Node Specifications: Read-Only in Dashboard Mode, Editable Form in Edit Mode */}
                {!isEditMode ? (
                  <>
                    <div className="space-y-2 text-xs">
                      {selectedNode.label && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Label</span>
                          <span className="text-right font-medium text-slate-100">
                            {selectedNode.label}
                          </span>
                        </div>
                      )}
                      {selectedNode.type === 'junction' && (
                        <>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Base Demand</span>
                            <span className="font-mono text-slate-200">
                              {selectedNode.baseDemand.toFixed(2)} L/s
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Demand Aktual</span>
                            <span className="font-mono text-cyan-300">
                              {(nodeRes?.actualDemandLps ?? selectedNode.baseDemand).toFixed(2)} L/s
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Faktor Pattern</span>
                            <span className="font-mono text-slate-200">
                              {selectedNode.demandMultiplier.toFixed(2)}×
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Batas Alarm Min</span>
                            <span className="font-mono text-amber-300">
                              {(selectedNode.minPressureBar ?? 0.2).toFixed(2)} bar
                            </span>
                          </div>
                        </>
                      )}
                      {selectedNode.type === 'tank' && (() => {
                        const dims = getTankDimensions(selectedNode);
                        const vol = computeTankVolumeSummary(selectedNode);
                        const tm = nodeRes?.tankMetrics;
                        return (
                          <>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Tipe Geometri</span>
                              <span className="text-right font-medium text-slate-200">
                                {getTankGeometryBadgeText(selectedNode)}
                              </span>
                            </div>
                            {dims.geometryType !== 'volume' && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Luas Penampang</span>
                                <span className="font-mono text-slate-200">
                                  {(tm?.areaM2 ?? vol.baseAreaM2).toFixed(2)} m²
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Level Air Saat Ini</span>
                              <span className="font-mono font-semibold text-cyan-300">
                                {selectedNode.initialLevel.toFixed(2)} m
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Rentang Min / Max</span>
                              <span className="font-mono text-slate-200">
                                {dims.minLevel.toFixed(1)} – {dims.maxLevel.toFixed(1)} m
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 border-t border-slate-800/70 pt-1.5">
                              <span className="text-slate-400">Volume Aktual</span>
                              <span className="font-mono font-semibold text-emerald-300">
                                {formatVolumeM3(tm?.currentVolumeM3 ?? vol.currentVolumeM3)} ({Math.round(tm?.fillPercent ?? vol.fillPercent)}%)
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Kapasitas Maksimum</span>
                              <span className="font-mono font-semibold text-cyan-300">
                                {formatVolumeM3(tm?.maxVolumeM3 ?? vol.totalVolumeM3)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Sisa Kapasitas</span>
                              <span className="font-mono text-slate-200">
                                {formatVolumeM3(tm?.remainingVolumeM3 ?? vol.remainingVolumeM3)}
                              </span>
                            </div>
                          </>
                        );
                      })()}
                      {selectedNode.type === 'reservoir' && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Suplai Keluar</span>
                          <span className="font-mono text-cyan-300">
                            {Math.abs(nodeRes?.actualDemandLps ?? 0).toFixed(2)} L/s
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2 border-t border-slate-800/80 pt-2">
                        <span className="text-slate-400">Koordinat</span>
                        <span className="font-mono text-[11px] text-slate-300">
                          {selectedNode.lat.toFixed(5)}, {selectedNode.lng.toFixed(5)}
                        </span>
                      </div>
                    </div>

                    <ReadOnlyMqttCard
                      targetId={selectedNode.id}
                      elementType={selectedNode.type}
                      brokers={mqttBrokers}
                      brokerStates={mqttBrokerStates}
                      mappings={mqttMappings}
                    />
                  </>
                ) : (
                  <>
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="text-xs text-slate-400">ID Node</span>
                          <input
                            type="text"
                            value={selectedNode.id}
                            onChange={(e) => {
                              const nextId = e.target.value.trim();
                              if (!nextId) return;
                              onUpdateNode(selectedNode.id, { ...selectedNode, id: nextId });
                            }}
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs text-slate-400">Label Deskripsi</span>
                          <input
                            type="text"
                            value={selectedNode.label ?? ''}
                            placeholder="Opsional"
                            onChange={(e) =>
                              onUpdateNode(selectedNode.id, {
                                ...selectedNode,
                                label: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                      </div>

                      {selectedNode.type === 'reservoir' && (
                        <label className="block">
                          <span className="text-xs text-slate-400">
                            Total Head / Elevasi Muka Air (m)
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            value={selectedNode.head}
                            onChange={(e) =>
                              onUpdateNode(selectedNode.id, {
                                ...selectedNode,
                                head: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                      )}

                      {selectedNode.type === 'junction' && (
                        <>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                              <span className="text-xs text-slate-400">Elevasi Tanah (m)</span>
                              <input
                                type="number"
                                step="0.5"
                                value={selectedNode.elevation}
                                onChange={(e) =>
                                  onUpdateNode(selectedNode.id, {
                                    ...selectedNode,
                                    elevation: Number(e.target.value),
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                            </label>
                            <label className="block">
                              <span className="text-xs text-slate-400">Base Demand (L/s)</span>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={selectedNode.baseDemand}
                                onChange={(e) =>
                                  onUpdateNode(selectedNode.id, {
                                    ...selectedNode,
                                    baseDemand: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                            </label>
                          </div>
                          <label className="block">
                            <span className="text-xs text-slate-400">
                              Faktor Pattern Node (Multiplier)
                            </span>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              value={selectedNode.demandMultiplier}
                              onChange={(e) =>
                                onUpdateNode(selectedNode.id, {
                                  ...selectedNode,
                                  demandMultiplier: Math.max(0, Number(e.target.value)),
                                })
                              }
                              className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-xs text-slate-400">
                              Batas Tekanan Minimum / Alarm (bar)
                            </span>
                            <input
                              type="number"
                              step="0.05"
                              min="0"
                              value={selectedNode.minPressureBar ?? 0.2}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                onUpdateNode(selectedNode.id, {
                                  ...selectedNode,
                                  minPressureBar: Number.isFinite(parsed)
                                    ? Math.max(0, parsed)
                                    : 0.2,
                                });
                              }}
                              className="mt-1 w-full rounded-md border border-amber-500/40 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-400 focus:outline-none"
                            />
                            <span className="mt-1 block text-[10px] text-slate-500">
                              Alarm aktif bila tekanan simulasi atau sensor MQTT turun di bawah nilai ini.
                            </span>
                          </label>
                        </>
                      )}

                      {selectedNode.type === 'tank' && (() => {
                        const tank = selectedNode as TankNode;
                        const dims = getTankDimensions(tank);
                        const vol = computeTankVolumeSummary(tank);

                        return (
                          <>
                            {/* Tipe Geometri Dropdown */}
                            <label className="block">
                              <span className="text-xs text-slate-400">Tipe Geometri</span>
                              <select
                                value={dims.geometryType}
                                onChange={(e) => {
                                  const nextType = e.target.value as TankGeometryType;
                                  onUpdateNode(tank.id, {
                                    ...tank,
                                    ...convertTankGeometryPatch(tank, nextType),
                                  });
                                }}
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              >
                                {TANK_GEOMETRY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="grid grid-cols-2 gap-3">
                              <label className="block">
                                <span className="text-xs text-slate-400">Elevasi Dasar (m)</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={tank.elevation}
                                  onChange={(e) =>
                                    onUpdateNode(tank.id, {
                                      ...tank,
                                      elevation: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                />
                              </label>

                              {dims.geometryType === 'circular' && (
                                <label className="block">
                                  <span className="text-xs text-slate-400">Diameter (m)</span>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="0.5"
                                    value={dims.diameter}
                                    onChange={(e) => {
                                      const nextD = Math.max(0.5, Number(e.target.value) || 0.5);
                                      onUpdateNode(tank.id, {
                                        ...tank,
                                        geometryType: 'circular',
                                        tankShape: 'circular',
                                        diameter: nextD,
                                      });
                                    }}
                                    className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                  />
                                </label>
                              )}

                              {dims.geometryType === 'uniform_area' && (
                                <label className="block">
                                  <span className="text-xs text-slate-400">Area Penampang (m²)</span>
                                  <input
                                    type="number"
                                    step="5"
                                    min="1"
                                    value={dims.area}
                                    onChange={(e) => {
                                      const nextArea = Math.max(1, Number(e.target.value) || 1);
                                      const eqDiam = Number(Math.sqrt((4 * nextArea) / Math.PI).toFixed(2));
                                      onUpdateNode(tank.id, {
                                        ...tank,
                                        geometryType: 'uniform_area',
                                        tankShape: 'uniform_area',
                                        area: nextArea,
                                        diameter: eqDiam,
                                      });
                                    }}
                                    className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                  />
                                </label>
                              )}

                              {dims.geometryType === 'volume' && (
                                <div className="flex flex-col justify-end rounded-md border border-slate-800 bg-[#070B12] px-2.5 py-1.5">
                                  <span className="text-[10px] text-slate-500">Isi Saat Ini</span>
                                  <span className="font-mono text-xs font-semibold text-emerald-300">
                                    {vol.fillPercent.toFixed(1)}%
                                  </span>
                                </div>
                              )}
                            </div>

                            {dims.geometryType === 'circular' && (
                              <div className="flex items-center justify-between rounded-md border border-slate-800/80 bg-[#070B12] px-2.5 py-1.5 text-[11px]">
                                <span className="text-slate-400">
                                  Luas Penampang <span className="font-mono text-[10px] text-slate-500">A = (π·D²)/4</span>
                                </span>
                                <span className="font-mono font-semibold text-cyan-300">
                                  {vol.baseAreaM2.toFixed(2)} m²
                                </span>
                              </div>
                            )}

                            <div>
                              <div className="flex justify-between text-xs">
                                <span className="text-slate-400">Current Level</span>
                                <span className="font-mono text-cyan-400">
                                  {tank.initialLevel.toFixed(2)} m · {formatVolumeM3(vol.currentVolumeM3)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={dims.minLevel}
                                max={dims.maxLevel}
                                step={0.1}
                                value={Math.min(dims.maxLevel, Math.max(dims.minLevel, tank.initialLevel))}
                                onChange={(e) =>
                                  onUpdateNode(tank.id, {
                                    ...tank,
                                    initialLevel: Number(e.target.value),
                                  })
                                }
                                className="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-cyan-400"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <label className="block">
                                <span className="text-xs text-slate-400">Min Level (m)</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  value={tank.minLevel}
                                  onChange={(e) => {
                                    const nextMin = Math.max(0, Number(e.target.value) || 0);
                                    const nextMax = Math.max(nextMin + 0.1, tank.maxLevel);
                                    onUpdateNode(tank.id, {
                                      ...tank,
                                      minLevel: nextMin,
                                      maxLevel: nextMax,
                                    });
                                  }}
                                  className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                />
                              </label>
                              <label className="block">
                                <span className="text-xs text-slate-400">Max Level (m)</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0.5"
                                  value={tank.maxLevel}
                                  onChange={(e) => {
                                    const nextMax = Math.max(
                                      Math.max(0, tank.minLevel) + 0.1,
                                      Number(e.target.value) || 0.5
                                    );
                                    onUpdateNode(tank.id, {
                                      ...tank,
                                      maxLevel: nextMax,
                                    });
                                  }}
                                  className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                />
                              </label>
                            </div>

                            {/* Paired Min/Max Volume Inputs for 'volume' geometry mode */}
                            {dims.geometryType === 'volume' && (
                              <div className="grid grid-cols-2 gap-3 rounded-md border border-cyan-500/25 bg-cyan-500/5 p-2.5">
                                <label className="block">
                                  <span className="text-[11px] text-slate-300">
                                    Volume Minimum (m³)
                                  </span>
                                  <input
                                    type="number"
                                    step="10"
                                    min="0"
                                    value={dims.minVolume}
                                    onChange={(e) => {
                                      const nextMinVol = Math.max(0, Number(e.target.value) || 0);
                                      const nextMaxVol = Math.max(nextMinVol + 1, dims.maxVolume);
                                      const eqArea =
                                        (nextMaxVol - nextMinVol) /
                                        Math.max(0.01, dims.maxLevel - dims.minLevel);
                                      onUpdateNode(tank.id, {
                                        ...tank,
                                        geometryType: 'volume',
                                        minVolume: nextMinVol,
                                        maxVolume: nextMaxVol,
                                        diameter: Math.max(
                                          0.5,
                                          Number(Math.sqrt((4 * eqArea) / Math.PI).toFixed(2))
                                        ),
                                      });
                                    }}
                                    className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                  />
                                  <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                                    @ {dims.minLevel} m
                                  </span>
                                </label>
                                <label className="block">
                                  <span className="text-[11px] text-slate-300">
                                    Volume Maksimum (m³)
                                  </span>
                                  <input
                                    type="number"
                                    step="10"
                                    min="1"
                                    value={dims.maxVolume}
                                    onChange={(e) => {
                                      const nextMaxVol = Math.max(
                                        dims.minVolume + 1,
                                        Number(e.target.value) || 1
                                      );
                                      const eqArea =
                                        (nextMaxVol - dims.minVolume) /
                                        Math.max(0.01, dims.maxLevel - dims.minLevel);
                                      onUpdateNode(tank.id, {
                                        ...tank,
                                        geometryType: 'volume',
                                        minVolume: dims.minVolume,
                                        maxVolume: nextMaxVol,
                                        diameter: Math.max(
                                          0.5,
                                          Number(Math.sqrt((4 * eqArea) / Math.PI).toFixed(2))
                                        ),
                                      });
                                    }}
                                    className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                  />
                                  <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                                    @ {dims.maxLevel} m
                                  </span>
                                </label>
                              </div>
                            )}

                            {/* Total Volume & Geometry Summary */}
                            <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-800 bg-[#070B12] p-2.5 text-[11px]">
                              <div>
                                <div className="text-slate-500">Volume Aktual</div>
                                <div className="mt-0.5 font-mono text-xs font-semibold text-emerald-300">
                                  {formatVolumeM3(vol.currentVolumeM3)} ({vol.fillPercent.toFixed(0)}%)
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">Volume Maksimum</div>
                                <div className="mt-0.5 font-mono text-xs font-semibold text-cyan-300">
                                  {formatVolumeM3(vol.totalVolumeM3)}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">Sisa Kapasitas</div>
                                <div className="mt-0.5 font-mono text-slate-200">
                                  {formatVolumeM3(vol.remainingVolumeM3)}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500">Luas Efektif</div>
                                <div className="mt-0.5 font-mono text-slate-200">
                                  {vol.baseAreaM2.toFixed(2)} m²
                                </div>
                              </div>
                            </div>
                          </>
                        );
                      })()}

                      <div className="grid grid-cols-2 gap-3 border-t border-slate-800 pt-3">
                        <label className="block">
                          <span className="text-xs text-slate-400">Latitude</span>
                          <input
                            type="number"
                            step="0.0001"
                            value={selectedNode.lat}
                            onChange={(e) =>
                              onUpdateNode(selectedNode.id, {
                                ...selectedNode,
                                lat: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs text-slate-400">Longitude</span>
                          <input
                            type="number"
                            step="0.0001"
                            value={selectedNode.lng}
                            onChange={(e) =>
                              onUpdateNode(selectedNode.id, {
                                ...selectedNode,
                                lng: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>

                    <MqttBindingSection
                      targetId={selectedNode.id}
                      elementType={selectedNode.type}
                      brokers={mqttBrokers}
                      brokerStates={mqttBrokerStates}
                      mappings={mqttMappings}
                      onUpsertBinding={onUpsertMqttBinding}
                      onRemoveBinding={onRemoveMqttBinding}
                      onOpenMqttManager={onOpenMqttManager}
                    />
                  </>
                )}
              </div>
            )}

            {/* Selected Pipe / Pump Editor */}
            {selectedLink && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-400">
                      {selectedLink.type === 'pump' ? 'Pompa Booster' : 'Pipa Distribusi'} ·{' '}
                      <span className="font-mono text-slate-300">
                        {selectedLink.startNode} → {selectedLink.endNode}
                      </span>
                    </div>
                    <h2 className="mt-0.5 font-mono text-base font-semibold text-slate-100">
                      {selectedLink.id}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onFocusNodeOrLink({ kind: 'link', id: selectedLink.id })}
                      title="Fokuskan di peta"
                      className="rounded-md border border-slate-700 p-1.5 text-slate-300 transition-colors hover:bg-slate-800"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </button>
                    {isEditMode && (
                      <button
                        type="button"
                        onClick={onDeleteSelection}
                        title="Hapus link"
                        className="rounded-md border border-red-500/30 bg-red-500/10 p-1.5 text-red-400 transition-colors hover:bg-red-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Calculated Link Output */}
                {linkRes && (
                  <div className="grid grid-cols-2 gap-3 border-y border-slate-800 py-3.5">
                    <div>
                      <div className="text-[11px] text-slate-400">Debit (Q)</div>
                      <div className="mt-0.5 font-mono text-lg font-semibold text-cyan-400">
                        {linkRes.absFlowLps.toFixed(2)}
                        <span className="ml-1 text-xs font-normal text-slate-400">L/s</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {linkRes.direction === 0
                          ? 'Aliran 0'
                          : linkRes.direction > 0
                            ? `${selectedLink.startNode} → ${selectedLink.endNode}`
                            : `${selectedLink.endNode} → ${selectedLink.startNode}`}
                      </div>
                    </div>

                    {selectedLink.type === 'pipe' ? (
                      <div>
                        <div className="text-[11px] text-slate-400">Kecepatan (v)</div>
                        <div
                          className={`mt-0.5 font-mono text-lg font-semibold ${
                            linkRes.velocityZone === 'closed'
                              ? 'text-slate-400'
                              : linkRes.velocityZone === 'normal'
                                ? 'text-cyan-400'
                                : linkRes.velocityZone === 'high'
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                          }`}
                        >
                          {linkRes.velocity.toFixed(2)}
                          <span className="ml-1 text-xs font-normal text-slate-400">m/s</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {linkRes.unitHeadloss.toFixed(2)} m/km
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="text-[11px] text-slate-400">Penambahan Head</div>
                        <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-400">
                          +{Math.abs(linkRes.headloss).toFixed(2)}
                          <span className="ml-1 text-xs font-normal text-slate-400">m</span>
                        </div>
                      </div>
                    )}

                    {/* Pump Suction -> Discharge Elevation Readout */}
                    {selectedLink.type === 'pump' && (() => {
                      const sNode = network.nodes.find((n) => n.id === selectedLink.startNode);
                      const eNode = network.nodes.find((n) => n.id === selectedLink.endNode);
                      if (!sNode || !eNode) return null;
                      const z1 = sNode.type === 'reservoir' ? sNode.head : sNode.elevation;
                      const z2 = eNode.type === 'reservoir' ? eNode.head : eNode.elevation;
                      const dz = z2 - z1;
                      return (
                        <div className="col-span-2 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-xs">
                          <span className="text-slate-400">Elevasi Hisap → Tekan</span>
                          <span className="font-mono font-semibold text-sky-300">
                            {z1.toFixed(1)} → {z2.toFixed(1)} m{' '}
                            <span className="text-[11px] font-normal text-slate-400">
                              (ΔZ {dz >= 0 ? '+' : ''}
                              {dz.toFixed(1)} m)
                            </span>
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Link Specifications: Read-Only in Dashboard Mode, Editable Form in Edit Mode */}
                {!isEditMode ? (
                  <>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Status</span>
                        <span
                          className={`font-mono font-semibold ${
                            selectedLink.status === 'ON' || selectedLink.status === 'OPEN'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {selectedLink.status}
                        </span>
                      </div>
                      {selectedLink.type === 'pipe' ? (
                        <>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Panjang (L)</span>
                            <span className="font-mono text-slate-200">
                              {selectedLink.length} m
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Diameter (D)</span>
                            <span className="font-mono text-slate-200">
                              Ø {selectedLink.diameter} mm
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Kekasaran (C)</span>
                            <span className="font-mono text-slate-200">
                              {selectedLink.roughness}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Titik Belokan</span>
                            <span className="font-mono text-slate-200">
                              {selectedLink.vertices?.length ?? 0} titik
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400">Mode Kurva</span>
                            <span className="font-mono text-slate-200">
                              {selectedLink.pumpMode === 'fixed' ? 'Fixed Head' : 'Kurva Q-H'}
                            </span>
                          </div>
                          {selectedLink.pumpMode === 'fixed' ? (
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Head Tetap</span>
                              <span className="font-mono text-slate-200">
                                {selectedLink.fixedHead} m
                              </span>
                            </div>
                          ) : (
                            <>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Debit Desain</span>
                                <span className="font-mono text-slate-200">
                                  {selectedLink.designFlow} L/s
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Head Desain</span>
                                <span className="font-mono text-slate-200">
                                  {selectedLink.designHead} m
                                </span>
                              </div>
                            </>
                          )}
                        </>
                      )}
                    </div>

                    <ReadOnlyMqttCard
                      targetId={selectedLink.id}
                      elementType={selectedLink.type}
                      brokers={mqttBrokers}
                      brokerStates={mqttBrokerStates}
                      mappings={mqttMappings}
                    />
                  </>
                ) : (
                  <>
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="text-xs text-slate-400">ID Link</span>
                          <input
                            type="text"
                            value={selectedLink.id}
                            onChange={(e) => {
                              const nextId = e.target.value.trim();
                              if (!nextId) return;
                              onUpdateLink(selectedLink.id, { ...selectedLink, id: nextId });
                            }}
                            className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>

                        <div>
                          <span className="text-xs text-slate-400">Status</span>
                          <div className="mt-1 grid grid-cols-2 gap-1 rounded-md border border-slate-800 bg-[#070B12] p-0.5">
                            {selectedLink.type === 'pipe' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateLink(selectedLink.id, { ...selectedLink, status: 'OPEN' })
                                  }
                                  className={`rounded py-1 text-xs font-medium transition-colors ${
                                    selectedLink.status === 'OPEN'
                                      ? 'bg-cyan-500/20 text-cyan-300'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  OPEN
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateLink(selectedLink.id, { ...selectedLink, status: 'CLOSED' })
                                  }
                                  className={`rounded py-1 text-xs font-medium transition-colors ${
                                    selectedLink.status === 'CLOSED'
                                      ? 'bg-slate-700 text-slate-100'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  CLOSED
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateLink(selectedLink.id, { ...selectedLink, status: 'ON' })
                                  }
                                  className={`rounded py-1 text-xs font-medium transition-colors ${
                                    selectedLink.status === 'ON'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  ON
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateLink(selectedLink.id, { ...selectedLink, status: 'OFF' })
                                  }
                                  className={`rounded py-1 text-xs font-medium transition-colors ${
                                    selectedLink.status === 'OFF'
                                      ? 'bg-slate-700 text-slate-100'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  OFF
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {selectedLink.type === 'pipe' && (
                        <>
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-slate-400">Panjang Pipa L (m)</span>
                              <button
                                type="button"
                                onClick={handleRecalcHaversine}
                                className="text-[11px] text-cyan-400 hover:underline"
                              >
                                Hitung Haversine
                              </button>
                            </div>
                            <input
                              type="number"
                              min="1"
                              step="5"
                              value={selectedLink.length}
                              onChange={(e) =>
                                onUpdateLink(selectedLink.id, {
                                  ...selectedLink,
                                  length: Math.max(1, Number(e.target.value)),
                                })
                              }
                              className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                            />
                            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                              <span>
                                Titik belokan (vertices):{' '}
                                <strong className="font-mono text-slate-200">
                                  {selectedLink.vertices?.length ?? 0}
                                </strong>
                              </span>
                              {(selectedLink.vertices?.length ?? 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={handleClearVertices}
                                  className="text-amber-400 hover:underline"
                                >
                                  Luruskan pipa
                                </button>
                              )}
                            </div>
                            <p className="mt-1 text-[10px] leading-snug text-slate-500">
                              Geser titik putih di peta untuk merapikan tikungan. Klik tanda + di tengah segmen untuk menambah belokan, klik kanan titik untuk menghapus.
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                              <span className="text-xs text-slate-400">Diameter D (mm)</span>
                              <input
                                type="number"
                                min="15"
                                step="10"
                                value={selectedLink.diameter}
                                onChange={(e) =>
                                  onUpdateLink(selectedLink.id, {
                                    ...selectedLink,
                                    diameter: Math.max(15, Number(e.target.value)),
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                            </label>
                            <label className="block">
                              <span className="text-xs text-slate-400">Kekasaran C (H-W)</span>
                              <input
                                type="number"
                                min="40"
                                max="160"
                                step="5"
                                value={selectedLink.roughness}
                                onChange={(e) =>
                                  onUpdateLink(selectedLink.id, {
                                    ...selectedLink,
                                    roughness: Math.max(40, Number(e.target.value)),
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                            </label>
                          </div>
                        </>
                      )}

                      {selectedLink.type === 'pump' && (
                        <>
                          <div>
                            <span className="text-xs text-slate-400">Mode Kurva Pompa</span>
                            <div className="mt-1 grid grid-cols-2 gap-1 rounded-md border border-slate-800 bg-[#070B12] p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateLink(selectedLink.id, { ...selectedLink, pumpMode: 'curve' })
                                }
                                className={`rounded py-1 text-xs font-medium ${
                                  selectedLink.pumpMode === 'curve'
                                    ? 'bg-cyan-500/20 text-cyan-300'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                Kurva Q-H
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateLink(selectedLink.id, { ...selectedLink, pumpMode: 'fixed' })
                                }
                                className={`rounded py-1 text-xs font-medium ${
                                  selectedLink.pumpMode === 'fixed'
                                    ? 'bg-cyan-500/20 text-cyan-300'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                Fixed Head
                              </button>
                            </div>
                          </div>

                          {selectedLink.pumpMode === 'fixed' ? (
                            <label className="block">
                              <span className="text-xs text-slate-400">Penambahan Head Tetap (m)</span>
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={selectedLink.fixedHead}
                                onChange={(e) =>
                                  onUpdateLink(selectedLink.id, {
                                    ...selectedLink,
                                    fixedHead: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                            </label>
                          ) : (
                            <div className="grid grid-cols-2 gap-3">
                              <label className="block">
                                <span className="text-xs text-slate-400">Debit Desain (L/s)</span>
                                <input
                                  type="number"
                                  min="1"
                                  step="5"
                                  value={selectedLink.designFlow}
                                  onChange={(e) =>
                                    onUpdateLink(selectedLink.id, {
                                      ...selectedLink,
                                      designFlow: Math.max(1, Number(e.target.value)),
                                    })
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                />
                              </label>
                              <label className="block">
                                <span className="text-xs text-slate-400">Head Desain (m)</span>
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={selectedLink.designHead}
                                  onChange={(e) =>
                                    onUpdateLink(selectedLink.id, {
                                      ...selectedLink,
                                      designHead: Math.max(1, Number(e.target.value)),
                                    })
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-700/80 bg-[#070B12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                                />
                              </label>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <MqttBindingSection
                      targetId={selectedLink.id}
                      elementType={selectedLink.type}
                      brokers={mqttBrokers}
                      brokerStates={mqttBrokerStates}
                      mappings={mqttMappings}
                      onUpsertBinding={onUpsertMqttBinding}
                      onRemoveBinding={onRemoveMqttBinding}
                      onOpenMqttManager={onOpenMqttManager}
                    />
                  </>
                )}
              </div>
            )}
          </>
        )}

        {/* Network Element Directory Tab */}
        {activeTab === 'network' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari ID node atau pipa..."
                className="w-full rounded-md border border-slate-700/80 bg-[#070B12] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-800 bg-[#070B12] p-0.5 text-xs">
              {(['all', 'nodes', 'links'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setListFilter(f)}
                  className={`rounded py-1 font-medium transition-colors ${
                    listFilter === f
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f === 'all' ? 'Semua' : f === 'nodes' ? 'Node' : 'Pipa/Pompa'}
                </button>
              ))}
            </div>

            {(listFilter === 'all' || listFilter === 'nodes') && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  Node ({filteredNodes.length})
                </div>
                <div className="divide-y divide-slate-800/80 border-y border-slate-800">
                  {filteredNodes.map((n) => {
                    const r = simulation.nodes[n.id];
                    const isSel = selection?.kind === 'node' && selection.id === n.id;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          onSelect({ kind: 'node', id: n.id });
                          onFocusNodeOrLink({ kind: 'node', id: n.id });
                          onChangeTab('properties');
                        }}
                        className={`flex w-full items-center justify-between px-2 py-2 text-left text-xs transition-colors hover:bg-slate-800/60 ${
                          isSel ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-200">
                            <span>{n.id}</span>
                            {mqttStatusByTarget[n.id]?.bound && (
                              <span
                                title={
                                  mqttStatusByTarget[n.id].active
                                    ? 'MQTT aktif menerima data'
                                    : 'MQTT terpasang (menunggu data)'
                                }
                                className={`inline-block h-2 w-2 rounded-full ${
                                  mqttStatusByTarget[n.id].active
                                    ? 'hydro-mqtt-live-dot'
                                    : 'hydro-mqtt-idle-dot'
                                }`}
                              />
                            )}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {n.type === 'tank'
                              ? `${getTankGeometryBadgeText(n)} · ${formatVolumeM3(computeTankVolumeSummary(n).totalVolumeM3)}`
                              : n.type}{' '}
                            · Elev.{' '}
                            <span className="font-mono text-slate-400">
                              {n.type === 'reservoir' ? n.head.toFixed(1) : n.elevation.toFixed(1)}m
                            </span>
                            {n.label ? ` · ${n.label}` : ''}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono">
                          <span
                            className={
                              n.type === 'junction'
                                ? (r?.pressureBar ?? 0) < 1
                                  ? 'text-red-400'
                                  : (r?.pressureBar ?? 0) <= 4
                                    ? 'text-emerald-400'
                                    : 'text-indigo-400'
                                : 'text-sky-400'
                            }
                          >
                            {n.type === 'reservoir'
                              ? `H ${n.head}m`
                              : n.type === 'tank'
                                ? `L ${n.initialLevel.toFixed(1)}m`
                                : `${(r?.pressureBar ?? 0).toFixed(2)} bar`}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(listFilter === 'all' || listFilter === 'links') && (
              <div className="pt-1">
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  Pipa &amp; Pompa ({filteredLinks.length})
                </div>
                <div className="divide-y divide-slate-800/80 border-y border-slate-800">
                  {filteredLinks.map((l) => {
                    const r = simulation.links[l.id];
                    const isSel = selection?.kind === 'link' && selection.id === l.id;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          onSelect({ kind: 'link', id: l.id });
                          onFocusNodeOrLink({ kind: 'link', id: l.id });
                          onChangeTab('properties');
                        }}
                        className={`flex w-full items-center justify-between px-2 py-2 text-left text-xs transition-colors hover:bg-slate-800/60 ${
                          isSel ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-200">
                            <span>{l.id}</span>
                            {mqttStatusByTarget[l.id]?.bound && (
                              <span
                                title={
                                  mqttStatusByTarget[l.id].active
                                    ? 'MQTT aktif menerima data'
                                    : 'MQTT terpasang (menunggu data)'
                                }
                                className={`inline-block h-2 w-2 rounded-full ${
                                  mqttStatusByTarget[l.id].active
                                    ? 'hydro-mqtt-live-dot'
                                    : 'hydro-mqtt-idle-dot'
                                }`}
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-1 font-mono text-[11px] text-slate-500">
                            <span>{l.startNode}</span>
                            <ArrowRight className="h-2.5 w-2.5" />
                            <span>{l.endNode}</span>
                            {l.type === 'pump' && (() => {
                              const sn = network.nodes.find((n) => n.id === l.startNode);
                              const en = network.nodes.find((n) => n.id === l.endNode);
                              if (!sn || !en) return null;
                              const z1 = sn.type === 'reservoir' ? sn.head : sn.elevation;
                              const z2 = en.type === 'reservoir' ? en.head : en.elevation;
                              return (
                                <span className="ml-1 text-[10px] text-sky-400/90">
                                  · {z1.toFixed(0)}→{z2.toFixed(0)}m
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-right">
                          <div>
                            <div className="text-slate-200">
                              {(r?.absFlowLps ?? 0).toFixed(1)} L/s
                            </div>
                            {l.type === 'pipe' ? (
                              <div
                                className={`text-[10px] ${
                                  r?.velocityZone === 'critical'
                                    ? 'text-red-400'
                                    : r?.velocityZone === 'high'
                                      ? 'text-amber-400'
                                      : 'text-slate-500'
                                }`}
                              >
                                {(r?.velocity ?? 0).toFixed(2)} m/s
                              </div>
                            ) : (
                              <div className="text-[10px] text-cyan-400">{l.status}</div>
                            )}
                          </div>
                          <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Anomalies Tab */}
        {activeTab === 'anomalies' && (
          <div className="space-y-3">
            {simulation.anomalies.length === 0 ? (
              <div className="rounded-md border border-slate-800 bg-[#070B12] p-4 text-center">
                <p className="text-xs font-medium text-emerald-400">
                  Seluruh parameter hidrolika normal
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Tidak ada tekanan negatif, kecepatan berlebih, atau deviasi sensor yang terdeteksi.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800 border-y border-slate-800">
                {simulation.anomalies.map((anom) => (
                  <button
                    key={anom.id}
                    type="button"
                    onClick={() => {
                      const target: SelectionTarget = {
                        kind: anom.targetKind,
                        id: anom.targetId,
                      };
                      onSelect(target);
                      onFocusNodeOrLink(target);
                    }}
                    className="flex w-full items-start gap-2.5 px-2 py-3 text-left transition-colors hover:bg-slate-800/50"
                  >
                    <AlertTriangle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        anom.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-100">
                          {anom.targetId}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            anom.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                          }`}
                        >
                          {anom.severity === 'critical' ? 'Kritis' : 'Peringatan'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-slate-300">
                        {anom.message}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
