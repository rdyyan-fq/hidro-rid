import type {
  HydraulicNetwork,
  MqttBrokerProfile,
  MqttSettings,
  MqttTopicMapping,
} from '../types/network';
import { haversinePolylineLengthMeters } from '../utils/geo';

function buildPipe(
  id: string,
  startNode: string,
  endNode: string,
  nodes: HydraulicNetwork['nodes'],
  diameter: number,
  roughness: number,
  status: 'OPEN' | 'CLOSED' = 'OPEN'
) {
  const a = nodes.find((n) => n.id === startNode)!;
  const b = nodes.find((n) => n.id === endNode)!;
  return {
    id,
    type: 'pipe' as const,
    startNode,
    endNode,
    length: haversinePolylineLengthMeters([
      [a.lat, a.lng],
      [b.lat, b.lng],
    ]),
    diameter,
    roughness,
    status,
  };
}

export function createSampleNetwork(): HydraulicNetwork {
  const nodes: HydraulicNetwork['nodes'] = [
    {
      id: 'R-1',
      label: 'IPA Cikapundung (Sumber)',
      type: 'reservoir',
      lat: -6.9062,
      lng: 107.6004,
      head: 82,
    },
    {
      id: 'T-1',
      label: 'Reservoir Menara Timur',
      type: 'tank',
      lat: -6.9072,
      lng: 107.6156,
      elevation: 105,
      initialLevel: 6.5,
      minLevel: 1.0,
      maxLevel: 10.0,
      diameter: 14,
      geometryType: 'circular',
      tankShape: 'circular',
    },
    {
      id: 'J-1',
      label: 'Header Distribusi Utama',
      type: 'junction',
      lat: -6.9078,
      lng: 107.6038,
      elevation: 74,
      baseDemand: 6,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-2',
      label: 'Zona Utara',
      type: 'junction',
      lat: -6.9066,
      lng: 107.6098,
      elevation: 78,
      baseDemand: 14,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-3',
      label: 'Pusat Komersial Barat',
      type: 'junction',
      lat: -6.9114,
      lng: 107.6048,
      elevation: 76,
      baseDemand: 18,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-4',
      label: 'Simpang Tengah DMA',
      type: 'junction',
      lat: -6.9110,
      lng: 107.6104,
      elevation: 79,
      baseDemand: 16,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-5',
      label: 'Permukiman Selatan',
      type: 'junction',
      lat: -6.9156,
      lng: 107.6062,
      elevation: 76,
      baseDemand: 12,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-6',
      label: 'Kawasan Industri Timur',
      type: 'junction',
      lat: -6.9152,
      lng: 107.6122,
      elevation: 81,
      baseDemand: 22,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
    {
      id: 'J-7',
      label: 'Cabang Hilir Tenggara',
      type: 'junction',
      lat: -6.9182,
      lng: 107.6152,
      elevation: 80,
      baseDemand: 10,
      demandMultiplier: 1.0,
      minPressureBar: 0.2,
    },
  ];

  const links: HydraulicNetwork['links'] = [
    {
      id: 'PMP-1',
      type: 'pump',
      startNode: 'R-1',
      endNode: 'J-1',
      status: 'ON',
      pumpMode: 'curve',
      fixedHead: 40,
      designFlow: 95,
      designHead: 39,
    },
    buildPipe('P-1', 'J-1', 'J-2', nodes, 250, 130),
    buildPipe('P-2', 'J-1', 'J-3', nodes, 250, 130),
    buildPipe('P-3', 'J-2', 'J-4', nodes, 200, 125),
    buildPipe('P-4', 'J-3', 'J-4', nodes, 200, 125),
    buildPipe('P-5', 'J-3', 'J-5', nodes, 140, 120),
    buildPipe('P-6', 'J-4', 'J-6', nodes, 115, 115),
    buildPipe('P-7', 'J-5', 'J-6', nodes, 150, 120),
    buildPipe('P-8', 'J-2', 'T-1', nodes, 250, 135),
    buildPipe('P-9', 'J-6', 'J-7', nodes, 100, 115),
  ];

  return {
    name: 'DMA-01 Distribusi Kota Bandung',
    demandMultiplierGlobal: 1.0,
    nodes,
    links,
  };
}

export const DEFAULT_MQTT_BROKERS: MqttBrokerProfile[] = [
  {
    id: 'broker-main',
    name: 'Broker Utama',
    brokerUrl: 'wss://broker.emqx.io:8084/mqtt',
    clientId: `hydrotwin_main_${Math.random().toString(16).slice(2, 7)}`,
    username: '',
    password: '',
  },
  {
    id: 'broker-dma',
    name: 'Broker DMA',
    brokerUrl: 'wss://test.mosquitto.org:8081/mqtt',
    clientId: `hydrotwin_dma_${Math.random().toString(16).slice(2, 7)}`,
    username: '',
    password: '',
  },
];

export const DEFAULT_MQTT_SETTINGS: MqttSettings = {
  anomalyThresholdBar: 0.5,
  throttleMs: 2500,
};

export const DEFAULT_MQTT_MAPPINGS: MqttTopicMapping[] = [
  {
    id: 'map-1',
    brokerId: 'broker-main',
    topic: 'hydrotwin/dma01/tank/T-1/level',
    type: 'tank_level',
    targetId: 'T-1',
    jsonKey: 'level',
  },
  {
    id: 'map-2',
    brokerId: 'broker-main',
    topic: 'hydrotwin/dma01/junction/J-4/demand',
    type: 'junction_demand',
    targetId: 'J-4',
    jsonKey: 'demand',
  },
  {
    id: 'map-3',
    brokerId: 'broker-main',
    topic: 'hydrotwin/dma01/pump/PMP-1/status',
    type: 'link_status',
    targetId: 'PMP-1',
    jsonKey: 'status',
  },
  {
    id: 'map-4',
    brokerId: 'broker-dma',
    topic: 'hydrotwin/dma01/sensor/J-6/pressure',
    type: 'pressure_sensor',
    targetId: 'J-6',
    jsonKey: 'pressure',
  },
];
