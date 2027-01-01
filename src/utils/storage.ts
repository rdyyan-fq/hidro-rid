import type {
  BasemapStyle,
  HydraulicNetwork,
  MqttBrokerProfile,
  MqttSettings,
  MqttTopicMapping,
} from '../types/network';
import { isValidLatLng } from './geo';

export const WORKSPACE_STORAGE_KEY = 'hydrotwin_workspace_v1';

export interface SavedWorkspace {
  network: HydraulicNetwork;
  mqttBrokers: MqttBrokerProfile[];
  mqttSettings: MqttSettings;
  mqttMappings: MqttTopicMapping[];
  basemap?: BasemapStyle;
  savedAt: number;
}

const VALID_BASEMAPS: BasemapStyle[] = ['osm', 'satellite', 'dark', 'topo'];

export function loadWorkspaceFromStorage(): SavedWorkspace | null {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedWorkspace>;
    if (
      !parsed ||
      !parsed.network ||
      !Array.isArray(parsed.network.nodes) ||
      !Array.isArray(parsed.network.links) ||
      parsed.network.nodes.length === 0
    ) {
      return null;
    }

    const validNodes = parsed.network.nodes.every(
      (n) =>
        n &&
        typeof n.id === 'string' &&
        isValidLatLng(Number(n.lat), Number(n.lng))
    );
    if (!validNodes) return null;

    const brokers =
      Array.isArray(parsed.mqttBrokers) && parsed.mqttBrokers.length > 0
        ? parsed.mqttBrokers
        : [];

    const settings: MqttSettings = {
      anomalyThresholdBar:
        typeof parsed.mqttSettings?.anomalyThresholdBar === 'number' &&
        Number.isFinite(parsed.mqttSettings.anomalyThresholdBar)
          ? parsed.mqttSettings.anomalyThresholdBar
          : 0.5,
      throttleMs:
        typeof parsed.mqttSettings?.throttleMs === 'number' &&
        Number.isFinite(parsed.mqttSettings.throttleMs)
          ? parsed.mqttSettings.throttleMs
          : 2500,
    };

    const mappings = Array.isArray(parsed.mqttMappings) ? parsed.mqttMappings : [];
    const basemap =
      parsed.basemap && VALID_BASEMAPS.includes(parsed.basemap)
        ? parsed.basemap
        : undefined;

    return {
      network: parsed.network,
      mqttBrokers: brokers,
      mqttSettings: settings,
      mqttMappings: mappings,
      basemap,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveWorkspaceToStorage(data: SavedWorkspace): boolean {
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
