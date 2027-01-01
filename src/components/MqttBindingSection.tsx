import { Radio, Trash2 } from 'lucide-react';
import type {
  MqttBrokerProfile,
  MqttConnectionState,
  MqttMappingType,
  MqttTopicMapping,
} from '../types/network';

interface BindingFieldSpec {
  type: MqttMappingType;
  label: string;
  topicPlaceholder: string;
  jsonKeyPlaceholder: string;
  unitLabel: string;
}

function getBindingFields(
  elementType: 'tank' | 'junction' | 'reservoir' | 'pipe' | 'pump',
  targetId: string
): BindingFieldSpec[] {
  if (elementType === 'tank') {
    return [
      {
        type: 'tank_level',
        label: 'MQTT Topic Level Air',
        topicPlaceholder: `hydrotwin/dma01/tank/${targetId}/level`,
        jsonKeyPlaceholder: 'mis. level',
        unitLabel: 'm',
      },
    ];
  }
  if (elementType === 'junction') {
    return [
      {
        type: 'junction_demand',
        label: 'MQTT Topic Flow/Demand',
        topicPlaceholder: `hydrotwin/dma01/junction/${targetId}/demand`,
        jsonKeyPlaceholder: 'mis. demand',
        unitLabel: 'L/s',
      },
      {
        type: 'pressure_sensor',
        label: 'MQTT Topic Pressure Sensor',
        topicPlaceholder: `hydrotwin/dma01/sensor/${targetId}/pressure`,
        jsonKeyPlaceholder: 'mis. pressure',
        unitLabel: 'bar',
      },
    ];
  }
  if (elementType === 'reservoir') {
    return [
      {
        type: 'reservoir_head',
        label: 'MQTT Topic Head/Elevasi Air',
        topicPlaceholder: `hydrotwin/dma01/reservoir/${targetId}/head`,
        jsonKeyPlaceholder: 'mis. head',
        unitLabel: 'm',
      },
    ];
  }
  return [
    {
      type: 'link_status',
      label: 'MQTT Topic Status (ON/OFF)',
      topicPlaceholder: `hydrotwin/dma01/${elementType}/${targetId}/status`,
      jsonKeyPlaceholder: 'mis. status',
      unitLabel: '0/1',
    },
  ];
}

interface MqttBindingSectionProps {
  targetId: string;
  elementType: 'tank' | 'junction' | 'reservoir' | 'pipe' | 'pump';
  brokers: MqttBrokerProfile[];
  brokerStates: Record<string, MqttConnectionState>;
  mappings: MqttTopicMapping[];
  onUpsertBinding: (
    targetId: string,
    type: MqttMappingType,
    patch: { brokerId?: string; topic?: string; jsonKey?: string }
  ) => void;
  onRemoveBinding: (targetId: string, type: MqttMappingType) => void;
  onOpenMqttManager: () => void;
}

export default function MqttBindingSection({
  targetId,
  elementType,
  brokers,
  brokerStates,
  mappings,
  onUpsertBinding,
  onRemoveBinding,
  onOpenMqttManager,
}: MqttBindingSectionProps) {
  const fields = getBindingFields(elementType, targetId);
  const defaultBrokerId = brokers[0]?.id || '';
  const now = Date.now();

  return (
    <div className="space-y-3 border-t border-slate-800 pt-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Radio className="h-3.5 w-3.5 text-emerald-400" />
          <span>MQTT Telemetry Binding</span>
        </div>
        <button
          type="button"
          onClick={onOpenMqttManager}
          className="text-[11px] font-medium text-cyan-400 hover:underline"
        >
          Kelola Broker
        </button>
      </div>

      {brokers.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-700 bg-[#070B12] p-3 text-xs text-slate-400">
          Belum ada broker MQTT. Tambahkan profil di{' '}
          <button
            type="button"
            onClick={onOpenMqttManager}
            className="text-cyan-400 hover:underline"
          >
            MQTT Broker Manager
          </button>
          .
        </div>
      ) : (
        <div className="space-y-3">
          {fields.map((spec) => {
            const binding = mappings.find(
              (m) => m.targetId === targetId && m.type === spec.type
            );
            const selectedBrokerId =
              binding?.brokerId && brokers.some((b) => b.id === binding.brokerId)
                ? binding.brokerId
                : defaultBrokerId;
            const brokerState = brokerStates[selectedBrokerId] ?? 'disconnected';
            const hasTopic = Boolean(binding?.topic.trim());
            const isActiveReceiving = Boolean(
              hasTopic &&
                binding?.lastUpdated !== undefined &&
                now - binding.lastUpdated <= 15000
            );

            return (
              <div
                key={spec.type}
                className="space-y-2 rounded-md border border-slate-800 bg-[#070B12] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-300">
                    {spec.label}
                  </span>
                  {binding && (
                    <button
                      type="button"
                      onClick={() => onRemoveBinding(targetId, spec.type)}
                      title="Hapus binding topik MQTT ini"
                      className="rounded p-1 text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* Broker Selector */}
                <label className="block">
                  <span className="text-[10px] text-slate-500">Broker</span>
                  <select
                    value={selectedBrokerId}
                    onChange={(e) =>
                      onUpsertBinding(targetId, spec.type, {
                        brokerId: e.target.value,
                        topic: binding?.topic ?? '',
                        jsonKey: binding?.jsonKey ?? '',
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-700/80 bg-[#0B111D] px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  >
                    {brokers.map((b) => {
                      const st = brokerStates[b.id] ?? 'disconnected';
                      const suffix =
                        st === 'connected'
                          ? ' · Aktif'
                          : st === 'connecting'
                            ? ' · Menghubungkan...'
                            : st === 'error'
                              ? ' · Error'
                              : '';
                      return (
                        <option key={b.id} value={b.id}>
                          {b.name}
                          {suffix}
                        </option>
                      );
                    })}
                  </select>
                </label>

                {/* Topic Input */}
                <label className="block">
                  <span className="text-[10px] text-slate-500">Topik MQTT</span>
                  <input
                    type="text"
                    value={binding?.topic ?? ''}
                    placeholder={spec.topicPlaceholder}
                    onChange={(e) =>
                      onUpsertBinding(targetId, spec.type, {
                        brokerId: selectedBrokerId,
                        topic: e.target.value,
                        jsonKey: binding?.jsonKey ?? '',
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-700/80 bg-[#0B111D] px-2 py-1 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </label>

                {/* Optional JSON Key */}
                <label className="block">
                  <span className="text-[10px] text-slate-500">
                    JSON Key (opsional — kosongkan jika angka murni)
                  </span>
                  <input
                    type="text"
                    value={binding?.jsonKey ?? ''}
                    placeholder={spec.jsonKeyPlaceholder}
                    onChange={(e) =>
                      onUpsertBinding(targetId, spec.type, {
                        brokerId: selectedBrokerId,
                        topic: binding?.topic ?? '',
                        jsonKey: e.target.value,
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-700/80 bg-[#0B111D] px-2 py-1 font-mono text-[11px] text-cyan-300 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </label>

                {/* Live Subscribe & Data Status */}
                {hasTopic && (
                  <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${
                          isActiveReceiving
                            ? 'hydro-mqtt-live-dot'
                            : brokerState === 'connected'
                              ? 'hydro-mqtt-idle-dot'
                              : 'bg-slate-600'
                        }`}
                      />
                      <span
                        className={
                          isActiveReceiving
                            ? 'font-medium text-emerald-400'
                            : brokerState === 'connected'
                              ? 'text-slate-400'
                              : 'text-slate-500'
                        }
                      >
                        {isActiveReceiving
                          ? 'Menerima data aktif'
                          : brokerState === 'connected'
                            ? 'Auto-subscribed · menunggu data'
                            : 'Broker belum terhubung'}
                      </span>
                    </div>
                    {binding?.lastValue !== undefined && (
                      <span className="font-mono text-emerald-300">
                        {spec.type === 'link_status'
                          ? binding.lastValue > 0
                            ? elementType === 'pump'
                              ? 'ON'
                              : 'OPEN'
                            : elementType === 'pump'
                              ? 'OFF'
                              : 'CLOSED'
                          : `${binding.lastValue.toFixed(2)} ${spec.unitLabel}`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
