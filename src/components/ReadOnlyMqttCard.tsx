import { Radio } from 'lucide-react';
import type {
  MqttBrokerProfile,
  MqttConnectionState,
  MqttMappingType,
  MqttTopicMapping,
} from '../types/network';

const TYPE_LABEL: Record<MqttMappingType, string> = {
  tank_level: 'Level Air',
  junction_demand: 'Flow / Demand',
  pressure_sensor: 'Pressure Sensor',
  reservoir_head: 'Head / Muka Air',
  link_status: 'Status (ON/OFF)',
};

const TYPE_UNIT: Record<MqttMappingType, string> = {
  tank_level: 'm',
  junction_demand: 'L/s',
  pressure_sensor: 'bar',
  reservoir_head: 'm',
  link_status: '',
};

interface ReadOnlyMqttCardProps {
  targetId: string;
  elementType: 'tank' | 'junction' | 'reservoir' | 'pipe' | 'pump';
  brokers: MqttBrokerProfile[];
  brokerStates: Record<string, MqttConnectionState>;
  mappings: MqttTopicMapping[];
  hudTheme?: 'dark' | 'light';
}

export default function ReadOnlyMqttCard({
  targetId,
  elementType,
  brokers,
  brokerStates,
  mappings,
  hudTheme = 'dark',
}: ReadOnlyMqttCardProps) {
  const isDark = hudTheme === 'dark';
  const bound = mappings.filter((m) => m.targetId === targetId && m.topic.trim());
  const now = Date.now();

  return (
    <div
      className={`space-y-2.5 border-t pt-4 ${
        isDark ? 'border-white/10' : 'border-slate-900/10'
      }`}
    >
      <div
        className={`flex items-center gap-1.5 text-xs font-semibold ${
          isDark ? 'text-slate-200' : 'text-slate-800'
        }`}
      >
        <Radio className={`h-3.5 w-3.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
        <span>Status Telemetri MQTT</span>
      </div>

      {bound.length === 0 ? (
        <div
          className={`rounded-xl border px-3 py-2.5 text-[11px] ${
            isDark
              ? 'border-white/10 bg-slate-950/50 text-slate-400'
              : 'border-slate-900/10 bg-slate-100/80 text-slate-500'
          }`}
        >
          Tidak ada tag topik MQTT yang terhubung ke elemen ini.
        </div>
      ) : (
        <div className="space-y-2">
          {bound.map((m) => {
            const broker = brokers.find((b) => b.id === m.brokerId);
            const st = brokerStates[m.brokerId] ?? 'disconnected';
            const isActive =
              m.lastUpdated !== undefined && now - m.lastUpdated <= 15000;
            const formattedValue =
              m.lastValue === undefined
                ? '—'
                : m.type === 'link_status'
                  ? m.lastValue > 0
                    ? elementType === 'pump'
                      ? 'ON'
                      : 'OPEN'
                    : elementType === 'pump'
                      ? 'OFF'
                      : 'CLOSED'
                  : `${m.lastValue.toFixed(2)} ${TYPE_UNIT[m.type]}`;

            return (
              <div
                key={m.id}
                className={`space-y-1.5 rounded-xl border p-2.5 text-xs ${
                  isDark
                    ? 'border-white/10 bg-slate-950/50'
                    : 'border-slate-900/10 bg-slate-100/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        isActive
                          ? 'hydro-mqtt-live-dot'
                          : st === 'connected'
                            ? 'hydro-mqtt-idle-dot'
                            : isDark
                              ? 'bg-slate-600'
                              : 'bg-slate-400'
                      }`}
                    />
                    <span className={`font-medium ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                      {TYPE_LABEL[m.type]}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      isDark ? 'text-emerald-300' : 'text-emerald-700'
                    }`}
                  >
                    {formattedValue}
                  </span>
                </div>

                <div
                  className={`truncate font-mono text-[10px] ${
                    isDark ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {m.topic}
                </div>

                <div
                  className={`flex items-center justify-between text-[10px] ${
                    isDark ? 'text-slate-500' : 'text-slate-500'
                  }`}
                >
                  <span>
                    {broker?.name || m.brokerId}
                    {m.jsonKey ? ` · key: ${m.jsonKey}` : ''}
                  </span>
                  <span
                    className={
                      isActive
                        ? isDark
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isDark
                          ? 'text-slate-400'
                          : 'text-slate-500'
                    }
                  >
                    {isActive
                      ? 'Aktif'
                      : st === 'connected'
                        ? 'Menunggu data'
                        : 'Broker terputus'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
