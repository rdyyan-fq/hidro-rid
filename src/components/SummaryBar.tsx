import { AlertTriangle, CheckCircle2, Radio } from 'lucide-react';
import type { SimulationResult } from '../types/network';

interface SummaryBarProps {
  simulation: SimulationResult;
  connectedBrokerCount: number;
  totalBrokerCount: number;
  connectingBrokerCount: number;
  errorBrokerCount: number;
  dummyActive: boolean;
  bufferedCount: number;
  onOpenAnomalies: () => void;
  onOpenMqttModal: () => void;
}

export default function SummaryBar({
  simulation,
  connectedBrokerCount,
  totalBrokerCount,
  connectingBrokerCount,
  errorBrokerCount,
  dummyActive,
  bufferedCount,
  onOpenAnomalies,
  onOpenMqttModal,
}: SummaryBarProps) {
  const { summary, anomalies } = simulation;
  const criticalCount = anomalies.filter((a) => a.severity === 'critical').length;

  const mqttLabel =
    connectedBrokerCount > 0
      ? `MQTT ${connectedBrokerCount}/${totalBrokerCount} Broker`
      : connectingBrokerCount > 0
        ? 'Menghubungkan Broker...'
        : errorBrokerCount > 0
          ? 'MQTT Error'
          : dummyActive
            ? 'Sensor Dummy Aktif'
            : `MQTT 0/${totalBrokerCount} Broker`;

  const mqttTone =
    connectedBrokerCount > 0 || dummyActive
      ? 'text-emerald-400'
      : connectingBrokerCount > 0
        ? 'text-amber-400'
        : errorBrokerCount > 0
          ? 'text-red-400'
          : 'text-slate-400';

  return (
    <footer className="z-20 flex h-11 shrink-0 items-center justify-between gap-4 overflow-x-auto border-t border-slate-800 bg-[#0B111D] px-4 text-xs">
      <div className="flex shrink-0 items-center gap-4">
        {/* Simulation Convergence Status */}
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <CheckCircle2
            className={`h-3.5 w-3.5 ${
              simulation.converged ? 'text-emerald-400' : 'text-amber-400'
            }`}
          />
          <span className="font-medium text-slate-200">
            {simulation.converged ? 'Simulasi Konvergen' : 'Iterasi Maksimal'}
          </span>
          <span className="font-mono text-slate-500">
            ({simulation.iterations} iter · {simulation.solveTimeMs}ms)
          </span>
        </div>

        <span className="text-slate-700" aria-hidden="true">
          |
        </span>

        {/* MQTT Telemetry Status */}
        <button
          type="button"
          onClick={onOpenMqttModal}
          className="flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-slate-100"
        >
          <Radio className={`h-3.5 w-3.5 ${mqttTone}`} />
          <span className={`font-medium ${mqttTone}`}>{mqttLabel}</span>
          {bufferedCount > 0 && (
            <span className="font-mono text-slate-400">· buf {bufferedCount}</span>
          )}
        </button>

        <span className="text-slate-700" aria-hidden="true">
          |
        </span>

        {/* Counts */}
        <div className="flex items-center gap-2 whitespace-nowrap text-slate-400">
          <span>
            Node <strong className="font-mono text-slate-200">{summary.nodeCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Pipa <strong className="font-mono text-slate-200">{summary.pipeCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Pompa <strong className="font-mono text-slate-200">{summary.pumpCount}</strong>
          </span>
        </div>
      </div>

      {/* Right Hydraulic KPIs & Anomalies */}
      <div className="flex shrink-0 items-center gap-4">
        <div className="flex items-center gap-3 whitespace-nowrap text-slate-400">
          <span>
            Total Demand{' '}
            <strong className="font-mono text-cyan-400">
              {summary.totalDemandLps.toFixed(1)} L/s
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Tekanan{' '}
            <strong
              className={`font-mono ${
                (summary.minPressureBar ?? 1) < 1 ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {summary.minPressureBar !== null ? `${summary.minPressureBar.toFixed(2)}` : '—'}
            </strong>
            <span className="mx-1 text-slate-600">/</span>
            <strong className="font-mono text-slate-200">
              {summary.maxPressureBar !== null ? `${summary.maxPressureBar.toFixed(2)}` : '—'} bar
            </strong>
          </span>
        </div>

        <span className="text-slate-700" aria-hidden="true">
          |
        </span>

        <button
          type="button"
          onClick={onOpenAnomalies}
          className={`flex items-center gap-1.5 whitespace-nowrap font-medium transition-colors ${
            criticalCount > 0
              ? 'text-red-400 hover:text-red-300'
              : anomalies.length > 0
                ? 'text-amber-400 hover:text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>
            {anomalies.length === 0
              ? '0 Anomali'
              : `${anomalies.length} Anomali${criticalCount > 0 ? ` (${criticalCount} Kritis)` : ''}`}
          </span>
        </button>
      </div>
    </footer>
  );
}
