import { useState } from 'react';
import {
  Activity,
  Plug,
  PlugZap,
  Plus,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HydraulicNetwork,
  MqttBrokerProfile,
  MqttConnectionState,
  MqttMappingType,
  MqttSettings,
  MqttTargetIndicator,
  MqttTopicMapping,
  TelemetryMessageLog,
} from '../types/network';

interface MqttModalProps {
  open: boolean;
  brokers: MqttBrokerProfile[];
  settings: MqttSettings;
  mappings: MqttTopicMapping[];
  network: HydraulicNetwork;
  brokerStates: Record<string, MqttConnectionState>;
  brokerErrors: Record<string, string | null>;
  subscribedTopicsByBroker: Record<string, string[]>;
  mqttStatusByTarget: Record<string, MqttTargetIndicator>;
  dummyActive: boolean;
  logs: TelemetryMessageLog[];
  onClose: () => void;
  onAddBroker: () => void;
  onUpdateBroker: (brokerId: string, patch: Partial<MqttBrokerProfile>) => void;
  onDeleteBroker: (brokerId: string) => void;
  onConnectBroker: (broker: MqttBrokerProfile) => void;
  onDisconnectBroker: (brokerId: string) => void;
  onUpdateSettings: (patch: Partial<MqttSettings>) => void;
  onUpdateMappings: (next: MqttTopicMapping[]) => void;
  onToggleDummy: () => void;
  onClearLogs: () => void;
}

const MAPPING_TYPE_LABELS: Record<MqttMappingType, string> = {
  tank_level: 'Tank Level (m)',
  junction_demand: 'Junction Flow/Demand (L/s)',
  pressure_sensor: 'Pressure Sensor (bar)',
  reservoir_head: 'Reservoir Head (m)',
  link_status: 'Status Pipa/Pompa (ON/OFF)',
};

export default function MqttModal({
  open,
  brokers,
  settings,
  mappings,
  network,
  brokerStates,
  brokerErrors,
  subscribedTopicsByBroker,
  mqttStatusByTarget,
  dummyActive,
  logs,
  onClose,
  onAddBroker,
  onUpdateBroker,
  onDeleteBroker,
  onConnectBroker,
  onDisconnectBroker,
  onUpdateSettings,
  onUpdateMappings,
  onToggleDummy,
  onClearLogs,
}: MqttModalProps) {
  const [activeSubTab, setActiveSubTab] = useState<'brokers' | 'mappings' | 'logs'>('brokers');
  const [newBrokerId, setNewBrokerId] = useState(brokers[0]?.id || '');
  const [newTopic, setNewTopic] = useState('');
  const [newJsonKey, setNewJsonKey] = useState('');
  const [newType, setNewType] = useState<MqttMappingType>('pressure_sensor');
  const [newTargetId, setNewTargetId] = useState('');

  if (!open) return null;

  const effectiveBrokerId =
    brokers.some((b) => b.id === newBrokerId) ? newBrokerId : brokers[0]?.id || '';

  const getTargetOptions = (type: MqttMappingType): { id: string; label: string }[] => {
    if (type === 'tank_level') {
      return network.nodes
        .filter((n) => n.type === 'tank')
        .map((n) => ({ id: n.id, label: `${n.id}${n.label ? ` · ${n.label}` : ''}` }));
    }
    if (type === 'reservoir_head') {
      return network.nodes
        .filter((n) => n.type === 'reservoir')
        .map((n) => ({ id: n.id, label: `${n.id}${n.label ? ` · ${n.label}` : ''}` }));
    }
    if (type === 'junction_demand' || type === 'pressure_sensor') {
      return network.nodes
        .filter((n) => n.type === 'junction')
        .map((n) => ({ id: n.id, label: `${n.id}${n.label ? ` · ${n.label}` : ''}` }));
    }
    return network.links.map((l) => ({
      id: l.id,
      label: `${l.id} (${l.type === 'pump' ? 'Pompa' : 'Pipa'})`,
    }));
  };

  const addTargetOptions = getTargetOptions(newType);
  const effectiveTargetId =
    addTargetOptions.some((o) => o.id === newTargetId)
      ? newTargetId
      : addTargetOptions[0]?.id || '';

  const handleAddMapping = () => {
    if (!effectiveBrokerId || !newTopic.trim() || !effectiveTargetId) return;
    const item: MqttTopicMapping = {
      id: `map-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      brokerId: effectiveBrokerId,
      topic: newTopic.trim(),
      type: newType,
      targetId: effectiveTargetId,
      jsonKey: newJsonKey.trim() || undefined,
    };
    onUpdateMappings([...mappings, item]);
    setNewTopic('');
    setNewJsonKey('');
  };

  const handleEditMapping = (id: string, patch: Partial<MqttTopicMapping>) => {
    onUpdateMappings(
      mappings.map((m) => {
        if (m.id !== id) return m;
        const next = { ...m, ...patch };
        if (patch.type && patch.type !== m.type) {
          const opts = getTargetOptions(patch.type);
          next.targetId = opts[0]?.id || '';
        }
        return next;
      })
    );
  };

  const handleDeleteMapping = (id: string) => {
    onUpdateMappings(mappings.filter((m) => m.id !== id));
  };

  const connectedCount = brokers.filter((b) => brokerStates[b.id] === 'connected').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mqtt-modal-title"
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-[#0B111D] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 id="mqtt-modal-title" className="text-base font-semibold text-slate-100">
              MQTT Broker Manager
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Satu koneksi WebSocket per broker dipakai bersama seluruh node &amp; pipa. Atur topik langsung dari Panel Properti atau ringkasan di bawah.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-navigation & Dummy Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#070B12] px-5 py-2.5">
          <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0B111D] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveSubTab('brokers')}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${
                activeSubTab === 'brokers'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Daftar Broker ({connectedCount}/{brokers.length} Aktif)
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('mappings')}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${
                activeSubTab === 'mappings'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Binding Topik ({mappings.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('logs')}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${
                activeSubTab === 'logs'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Log Telemetri ({logs.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleDummy}
              className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                dummyActive
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {dummyActive ? 'Hentikan Sensor Dummy' : 'Simulasi Data Sensor (Dummy)'}
            </button>

            {activeSubTab === 'brokers' && (
              <button
                type="button"
                onClick={onAddBroker}
                className="flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Broker
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeSubTab === 'brokers' && (
            <div className="space-y-4">
              {brokers.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-700 bg-[#070B12] p-8 text-center">
                  <Server className="mx-auto mb-2 h-6 w-6 text-slate-500" />
                  <p className="text-xs text-slate-300">
                    Belum ada profil broker MQTT WebSocket.
                  </p>
                  <button
                    type="button"
                    onClick={onAddBroker}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Broker Pertama
                  </button>
                </div>
              ) : (
                brokers.map((broker) => {
                  const state = brokerStates[broker.id] ?? 'disconnected';
                  const err = brokerErrors[broker.id] ?? null;
                  const subTopics = subscribedTopicsByBroker[broker.id] ?? [];
                  const isBusyOrConnected = state === 'connected' || state === 'connecting';

                  const statusDotClass =
                    state === 'connected'
                      ? 'bg-emerald-400'
                      : state === 'connecting'
                        ? 'bg-amber-400 animate-pulse'
                        : state === 'error'
                          ? 'bg-red-400'
                          : 'bg-slate-600';

                  const statusLabel =
                    state === 'connected'
                      ? 'Terhubung'
                      : state === 'connecting'
                        ? 'Menghubungkan...'
                        : state === 'error'
                          ? 'Error'
                          : 'Terputus';

                  return (
                    <div
                      key={broker.id}
                      className="rounded-lg border border-slate-800 bg-[#070B12] p-4"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className={`h-2.5 w-2.5 rounded-full ${statusDotClass}`} />
                          <div>
                            <div className="text-sm font-semibold text-slate-100">
                              {broker.name || 'Broker Tanpa Nama'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {statusLabel} ·{' '}
                              <span className="font-mono text-cyan-400">{subTopics.length}</span>{' '}
                              topik ter-subscribe bersama
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {isBusyOrConnected ? (
                            <button
                              type="button"
                              onClick={() => onDisconnectBroker(broker.id)}
                              className="flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/25"
                            >
                              <Plug className="h-3.5 w-3.5" />
                              Disconnect
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onConnectBroker(broker)}
                              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
                            >
                              <PlugZap className="h-3.5 w-3.5" />
                              Connect
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onDeleteBroker(broker.id)}
                            disabled={brokers.length <= 1}
                            title={
                              brokers.length <= 1
                                ? 'Minimal 1 profil broker diperlukan'
                                : `Hapus ${broker.name}`
                            }
                            aria-label={`Hapus ${broker.name}`}
                            className="rounded-md border border-slate-700 p-1.5 text-slate-400 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {err && (
                        <div className="mb-3 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                          {err}
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                        <label className="block md:col-span-4">
                          <span className="text-[11px] font-medium text-slate-400">
                            Alias / Nama Broker
                          </span>
                          <input
                            type="text"
                            value={broker.name}
                            onChange={(e) =>
                              onUpdateBroker(broker.id, { name: e.target.value })
                            }
                            placeholder="Broker Utama"
                            className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>

                        <label className="block md:col-span-8">
                          <span className="text-[11px] font-medium text-slate-400">
                            WebSocket URL (wss:// atau ws://)
                          </span>
                          <input
                            type="text"
                            value={broker.brokerUrl}
                            onChange={(e) =>
                              onUpdateBroker(broker.id, { brokerUrl: e.target.value })
                            }
                            placeholder="wss://broker.emqx.io:8084/mqtt"
                            className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>

                        <label className="block md:col-span-4">
                          <span className="text-[11px] font-medium text-slate-400">
                            Client ID
                          </span>
                          <input
                            type="text"
                            value={broker.clientId}
                            onChange={(e) =>
                              onUpdateBroker(broker.id, { clientId: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>

                        <label className="block md:col-span-4">
                          <span className="text-[11px] font-medium text-slate-400">
                            Username (Opsional)
                          </span>
                          <input
                            type="text"
                            value={broker.username}
                            onChange={(e) =>
                              onUpdateBroker(broker.id, { username: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>

                        <label className="block md:col-span-4">
                          <span className="text-[11px] font-medium text-slate-400">
                            Password (Opsional)
                          </span>
                          <input
                            type="password"
                            value={broker.password}
                            onChange={(e) =>
                              onUpdateBroker(broker.id, { password: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Global Telemetry Settings */}
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Pengaturan Telemetri Global
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-300">
                      Interval Flush Buffer Solver (ms)
                    </span>
                    <input
                      type="number"
                      min={1000}
                      max={10000}
                      step={500}
                      value={settings.throttleMs}
                      onChange={(e) =>
                        onUpdateSettings({
                          throttleMs: Math.max(1000, Number(e.target.value)),
                        })
                      }
                      className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0B111D] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-slate-300">
                      Ambang Anomali Selisih Tekanan Sensor vs Simulasi (bar)
                    </span>
                    <input
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      value={settings.anomalyThresholdBar}
                      onChange={(e) =>
                        onUpdateSettings({
                          anomalyThresholdBar: Math.max(0.1, Number(e.target.value)),
                        })
                      }
                      className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#0B111D] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeSubTab === 'mappings' && (
            <div className="space-y-4">
              {/* Quick Add Mapping Row */}
              <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-800 bg-[#070B12] p-3 md:grid-cols-12">
                <select
                  value={effectiveBrokerId}
                  onChange={(e) => setNewBrokerId(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#0B111D] px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none md:col-span-2"
                >
                  {brokers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="Topik MQTT, mis. hydrotwin/dma01/tank/T-1/level"
                  className="rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none md:col-span-3"
                />
                <input
                  type="text"
                  value={newJsonKey}
                  onChange={(e) => setNewJsonKey(e.target.value)}
                  placeholder="JSON Key (opsional)"
                  className="rounded-md border border-slate-700 bg-[#0B111D] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none md:col-span-2"
                />
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as MqttMappingType)}
                  className="rounded-md border border-slate-700 bg-[#0B111D] px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none md:col-span-2"
                >
                  {Object.entries(MAPPING_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  value={effectiveTargetId}
                  onChange={(e) => setNewTargetId(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#0B111D] px-2 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none md:col-span-1"
                >
                  {addTargetOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.id}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddMapping}
                  disabled={!effectiveBrokerId || !newTopic.trim() || !effectiveTargetId}
                  className="flex items-center justify-center gap-1 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-40 md:col-span-2"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah
                </button>
              </div>

              {/* Existing Bindings Overview Table */}
              <div className="overflow-x-auto rounded-md border border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-[#070B12] text-slate-400">
                      <th className="px-2.5 py-2 font-medium">Status</th>
                      <th className="px-2.5 py-2 font-medium">Broker</th>
                      <th className="px-2.5 py-2 font-medium">Topik MQTT</th>
                      <th className="px-2.5 py-2 font-medium">JSON Key</th>
                      <th className="px-2.5 py-2 font-medium">Parameter</th>
                      <th className="px-2.5 py-2 font-medium">Target</th>
                      <th className="px-2.5 py-2 font-medium text-right">Nilai</th>
                      <th className="px-2.5 py-2 font-medium text-right">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {mappings.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                          Belum ada binding topik. Pilih node atau pipa di peta untuk mengisi bagian &ldquo;MQTT Telemetry Binding&rdquo; di Panel Properti.
                        </td>
                      </tr>
                    ) : (
                      mappings.map((m) => {
                        const opts = getTargetOptions(m.type);
                        const isLive = Boolean(mqttStatusByTarget[m.targetId]?.active && m.lastUpdated && Date.now() - m.lastUpdated <= 15000);
                        return (
                          <tr key={m.id} className="hover:bg-slate-800/30">
                            <td className="px-2.5 py-2 text-center">
                              <span
                                title={isLive ? 'Menerima data aktif' : 'Menunggu data'}
                                className={`inline-block h-2 w-2 rounded-full ${
                                  isLive ? 'hydro-mqtt-live-dot' : 'hydro-mqtt-idle-dot'
                                }`}
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={m.brokerId}
                                onChange={(e) =>
                                  handleEditMapping(m.id, { brokerId: e.target.value })
                                }
                                className="rounded border border-slate-800 bg-[#070B12] px-1.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                              >
                                {brokers.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="text"
                                value={m.topic}
                                onChange={(e) =>
                                  handleEditMapping(m.id, { topic: e.target.value })
                                }
                                className="w-full min-w-[180px] rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-200 hover:border-slate-700 focus:border-cyan-500 focus:bg-[#070B12] focus:outline-none"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="text"
                                value={m.jsonKey ?? ''}
                                placeholder="—"
                                onChange={(e) =>
                                  handleEditMapping(m.id, {
                                    jsonKey: e.target.value.trim() || undefined,
                                  })
                                }
                                className="w-24 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-cyan-300 placeholder:text-slate-600 hover:border-slate-700 focus:border-cyan-500 focus:bg-[#070B12] focus:outline-none"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={m.type}
                                onChange={(e) =>
                                  handleEditMapping(m.id, {
                                    type: e.target.value as MqttMappingType,
                                  })
                                }
                                className="rounded border border-slate-800 bg-[#070B12] px-1.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                              >
                                {Object.entries(MAPPING_TYPE_LABELS).map(([k, label]) => (
                                  <option key={k} value={k}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={m.targetId}
                                onChange={(e) =>
                                  handleEditMapping(m.id, { targetId: e.target.value })
                                }
                                className="rounded border border-slate-800 bg-[#070B12] px-1.5 py-1 font-mono text-xs text-cyan-300 focus:border-cyan-500 focus:outline-none"
                              >
                                {opts.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.id}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono text-slate-200">
                              {m.lastValue !== undefined ? m.lastValue.toFixed(2) : '—'}
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteMapping(m.id)}
                                aria-label={`Hapus binding ${m.topic}`}
                                className="rounded p-1 text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400">
                Tip: Jika <code className="text-slate-300">JSON Key</code> dikosongkan, pesan dianggap angka murni (<code className="text-slate-300">3.5</code>) atau status (<code className="text-slate-300">ON</code>/<code className="text-slate-300">OFF</code>). Mendukung key bertingkat seperti <code className="text-slate-300">data.level</code>.
              </p>
            </div>
          )}

          {activeSubTab === 'logs' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  60 pesan telemetri terakhir dari seluruh broker aktif
                </span>
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Bersihkan Log
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto rounded-md border border-slate-800 bg-[#070B12] font-mono text-[11px]">
                {logs.length === 0 ? (
                  <div className="p-6 text-center font-sans text-xs text-slate-500">
                    Belum ada pesan telemetri diterima. Klik &ldquo;Simulasi Data Sensor (Dummy)&rdquo; atau hubungkan salah satu broker.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80">
                    {logs.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 px-3 py-1.5"
                      >
                        <div className="min-w-0 truncate">
                          <span className="text-slate-500">
                            {new Date(entry.timestamp).toLocaleTimeString('id-ID')}
                          </span>{' '}
                          <span
                            className={
                              entry.source === 'dummy'
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                            }
                          >
                            [{entry.brokerName || (entry.source === 'dummy' ? 'DUMMY' : 'MQTT')}]
                          </span>{' '}
                          <span className="text-slate-200">{entry.topic}</span>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="text-cyan-400">{entry.rawPayload}</span>
                          {entry.parsedValue !== null && (
                            <span className="ml-1.5 text-emerald-300">
                              = {entry.parsedValue}
                            </span>
                          )}
                          {entry.targetId && (
                            <span className="ml-2 text-slate-500">→ {entry.targetId}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
