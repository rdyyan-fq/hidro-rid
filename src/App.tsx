import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Download,
  FileUp,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Play,
  Radio,
  Zap,
} from 'lucide-react';
import { runHydraulicSimulation } from './engine/hydraulicEngine.js';
import {
  createSampleNetwork,
  DEFAULT_MQTT_BROKERS,
  DEFAULT_MQTT_MAPPINGS,
  DEFAULT_MQTT_SETTINGS,
} from './data/sampleNetwork';
import type {
  AppMode,
  BasemapStyle,
  EditorTool,
  HydraulicLink,
  HydraulicNetwork,
  HydraulicNode,
  JunctionPressurePoint,
  MqttBrokerProfile,
  MqttMappingType,
  MqttSettings,
  MqttTopicMapping,
  SimulationResult,
} from './types/network';
import {
  haversinePolylineLengthMeters,
  isValidLatLng,
  sanitizeVertices,
} from './utils/geo';
import {
  exportEpanetInp,
  parseEpanetInp,
  parseNetworkJson,
} from './utils/inpParser';
import {
  loadWorkspaceFromStorage,
  saveWorkspaceToStorage,
} from './utils/storage';
import AlarmPanelDrawer, { type AlarmDrawerItem } from './components/AlarmPanelDrawer';
import DashboardHudHeader, { type HudTheme } from './components/DashboardHudHeader';
import DashboardKpiDock from './components/DashboardKpiDock';
import EditorToolbar from './components/EditorToolbar';
import FloatingInspectorCard, {
  type FloatingPanelView,
} from './components/FloatingInspectorCard';
import InspectorSidebar, { type InspectorTab } from './components/InspectorSidebar';
import MapErrorBoundary from './components/MapErrorBoundary';
import MqttModal from './components/MqttModal';
import NetworkMap, { type SelectionTarget } from './components/NetworkMap';
import SummaryBar from './components/SummaryBar';
import {
  useMqttTelemetry,
  type BufferedTelemetryUpdate,
} from './hooks/useMqttTelemetry';

function nextElementId(prefix: string, existingIds: string[]): string {
  const used = new Set(existingIds);
  let num = 1;
  while (used.has(`${prefix}-${num}`)) {
    num++;
  }
  return `${prefix}-${num}`;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [initialWorkspace] = useState(() => loadWorkspaceFromStorage());
  const [network, setNetwork] = useState<HydraulicNetwork>(
    () => initialWorkspace?.network ?? createSampleNetwork()
  );
  const [pressureSensors, setPressureSensors] = useState<Record<string, number>>({});
  const [mqttBrokers, setMqttBrokers] = useState<MqttBrokerProfile[]>(() =>
    initialWorkspace && initialWorkspace.mqttBrokers.length > 0
      ? initialWorkspace.mqttBrokers
      : DEFAULT_MQTT_BROKERS
  );
  const [mqttSettings, setMqttSettings] = useState<MqttSettings>(
    () => initialWorkspace?.mqttSettings ?? DEFAULT_MQTT_SETTINGS
  );
  const [mqttMappings, setMqttMappings] = useState<MqttTopicMapping[]>(() =>
    initialWorkspace ? initialWorkspace.mqttMappings : DEFAULT_MQTT_MAPPINGS
  );

  const [autoRun, setAutoRun] = useState(true);
  const [simulation, setSimulation] = useState<SimulationResult>(() =>
    runHydraulicSimulation(initialWorkspace?.network ?? createSampleNetwork(), {
      pressureSensors: {},
      anomalyThresholdBar:
        initialWorkspace?.mqttSettings.anomalyThresholdBar ??
        DEFAULT_MQTT_SETTINGS.anomalyThresholdBar,
    })
  );
  const [hasUnsolvedChanges, setHasUnsolvedChanges] = useState(false);

  const [appMode, setAppMode] = useState<AppMode>('dashboard');
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [basemap, setBasemap] = useState<BasemapStyle>(
    () => initialWorkspace?.basemap ?? 'dark'
  );
  const [hudTheme, setHudTheme] = useState<HudTheme>(() => {
    const bm = initialWorkspace?.basemap ?? 'dark';
    return bm === 'osm' || bm === 'topo' ? 'light' : 'dark';
  });
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [floatingPanelOpen, setFloatingPanelOpen] = useState(false);
  const [floatingPanelView, setFloatingPanelView] =
    useState<FloatingPanelView>('inspector');
  const [demandHistory, setDemandHistory] = useState<number[]>(() => {
    const initSim = runHydraulicSimulation(
      initialWorkspace?.network ?? createSampleNetwork(),
      {
        pressureSensors: {},
        anomalyThresholdBar:
          initialWorkspace?.mqttSettings.anomalyThresholdBar ??
          DEFAULT_MQTT_SETTINGS.anomalyThresholdBar,
      }
    );
    return [initSim.summary.totalDemandLps];
  });
  const [pressureHistoryByNode, setPressureHistoryByNode] = useState<
    Record<string, JunctionPressurePoint[]>
  >(() => {
    const initSim = runHydraulicSimulation(
      initialWorkspace?.network ?? createSampleNetwork(),
      {
        pressureSensors: {},
        anomalyThresholdBar:
          initialWorkspace?.mqttSettings.anomalyThresholdBar ??
          DEFAULT_MQTT_SETTINGS.anomalyThresholdBar,
      }
    );
    const map: Record<string, JunctionPressurePoint[]> = {};
    for (const res of Object.values(initSim.nodes)) {
      if (res.type === 'junction' && res.connected) {
        map[res.id] = [
          {
            timestamp: initSim.timestamp,
            simBar: res.pressureBar,
            ...(res.sensorPressureBar !== undefined
              ? { sensorBar: res.sensorPressureBar }
              : {}),
          },
        ];
      }
    }
    return map;
  });
  const alarmFirstSeenRef = useRef<Map<string, number>>(new Map());
  const [alarmItems, setAlarmItems] = useState<AlarmDrawerItem[]>([]);
  const [alarmDrawerOpen, setAlarmDrawerOpen] = useState(false);
  const [mqttModalOpen, setMqttModalOpen] = useState(false);
  const [ioMenuOpen, setIoMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    tone: 'info' | 'error';
  } | null>(null);

  const [focusRequest, setFocusRequest] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);
  const [fitBoundsSeq, setFitBoundsSeq] = useState(0);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const inpInputRef = useRef<HTMLInputElement | null>(null);
  const ioMenuRef = useRef<HTMLDivElement | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;
  const appModeRef = useRef<AppMode>(appMode);
  appModeRef.current = appMode;

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToastMessage({ text, tone });
  }, []);

  const handleChangeBasemap = useCallback((nextBasemap: BasemapStyle) => {
    setBasemap(nextBasemap);
    setHudTheme(nextBasemap === 'osm' || nextBasemap === 'topo' ? 'light' : 'dark');
  }, []);

  const handleSwitchMode = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === appModeRef.current) return;
      if (appModeRef.current === 'edit' && nextMode === 'dashboard') {
        const saved = saveWorkspaceToStorage({
          network: networkRef.current,
          mqttBrokers,
          mqttSettings,
          mqttMappings,
          basemap,
          savedAt: Date.now(),
        });
        setActiveTool('select');
        setIoMenuOpen(false);
        setMqttModalOpen(false);
        setAppMode('dashboard');
        showToast(
          saved
            ? 'Mode Dashboard aktif. Perubahan jaringan otomatis disimpan ke browser.'
            : 'Mode Dashboard aktif (gagal menyimpan ke localStorage browser).',
          saved ? 'info' : 'error'
        );
      } else {
        setAlarmDrawerOpen(false);
        setAppMode('edit');
        showToast('Mode Edit aktif. Toolbar gambar, drag node, dan MQTT Broker siap digunakan.');
      }
    },
    [basemap, mqttBrokers, mqttMappings, mqttSettings, showToast]
  );

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3600);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  // Close Import/Export dropdown on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ioMenuRef.current && !ioMenuRef.current.contains(e.target as Node)) {
        setIoMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Keyboard shortcuts for editor tools (only active in Edit Mode when not typing)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (appModeRef.current !== 'edit') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('select');
      else if (key === 'j') setActiveTool('add-junction');
      else if (key === 't') setActiveTool('add-tank');
      else if (key === 'r') setActiveTool('add-reservoir');
      else if (key === 'p') setActiveTool('add-pipe');
      else if (key === 'm') setActiveTool('add-pump');
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Run hydraulic simulation automatically when Auto-Run is enabled
  const runSolverNow = useCallback(() => {
    const nextSim = runHydraulicSimulation(network, {
      pressureSensors,
      anomalyThresholdBar: mqttSettings.anomalyThresholdBar,
    });
    setSimulation(nextSim);
    setHasUnsolvedChanges(false);
  }, [network, pressureSensors, mqttSettings.anomalyThresholdBar]);

  useEffect(() => {
    if (autoRun) {
      const nextSim = runHydraulicSimulation(network, {
        pressureSensors,
        anomalyThresholdBar: mqttSettings.anomalyThresholdBar,
      });
      setSimulation(nextSim);
      setHasUnsolvedChanges(false);
    } else {
      setHasUnsolvedChanges(true);
    }
  }, [network, pressureSensors, mqttSettings.anomalyThresholdBar, autoRun]);

  // Append real demand history, per-junction pressure trend history (max 30), and stable alarm timestamps
  useEffect(() => {
    const val = simulation.summary.totalDemandLps;
    if (Number.isFinite(val)) {
      setDemandHistory((prev) => {
        const next = [...prev, val];
        return next.length > 24 ? next.slice(next.length - 24) : next;
      });
    }

    const nowTs = simulation.timestamp;
    setPressureHistoryByNode((prev) => {
      const next: Record<string, JunctionPressurePoint[]> = { ...prev };
      for (const res of Object.values(simulation.nodes)) {
        if (res.type !== 'junction' || !res.connected) continue;
        const existing = next[res.id] ?? [];
        const pt: JunctionPressurePoint = {
          timestamp: nowTs,
          simBar: res.pressureBar,
          ...(res.sensorPressureBar !== undefined
            ? { sensorBar: res.sensorPressureBar }
            : {}),
        };
        const updated = [...existing, pt];
        next[res.id] = updated.length > 30 ? updated.slice(updated.length - 30) : updated;
      }
      return next;
    });

    const seenMap = alarmFirstSeenRef.current;
    const activeIds = new Set(simulation.anomalies.map((a) => a.id));
    for (const existingId of Array.from(seenMap.keys())) {
      if (!activeIds.has(existingId)) {
        seenMap.delete(existingId);
      }
    }
    const items: AlarmDrawerItem[] = simulation.anomalies.map((a) => {
      let triggeredAt = seenMap.get(a.id);
      if (triggeredAt === undefined) {
        triggeredAt = a.timestamp ?? nowTs;
        seenMap.set(a.id, triggeredAt);
      }
      return {
        ...a,
        triggeredAt,
      };
    });
    setAlarmItems(items);
  }, [simulation]);

  // Apply throttled batch of MQTT / dummy sensor telemetry updates
  const handleFlushTelemetryBatch = useCallback((updates: BufferedTelemetryUpdate[]) => {
    const sensorUpdates: Record<string, number> = {};
    const nodePatches = new Map<
      string,
      { type: 'tank_level' | 'junction_demand' | 'reservoir_head'; value: number }
    >();
    const linkPatches = new Map<string, number>();

    for (const u of updates) {
      if (u.type === 'pressure_sensor') {
        sensorUpdates[u.targetId] = u.value;
      } else if (
        u.type === 'tank_level' ||
        u.type === 'junction_demand' ||
        u.type === 'reservoir_head'
      ) {
        nodePatches.set(u.targetId, { type: u.type, value: u.value });
      } else if (u.type === 'link_status') {
        linkPatches.set(u.targetId, u.value);
      }
    }

    if (Object.keys(sensorUpdates).length > 0) {
      setPressureSensors((prev) => ({ ...prev, ...sensorUpdates }));
    }

    if (nodePatches.size > 0 || linkPatches.size > 0) {
      setNetwork((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          const patch = nodePatches.get(n.id);
          if (!patch) return n;
          if (patch.type === 'tank_level' && n.type === 'tank') {
            const clamped = Math.min(n.maxLevel, Math.max(n.minLevel, patch.value));
            return { ...n, initialLevel: Number(clamped.toFixed(2)) };
          }
          if (patch.type === 'junction_demand' && n.type === 'junction') {
            return { ...n, baseDemand: Math.max(0, Number(patch.value.toFixed(2))) };
          }
          if (patch.type === 'reservoir_head' && n.type === 'reservoir') {
            return { ...n, head: Math.max(0, Number(patch.value.toFixed(2))) };
          }
          return n;
        }),
        links: prev.links.map((l) => {
          if (!linkPatches.has(l.id)) return l;
          const v = linkPatches.get(l.id)!;
          if (l.type === 'pump') {
            return { ...l, status: v > 0 ? 'ON' : 'OFF' };
          }
          return { ...l, status: v > 0 ? 'OPEN' : 'CLOSED' };
        }),
      }));
    }

    // Record last received values in topic mapping table
    const updateByMappingId = new Map(updates.map((u) => [u.mappingId, u]));
    setMqttMappings((prev) =>
      prev.map((m) => {
        const hit = updateByMappingId.get(m.id);
        if (!hit) return m;
        return { ...m, lastValue: hit.value, lastUpdated: hit.timestamp };
      })
    );
  }, []);

  const mqttTelemetry = useMqttTelemetry({
    brokers: mqttBrokers,
    settings: mqttSettings,
    mappings: mqttMappings,
    network,
    onFlushBatch: handleFlushTelemetryBatch,
  });

  // Centralized Broker Manager handlers
  const handleAddBroker = useCallback(() => {
    const id = `broker-${Date.now()}`;
    const idx = mqttBrokers.length + 1;
    const nextBroker: MqttBrokerProfile = {
      id,
      name: `Broker ${idx}`,
      brokerUrl: 'wss://broker.emqx.io:8084/mqtt',
      clientId: `hydrotwin_b${idx}_${Math.random().toString(16).slice(2, 6)}`,
      username: '',
      password: '',
    };
    setMqttBrokers((prev) => [...prev, nextBroker]);
  }, [mqttBrokers.length]);

  const handleUpdateBroker = useCallback(
    (brokerId: string, patch: Partial<MqttBrokerProfile>) => {
      setMqttBrokers((prev) =>
        prev.map((b) => (b.id === brokerId ? { ...b, ...patch } : b))
      );
    },
    []
  );

  const handleDeleteBroker = useCallback(
    (brokerId: string) => {
      if (mqttBrokers.length <= 1) return;
      mqttTelemetry.disconnectBroker(brokerId);
      const fallbackId = mqttBrokers.find((b) => b.id !== brokerId)?.id || '';
      setMqttBrokers((prev) => prev.filter((b) => b.id !== brokerId));
      setMqttMappings((prev) =>
        prev.map((m) =>
          m.brokerId === brokerId ? { ...m, brokerId: fallbackId } : m
        )
      );
      showToast('Profil broker dihapus. Binding terkait dipindahkan ke broker lain.');
    },
    [mqttBrokers, mqttTelemetry, showToast]
  );

  // Per-element MQTT Telemetry Binding handlers (used directly inside Inspector Property Panel)
  const handleUpsertMqttBinding = useCallback(
    (
      targetId: string,
      type: MqttMappingType,
      patch: { brokerId?: string; topic?: string; jsonKey?: string }
    ) => {
      setMqttMappings((prev) => {
        const idx = prev.findIndex(
          (m) => m.targetId === targetId && m.type === type
        );
        if (idx >= 0) {
          const existing = prev[idx];
          const updated: MqttTopicMapping = {
            ...existing,
            brokerId: patch.brokerId ?? existing.brokerId,
            topic: patch.topic !== undefined ? patch.topic : existing.topic,
            jsonKey:
              patch.jsonKey !== undefined
                ? patch.jsonKey
                : existing.jsonKey,
          };
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
        const defaultBrokerId = patch.brokerId || mqttBrokers[0]?.id || '';
        if (!defaultBrokerId) return prev;
        return [
          ...prev,
          {
            id: `map-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
            brokerId: defaultBrokerId,
            topic: patch.topic ?? '',
            type,
            targetId,
            jsonKey: patch.jsonKey,
          },
        ];
      });
    },
    [mqttBrokers]
  );

  const handleRemoveMqttBinding = useCallback(
    (targetId: string, type: MqttMappingType) => {
      setMqttMappings((prev) =>
        prev.filter((m) => !(m.targetId === targetId && m.type === type))
      );
    },
    []
  );

  // Network Editing Handlers (guarded to Edit Mode only)
  const handleAddNode = useCallback(
    (type: 'junction' | 'tank' | 'reservoir', lat: number, lng: number) => {
      if (appModeRef.current !== 'edit') return;
      if (!isValidLatLng(lat, lng)) {
        showToast('Koordinat node tidak valid.', 'error');
        return;
      }
      const rLat = Number(lat.toFixed(6));
      const rLng = Number(lng.toFixed(6));

      const currentNodes = networkRef.current.nodes;
      const existingIds = currentNodes.map((n) => n.id);
      let newNode: HydraulicNode;
      if (type === 'reservoir') {
        newNode = {
          id: nextElementId('R', existingIds),
          type: 'reservoir',
          lat: rLat,
          lng: rLng,
          head: 95,
        };
      } else if (type === 'tank') {
        newNode = {
          id: nextElementId('T', existingIds),
          type: 'tank',
          lat: rLat,
          lng: rLng,
          elevation: 98,
          initialLevel: 5,
          minLevel: 1,
          maxLevel: 10,
          diameter: 12,
          geometryType: 'circular',
          tankShape: 'circular',
        };
      } else {
        newNode = {
          id: nextElementId('J', existingIds),
          type: 'junction',
          lat: rLat,
          lng: rLng,
          elevation: 78,
          baseDemand: 8,
          demandMultiplier: 1.0,
          minPressureBar: 0.2,
        };
      }

      setNetwork((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
      setSelection({ kind: 'node', id: newNode.id });
      setInspectorTab('properties');
    },
    [showToast]
  );

  const handleAddLink = useCallback(
    (
      type: 'pipe' | 'pump',
      startNodeId: string,
      endNodeId: string,
      vertices?: [number, number][]
    ) => {
      if (appModeRef.current !== 'edit') return;
      if (!startNodeId || !endNodeId || startNodeId === endNodeId) {
        showToast('Node awal dan node akhir tidak boleh sama.', 'error');
        return;
      }

      const prev = networkRef.current;
      const start = prev.nodes.find((n) => n.id === startNodeId);
      const end = prev.nodes.find((n) => n.id === endNodeId);
      if (
        !start ||
        !end ||
        !isValidLatLng(start.lat, start.lng) ||
        !isValidLatLng(end.lat, end.lng)
      ) {
        showToast('Koordinat node awal atau akhir tidak valid.', 'error');
        return;
      }

      const cleanVerts = sanitizeVertices(vertices);
      const existingIds = prev.links.map((l) => l.id);
      const dist = haversinePolylineLengthMeters([
        [start.lat, start.lng],
        ...cleanVerts,
        [end.lat, end.lng],
      ]);

      const newLink: HydraulicLink =
        type === 'pump'
          ? {
              id: nextElementId('PMP', existingIds),
              type: 'pump',
              startNode: startNodeId,
              endNode: endNodeId,
              status: 'ON',
              pumpMode: 'curve',
              fixedHead: 30,
              designFlow: 60,
              designHead: 30,
            }
          : {
              id: nextElementId('P', existingIds),
              type: 'pipe',
              startNode: startNodeId,
              endNode: endNodeId,
              length: Math.max(1, dist),
              diameter: 150,
              roughness: 125,
              status: 'OPEN',
              ...(cleanVerts.length > 0 ? { vertices: cleanVerts } : {}),
            };

      setNetwork((curr) => ({ ...curr, links: [...curr.links, newLink] }));
      setSelection({ kind: 'link', id: newLink.id });
      setInspectorTab('properties');
    },
    [showToast]
  );

  const handleAddJunctionAndConnectPipe = useCallback(
    (
      lat: number,
      lng: number,
      startNodeId: string | null,
      vertices?: [number, number][]
    ): string | null => {
      if (appModeRef.current !== 'edit') return null;
      if (!isValidLatLng(lat, lng)) {
        showToast('Koordinat Junction baru tidak valid.', 'error');
        return null;
      }

      const rLat = Number(lat.toFixed(6));
      const rLng = Number(lng.toFixed(6));
      const prev = networkRef.current;
      const newJunctionId = nextElementId(
        'J',
        prev.nodes.map((n) => n.id)
      );

      const newJunction: HydraulicNode = {
        id: newJunctionId,
        type: 'junction',
        lat: rLat,
        lng: rLng,
        elevation: 78,
        baseDemand: 8,
        demandMultiplier: 1.0,
        minPressureBar: 0.2,
      };

      if (!startNodeId) {
        setNetwork((curr) => ({ ...curr, nodes: [...curr.nodes, newJunction] }));
        setSelection({ kind: 'node', id: newJunctionId });
        setInspectorTab('properties');
        showToast(`Junction ${newJunctionId} dibuat. Klik jalur jalan untuk belokan pipa.`);
        return newJunctionId;
      }

      const start = prev.nodes.find((n) => n.id === startNodeId);
      if (!start || !isValidLatLng(start.lat, start.lng)) {
        setNetwork((curr) => ({ ...curr, nodes: [...curr.nodes, newJunction] }));
        setSelection({ kind: 'node', id: newJunctionId });
        setInspectorTab('properties');
        return newJunctionId;
      }

      const cleanVerts = sanitizeVertices(vertices);
      const dist = haversinePolylineLengthMeters([
        [start.lat, start.lng],
        ...cleanVerts,
        [rLat, rLng],
      ]);

      const newPipeId = nextElementId(
        'P',
        prev.links.map((l) => l.id)
      );

      const newPipe: HydraulicLink = {
        id: newPipeId,
        type: 'pipe',
        startNode: startNodeId,
        endNode: newJunctionId,
        length: Math.max(1, dist),
        diameter: 150,
        roughness: 125,
        status: 'OPEN',
        ...(cleanVerts.length > 0 ? { vertices: cleanVerts } : {}),
      };

      setNetwork((curr) => ({
        ...curr,
        nodes: [...curr.nodes, newJunction],
        links: [...curr.links, newPipe],
      }));
      setSelection({ kind: 'link', id: newPipeId });
      setInspectorTab('properties');
      showToast(
        `Junction ${newJunctionId} dibuat & tersambung pipa ${newPipeId} (${dist} m${
          cleanVerts.length > 0 ? `, ${cleanVerts.length} belokan` : ''
        }).`
      );
      return newJunctionId;
    },
    [showToast]
  );

  const handleUpdatePipeVertices = useCallback(
    (pipeId: string, vertices: [number, number][]) => {
      if (appModeRef.current !== 'edit') return;
      const cleanVerts = sanitizeVertices(vertices);
      setNetwork((prev) => {
        const nodeLookup = new Map(prev.nodes.map((n) => [n.id, n]));
        const nextLinks = prev.links.map((l) => {
          if (l.id !== pipeId || l.type !== 'pipe') return l;
          const a = nodeLookup.get(l.startNode);
          const b = nodeLookup.get(l.endNode);
          if (!a || !b || !isValidLatLng(a.lat, a.lng) || !isValidLatLng(b.lat, b.lng)) {
            return l;
          }
          const length = haversinePolylineLengthMeters([
            [a.lat, a.lng],
            ...cleanVerts,
            [b.lat, b.lng],
          ]);
          return {
            ...l,
            length: Math.max(1, length),
            vertices: cleanVerts.length > 0 ? cleanVerts : undefined,
          };
        });
        return { ...prev, links: nextLinks };
      });
    },
    []
  );

  const handleMoveNode = useCallback((nodeId: string, lat: number, lng: number) => {
    if (appModeRef.current !== 'edit') return;
    if (!isValidLatLng(lat, lng)) return;
    setNetwork((prev) => {
      const nextNodes = prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, lat, lng } : n
      );
      const lookup = new Map(nextNodes.map((n) => [n.id, n]));
      // Preserve intermediate road-contour vertices and recalculate cumulative Haversine length
      const nextLinks = prev.links.map((l) => {
        if (l.type !== 'pipe') return l;
        if (l.startNode !== nodeId && l.endNode !== nodeId) return l;
        const a = lookup.get(l.startNode);
        const b = lookup.get(l.endNode);
        if (!a || !b || !isValidLatLng(a.lat, a.lng) || !isValidLatLng(b.lat, b.lng)) {
          return l;
        }
        return {
          ...l,
          length: Math.max(
            1,
            haversinePolylineLengthMeters([
              [a.lat, a.lng],
              ...sanitizeVertices(l.vertices),
              [b.lat, b.lng],
            ])
          ),
        };
      });
      return { ...prev, nodes: nextNodes, links: nextLinks };
    });
  }, []);

  const handleUpdateNode = useCallback((oldId: string, updated: HydraulicNode) => {
    if (appModeRef.current !== 'edit') return;
    setNetwork((prev) => {
      // Prevent duplicate ID collisions
      if (oldId !== updated.id && prev.nodes.some((n) => n.id === updated.id)) {
        return prev;
      }
      const nextNodes = prev.nodes.map((n) => (n.id === oldId ? updated : n));
      const nextLinks =
        oldId === updated.id
          ? prev.links
          : prev.links.map((l) => ({
              ...l,
              startNode: l.startNode === oldId ? updated.id : l.startNode,
              endNode: l.endNode === oldId ? updated.id : l.endNode,
            }));
      return { ...prev, nodes: nextNodes, links: nextLinks };
    });

    if (oldId !== updated.id) {
      setSelection((sel) =>
        sel && sel.kind === 'node' && sel.id === oldId
          ? { kind: 'node', id: updated.id }
          : sel
      );
      setMqttMappings((prev) =>
        prev.map((m) => (m.targetId === oldId ? { ...m, targetId: updated.id } : m))
      );
    }
  }, []);

  const handleUpdateLink = useCallback((oldId: string, updated: HydraulicLink) => {
    if (appModeRef.current !== 'edit') return;
    setNetwork((prev) => {
      if (oldId !== updated.id && prev.links.some((l) => l.id === updated.id)) {
        return prev;
      }
      return {
        ...prev,
        links: prev.links.map((l) => (l.id === oldId ? updated : l)),
      };
    });

    if (oldId !== updated.id) {
      setSelection((sel) =>
        sel && sel.kind === 'link' && sel.id === oldId
          ? { kind: 'link', id: updated.id }
          : sel
      );
      setMqttMappings((prev) =>
        prev.map((m) => (m.targetId === oldId ? { ...m, targetId: updated.id } : m))
      );
    }
  }, []);

  const handleDeleteSelection = useCallback(() => {
    if (appModeRef.current !== 'edit') return;
    if (!selection) return;
    if (selection.kind === 'node') {
      const targetId = selection.id;
      const removedLinkIds = new Set(
        networkRef.current.links
          .filter((l) => l.startNode === targetId || l.endNode === targetId)
          .map((l) => l.id)
      );
      setNetwork((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== targetId),
        links: prev.links.filter(
          (l) => l.startNode !== targetId && l.endNode !== targetId
        ),
      }));
      setPressureSensors((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      setMqttMappings((prev) =>
        prev.filter(
          (m) => m.targetId !== targetId && !removedLinkIds.has(m.targetId)
        )
      );
      showToast(`Node ${targetId} dan pipa terhubung berhasil dihapus.`);
    } else {
      const targetId = selection.id;
      setNetwork((prev) => ({
        ...prev,
        links: prev.links.filter((l) => l.id !== targetId),
      }));
      setMqttMappings((prev) => prev.filter((m) => m.targetId !== targetId));
      showToast(`Link ${targetId} berhasil dihapus.`);
    }
    setSelection(null);
  }, [selection, showToast]);

  const handleFocusNodeOrLink = useCallback(
    (target: SelectionTarget) => {
      if (target.kind === 'node') {
        const n = network.nodes.find((item) => item.id === target.id);
        if (n) setFocusRequest({ lat: n.lat, lng: n.lng, seq: Date.now() });
      } else {
        const l = network.links.find((item) => item.id === target.id);
        if (!l) return;
        const a = network.nodes.find((n) => n.id === l.startNode);
        const b = network.nodes.find((n) => n.id === l.endNode);
        if (a && b) {
          setFocusRequest({
            lat: (a.lat + b.lat) / 2,
            lng: (a.lng + b.lng) / 2,
            seq: Date.now(),
          });
        }
      }
    },
    [network]
  );

  // Import / Export Handlers
  const handleExportJson = () => {
    downloadTextFile(
      `${network.name.toLowerCase().replace(/\s+/g, '_') || 'hydrotwin_network'}.json`,
      JSON.stringify(network, null, 2),
      'application/json'
    );
    setIoMenuOpen(false);
    showToast('Jaringan berhasil diekspor ke format JSON.');
  };

  const handleExportInp = () => {
    downloadTextFile(
      `${network.name.toLowerCase().replace(/\s+/g, '_') || 'hydrotwin_network'}.inp`,
      exportEpanetInp(network),
      'text/plain'
    );
    setIoMenuOpen(false);
    showToast('Jaringan berhasil diekspor ke format EPANET .inp.');
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = parseNetworkJson(text);
      setNetwork(loaded);
      setPressureSensors({});
      setSelection(null);
      setFitBoundsSeq((s) => s + 1);
      showToast(`Berhasil memuat jaringan JSON (${loaded.nodes.length} node, ${loaded.links.length} link).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membaca file JSON.', 'error');
    }
  };

  const handleImportInpFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = parseEpanetInp(text, file.name.replace(/\.inp$/i, ''));
      setNetwork(loaded);
      setPressureSensors({});
      setSelection(null);
      setFitBoundsSeq((s) => s + 1);
      showToast(`Berhasil mengimpor EPANET .inp (${loaded.nodes.length} node, ${loaded.links.length} link).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal parsing file .inp.', 'error');
    }
  };

  const handleResetSample = () => {
    if (appModeRef.current !== 'edit') return;
    setNetwork(createSampleNetwork());
    setPressureSensors({});
    setMqttMappings(DEFAULT_MQTT_MAPPINGS);
    setSelection(null);
    setFitBoundsSeq((s) => s + 1);
    showToast('Jaringan sampel DMA-01 berhasil dimuat ulang.');
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#070B12] text-slate-100">
      {/* Hidden File Inputs */}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportJsonFile}
      />
      <input
        ref={inpInputRef}
        type="file"
        accept=".inp,.txt"
        className="hidden"
        onChange={handleImportInpFile}
      />

      {/* Mode Edit: Classic Full SCADA Engineering Header */}
      {appMode === 'edit' && (
        <header className="z-40 flex h-13 shrink-0 items-center justify-between gap-3 border-b border-amber-500/45 bg-[#0B111D] px-4 transition-colors">
          {/* Brand Wordmark + Active Mode Badge */}
          <div className="flex min-w-0 shrink-0 items-center gap-2.5">
            <span className="text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
              HydroTwin
            </span>
            <span className="hidden text-slate-700 sm:inline" aria-hidden="true">
              /
            </span>
            <span className="hidden max-w-[200px] truncate text-xs text-slate-400 sm:inline">
              {network.name}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-300 uppercase whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              EDIT MODE
            </span>
          </div>

          {/* Center/Right Simulation, Engineering Tools & Mode Switch */}
          <div className="flex items-center gap-2">
            {/* Auto-Run Realtime Toggle */}
            <button
              type="button"
              onClick={() => setAutoRun((v) => !v)}
              className={`hidden items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors md:flex ${
                autoRun
                  ? 'border-cyan-500/50 bg-cyan-500/12 text-cyan-300'
                  : 'border-slate-700 bg-[#070B12] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Auto-Run: {autoRun ? 'ON' : 'OFF'}</span>
            </button>

            {/* Manual Run Simulation Button */}
            <button
              type="button"
              onClick={runSolverNow}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                hasUnsolvedChanges
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Run Simulation</span>
            </button>

            <span className="mx-0.5 hidden h-5 w-px bg-slate-800 lg:inline-block" />

            {/* Quick Dummy Sensor Simulator Button */}
            <button
              type="button"
              onClick={mqttTelemetry.toggleDummy}
              className={`hidden items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors xl:flex ${
                mqttTelemetry.dummyActive
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-[#070B12] text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{mqttTelemetry.dummyActive ? 'Stop Sensor Dummy' : 'Simulasi Sensor'}</span>
            </button>

            {/* MQTT Broker Manager */}
            <button
              type="button"
              onClick={() => setMqttModalOpen(true)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                mqttTelemetry.connectedBrokerCount > 0 || mqttTelemetry.dummyActive
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                  : 'border-slate-700 bg-[#070B12] text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">MQTT Broker Manager</span>
              <span className="lg:hidden">MQTT</span>
              {mqttTelemetry.connectedBrokerCount > 0 && (
                <span className="font-mono text-[11px] text-emerald-300">
                  {mqttTelemetry.connectedBrokerCount}/{mqttBrokers.length}
                </span>
              )}
            </button>

            {/* Import / Export Dropdown */}
            <div className="relative" ref={ioMenuRef}>
              <button
                type="button"
                onClick={() => setIoMenuOpen((v) => !v)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#070B12] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Import / Export</span>
              </button>

              {ioMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 overflow-hidden rounded-md border border-slate-700 bg-[#0B111D] py-1 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setIoMenuOpen(false);
                      inpInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <FileUp className="h-3.5 w-3.5 text-cyan-400" />
                    Import EPANET (.inp)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIoMenuOpen(false);
                      jsonInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <FileUp className="h-3.5 w-3.5 text-slate-400" />
                    Import Jaringan (.json)
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    Export JSON (.json)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportInp}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-400" />
                    Export EPANET (.inp)
                  </button>
                </div>
              )}
            </div>

            {/* Toggle Right Inspector Panel */}
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              title={inspectorOpen ? 'Sembunyikan panel kanan' : 'Tampilkan panel kanan'}
              aria-label={inspectorOpen ? 'Sembunyikan panel' : 'Tampilkan panel'}
              aria-pressed={inspectorOpen}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                inspectorOpen
                  ? 'border-cyan-500/40 bg-cyan-500/12 text-cyan-300 hover:bg-cyan-500/20'
                  : 'border-slate-700 bg-[#070B12] text-slate-300 hover:bg-slate-800'
              }`}
            >
              {inspectorOpen ? (
                <PanelRightClose className="h-3.5 w-3.5" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Panel</span>
            </button>

            <span className="mx-0.5 h-5 w-px bg-slate-800" />

            {/* Mode Dashboard / Mode Edit Segmented Switch */}
            <div
              role="group"
              aria-label="Pilih mode aplikasi"
              className="inline-flex items-center rounded-md border border-slate-700 bg-[#070B12] p-0.5"
            >
              <button
                type="button"
                onClick={() => handleSwitchMode('dashboard')}
                aria-pressed={false}
                title="Mode Dashboard (View-Only / Runtime)"
                className="flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
              >
                <Lock className="h-3 w-3" />
                <span className="hidden sm:inline">Dashboard</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('edit')}
                aria-pressed={true}
                title="Mode Edit (Engineering)"
                className="flex items-center gap-1.5 whitespace-nowrap rounded bg-amber-500/20 px-2.5 py-1 text-xs font-medium text-amber-300 shadow-sm ring-1 ring-amber-500/50 transition-colors"
              >
                <Pencil className="h-3 w-3" />
                <span className="hidden sm:inline">Edit Mode</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Split (Edit Mode) or 100% Edge-to-Edge Full-Screen Map (Dashboard Mode) */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {appMode === 'edit' && (
          <EditorToolbar
            activeTool={activeTool}
            basemap={basemap}
            onSelectTool={setActiveTool}
            onCycleBasemap={() =>
              handleChangeBasemap(
                basemap === 'osm'
                  ? 'satellite'
                  : basemap === 'satellite'
                    ? 'dark'
                    : basemap === 'dark'
                      ? 'topo'
                      : 'osm'
              )
            }
            onFitBounds={() => setFitBoundsSeq((s) => s + 1)}
          />
        )}

        <div className="relative isolate z-0 h-full min-w-0 flex-1">
          <MapErrorBoundary
            onReset={() => {
              setActiveTool('select');
              setSelection(null);
            }}
          >
            <NetworkMap
              network={network}
              simulation={simulation}
              appMode={appMode}
              hudTheme={hudTheme}
              activeTool={activeTool}
              basemap={basemap}
              selection={selection}
              mqttStatusByTarget={mqttTelemetry.mqttStatusByTarget}
              focusRequest={focusRequest}
              fitBoundsSeq={fitBoundsSeq}
              dashboardHeaderSlot={
                appMode === 'dashboard' ? (
                  <DashboardHudHeader
                    embedded
                    hudTheme={hudTheme}
                    appMode={appMode}
                    connectedBrokerCount={mqttTelemetry.connectedBrokerCount}
                    totalBrokerCount={mqttBrokers.length}
                    connectingBrokerCount={mqttTelemetry.connectingBrokerCount}
                    dummyActive={mqttTelemetry.dummyActive}
                    onToggleHudTheme={() =>
                      setHudTheme((t) => (t === 'dark' ? 'light' : 'dark'))
                    }
                    onSwitchMode={handleSwitchMode}
                    onOpenMqttHint={() =>
                      showToast('Beralih ke Edit Mode untuk mengelola Broker & Topik MQTT.')
                    }
                  />
                ) : undefined
              }
              onSelect={(target) => {
                setSelection(target);
                if (target) {
                  if (appModeRef.current === 'dashboard') {
                    setFloatingPanelView('inspector');
                    setFloatingPanelOpen(true);
                  } else {
                    setInspectorTab('properties');
                  }
                } else if (appModeRef.current === 'dashboard') {
                  setFloatingPanelOpen(false);
                }
              }}
              onChangeBasemap={handleChangeBasemap}
              onAddNode={handleAddNode}
              onAddLink={handleAddLink}
              onAddJunctionAndConnectPipe={handleAddJunctionAndConnectPipe}
              onUpdatePipeVertices={handleUpdatePipeVertices}
              onMoveNode={handleMoveNode}
              onCancelTool={() => setActiveTool('select')}
              onNotify={showToast}
            />
          </MapErrorBoundary>

          {/* Subtle Non-blocking Notification Toast */}
          {toastMessage && (
            <div
              className={`fixed top-16 left-1/2 z-[650] max-w-sm -translate-x-1/2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur-md ${
                toastMessage.tone === 'error'
                  ? 'border-red-500/40 bg-[#1a0b0e]/90 text-red-200'
                  : appMode === 'dashboard' && hudTheme === 'light'
                    ? 'border-slate-900/15 bg-white/90 text-slate-900'
                    : 'border-cyan-500/40 bg-slate-900/88 text-slate-100'
              }`}
            >
              {toastMessage.text}
            </div>
          )}
        </div>

        {/* Mode Edit: Docked Right Engineering Sidebar */}
        {appMode === 'edit' && inspectorOpen && (
          <InspectorSidebar
            network={network}
            simulation={simulation}
            appMode={appMode}
            selection={selection}
            activeTab={inspectorTab}
            mqttBrokers={mqttBrokers}
            mqttBrokerStates={mqttTelemetry.brokerStates}
            mqttMappings={mqttMappings}
            mqttStatusByTarget={mqttTelemetry.mqttStatusByTarget}
            onChangeTab={setInspectorTab}
            onSelect={setSelection}
            onFocusNodeOrLink={handleFocusNodeOrLink}
            onUpdateNode={handleUpdateNode}
            onUpdateLink={handleUpdateLink}
            onDeleteSelection={handleDeleteSelection}
            onUpdateNetworkMeta={(patch) => {
              if (appModeRef.current !== 'edit') return;
              setNetwork((prev) => ({ ...prev, ...patch }));
            }}
            onResetSample={handleResetSample}
            onUpsertMqttBinding={handleUpsertMqttBinding}
            onRemoveMqttBinding={handleRemoveMqttBinding}
            onOpenMqttManager={() => {
              if (appModeRef.current === 'edit') {
                setMqttModalOpen(true);
              } else {
                showToast('Beralih ke Mode Edit untuk mengelola Broker MQTT.');
              }
            }}
            onClose={() => setInspectorOpen(false)}
          />
        )}
      </main>

      {/* Mode Dashboard: Collapsible KPI Dock + Centralized Alarm Drawer + Floating Inspector */}
      {appMode === 'dashboard' && (
        <>
          <DashboardKpiDock
            network={network}
            simulation={simulation}
            demandHistory={demandHistory}
            hudTheme={hudTheme}
            dummyActive={mqttTelemetry.dummyActive}
            onToggleDummy={mqttTelemetry.toggleDummy}
            onOpenAnomalies={() => {
              setAlarmDrawerOpen((prev) => !prev);
            }}
            onOpenNetworkList={() => {
              setFloatingPanelView('network');
              setFloatingPanelOpen(true);
            }}
          />

          <AlarmPanelDrawer
            open={alarmDrawerOpen}
            alarms={alarmItems}
            hudTheme={hudTheme}
            onSelectAlarm={(target) => {
              setSelection(target);
              handleFocusNodeOrLink(target);
              setFloatingPanelView('inspector');
              setFloatingPanelOpen(true);
            }}
            onClose={() => setAlarmDrawerOpen(false)}
          />

          {floatingPanelOpen && (
            <FloatingInspectorCard
              network={network}
              simulation={simulation}
              selection={selection}
              view={floatingPanelView}
              hudTheme={hudTheme}
              mqttBrokers={mqttBrokers}
              mqttBrokerStates={mqttTelemetry.brokerStates}
              mqttMappings={mqttMappings}
              mqttStatusByTarget={mqttTelemetry.mqttStatusByTarget}
              pressureHistory={
                selection?.kind === 'node'
                  ? pressureHistoryByNode[selection.id] ?? []
                  : []
              }
              onChangeView={setFloatingPanelView}
              onSelect={setSelection}
              onFocusNodeOrLink={handleFocusNodeOrLink}
              onClose={() => setFloatingPanelOpen(false)}
            />
          )}
        </>
      )}

      {/* Mode Edit: Bottom SCADA Summary Bar */}
      {appMode === 'edit' && (
        <SummaryBar
          simulation={simulation}
          connectedBrokerCount={mqttTelemetry.connectedBrokerCount}
          totalBrokerCount={mqttBrokers.length}
          connectingBrokerCount={mqttTelemetry.connectingBrokerCount}
          errorBrokerCount={mqttTelemetry.errorBrokerCount}
          dummyActive={mqttTelemetry.dummyActive}
          bufferedCount={mqttTelemetry.bufferedCount}
          onOpenAnomalies={() => {
            setInspectorTab('anomalies');
            setInspectorOpen(true);
          }}
          onOpenMqttModal={() => setMqttModalOpen(true)}
        />
      )}

      {/* Centralized MQTT Broker Manager Modal (Edit Mode Only) */}
      <MqttModal
        open={appMode === 'edit' && mqttModalOpen}
        brokers={mqttBrokers}
        settings={mqttSettings}
        mappings={mqttMappings}
        network={network}
        brokerStates={mqttTelemetry.brokerStates}
        brokerErrors={mqttTelemetry.brokerErrors}
        subscribedTopicsByBroker={mqttTelemetry.subscribedTopicsByBroker}
        mqttStatusByTarget={mqttTelemetry.mqttStatusByTarget}
        dummyActive={mqttTelemetry.dummyActive}
        logs={mqttTelemetry.logs}
        onClose={() => setMqttModalOpen(false)}
        onAddBroker={handleAddBroker}
        onUpdateBroker={handleUpdateBroker}
        onDeleteBroker={handleDeleteBroker}
        onConnectBroker={mqttTelemetry.connectBroker}
        onDisconnectBroker={mqttTelemetry.disconnectBroker}
        onUpdateSettings={(patch) =>
          setMqttSettings((prev) => ({ ...prev, ...patch }))
        }
        onUpdateMappings={setMqttMappings}
        onToggleDummy={mqttTelemetry.toggleDummy}
        onClearLogs={mqttTelemetry.clearLogs}
      />
    </div>
  );
}
