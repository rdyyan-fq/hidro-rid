export type NodeType = 'junction' | 'reservoir' | 'tank';
export type LinkType = 'pipe' | 'pump';
export type PipeStatus = 'OPEN' | 'CLOSED';
export type PumpStatus = 'ON' | 'OFF';
export type PumpMode = 'fixed' | 'curve';

export interface BaseNode {
  id: string;
  label?: string;
  type: NodeType;
  lat: number;
  lng: number;
}

export interface JunctionNode extends BaseNode {
  type: 'junction';
  elevation: number; // m
  baseDemand: number; // L/s
  demandMultiplier: number; // dimensionless pattern factor (default 1.0)
  minPressureBar?: number; // Minimum acceptable pressure alarm threshold (bar, default 0.2)
}

export interface ReservoirNode extends BaseNode {
  type: 'reservoir';
  head: number; // Fixed total hydraulic head (m)
}

export type TankGeometryType = 'circular' | 'uniform_area' | 'volume';
export type TankShape = 'circular' | 'rectangular' | 'uniform_area';

export interface TankVolumeCurvePoint {
  level: number; // Water level above tank bottom (m)
  volume: number; // Cumulative volume at that level (m³)
}

export interface TankNode extends BaseNode {
  type: 'tank';
  elevation: number; // Bottom elevation (m)
  initialLevel: number; // Current water level above bottom (m)
  minLevel: number; // Minimum water level (m)
  maxLevel: number; // Maximum water level (m)
  diameter: number; // Tank diameter (m) — used for circular tanks & EPANET fallback
  geometryType?: TankGeometryType; // 'circular' | 'uniform_area' | 'volume'
  tankShape?: TankShape; // Legacy field kept for backward compatibility
  width?: number; // m (legacy rectangular fallback)
  length?: number; // m (legacy rectangular fallback)
  area?: number; // m² (used when geometryType === 'uniform_area')
  minVolume?: number; // m³ (used when geometryType === 'volume', paired with minLevel)
  maxVolume?: number; // m³ (used when geometryType === 'volume', paired with maxLevel)
  volumeCurve?: TankVolumeCurvePoint[]; // Optional level (m) vs volume (m³) curve
}

export interface TankMetrics {
  geometryType: TankGeometryType;
  areaM2: number;
  currentLevelM: number;
  minLevelM: number;
  maxLevelM: number;
  currentVolumeM3: number;
  minVolumeM3: number;
  maxVolumeM3: number;
  remainingVolumeM3: number;
  fillPercent: number;
  levelRateMPerHr: number; // + filling, - draining
}

export type HydraulicNode = JunctionNode | ReservoirNode | TankNode;

export interface PipeLink {
  id: string;
  type: 'pipe';
  startNode: string;
  endNode: string;
  length: number; // m
  diameter: number; // mm
  roughness: number; // Hazen-Williams C coefficient
  status: PipeStatus;
  vertices?: [number, number][]; // Intermediate road-contour waypoints [lat, lng]
}

export interface PumpLink {
  id: string;
  type: 'pump';
  startNode: string;
  endNode: string;
  status: PumpStatus;
  pumpMode: PumpMode;
  fixedHead: number; // m (used when pumpMode === 'fixed')
  designFlow: number; // L/s (used when pumpMode === 'curve')
  designHead: number; // m (used when pumpMode === 'curve')
}

export type HydraulicLink = PipeLink | PumpLink;

export interface HydraulicNetwork {
  name: string;
  demandMultiplierGlobal: number;
  nodes: HydraulicNode[];
  links: HydraulicLink[];
}

export type AnomalySeverity = 'critical' | 'warning';
export type AnomalyKind =
  | 'negative_pressure'
  | 'low_pressure'
  | 'high_pressure'
  | 'high_velocity'
  | 'sensor_mismatch'
  | 'disconnected';

export type AlarmSource = 'Simulasi' | 'MQTT';

export interface HydraulicAnomaly {
  id: string;
  targetId: string;
  targetKind: 'node' | 'link';
  kind: AnomalyKind;
  severity: AnomalySeverity;
  message: string;
  value: number;
  unit: string;
  thresholdBar?: number;
  source?: AlarmSource;
  timestamp?: number;
}

export interface JunctionPressurePoint {
  timestamp: number;
  simBar: number;
  sensorBar?: number;
}

export interface NodeSimulationResult {
  id: string;
  type: NodeType;
  head: number; // Total head (m)
  pressureM: number; // Pressure head (m)
  pressureBar: number; // Pressure (bar)
  actualDemandLps: number; // Demand (L/s) for junctions, net outflow for sources
  connected: boolean;
  sensorPressureBar?: number;
  pressureDeltaBar?: number;
  minPressureBar?: number;
  anomalyKind?: AnomalyKind | null;
  tankMetrics?: TankMetrics;
}

export interface LinkSimulationResult {
  id: string;
  type: LinkType;
  flowLps: number; // Signed flow (L/s): + is start->end, - is end->start
  absFlowLps: number; // Absolute flow (L/s)
  velocity: number; // m/s
  headloss: number; // Total headloss across link (m); negative for active pump gain
  unitHeadloss: number; // m/km
  direction: 1 | -1 | 0;
  status: PipeStatus | PumpStatus;
  velocityZone: 'closed' | 'normal' | 'high' | 'critical';
}

export interface SimulationResult {
  timestamp: number;
  converged: boolean;
  iterations: number;
  maxFlowError: number;
  solveTimeMs: number;
  nodes: Record<string, NodeSimulationResult>;
  links: Record<string, LinkSimulationResult>;
  summary: {
    nodeCount: number;
    pipeCount: number;
    pumpCount: number;
    totalDemandLps: number;
    totalSupplyLps: number;
    minPressureBar: number | null;
    maxPressureBar: number | null;
    minPressureNodeId: string | null;
    maxPressureNodeId: string | null;
  };
  anomalies: HydraulicAnomaly[];
}

export type EditorTool =
  | 'select'
  | 'add-junction'
  | 'add-tank'
  | 'add-reservoir'
  | 'add-pipe'
  | 'add-pump';

export type AppMode = 'dashboard' | 'edit';

export type BasemapStyle = 'osm' | 'satellite' | 'dark' | 'topo';

export type MqttMappingType =
  | 'tank_level'
  | 'junction_demand'
  | 'link_status'
  | 'pressure_sensor'
  | 'reservoir_head';

export interface MqttBrokerProfile {
  id: string;
  name: string;
  brokerUrl: string;
  clientId: string;
  username: string;
  password: string;
}

export interface MqttSettings {
  anomalyThresholdBar: number;
  throttleMs: number;
}

export interface MqttTopicMapping {
  id: string;
  brokerId: string;
  topic: string;
  type: MqttMappingType;
  targetId: string;
  jsonKey?: string;
  lastValue?: number;
  lastUpdated?: number;
}

export interface MqttTargetIndicator {
  bound: boolean;
  active: boolean;
  topicCount: number;
  lastUpdated?: number;
}

export type MqttConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export interface TelemetryMessageLog {
  id: string;
  timestamp: number;
  brokerId?: string;
  brokerName?: string;
  topic: string;
  rawPayload: string;
  parsedValue: number | null;
  targetId?: string;
  mappingType?: MqttMappingType;
  source: 'mqtt' | 'dummy';
}
