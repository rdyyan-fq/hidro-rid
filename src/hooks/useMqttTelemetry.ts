import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import mqtt, { type MqttClient } from 'mqtt';
import type {
  HydraulicNetwork,
  MqttBrokerProfile,
  MqttConnectionState,
  MqttSettings,
  MqttTargetIndicator,
  MqttTopicMapping,
  TelemetryMessageLog,
} from '../types/network';

export interface BufferedTelemetryUpdate {
  mappingId: string;
  brokerId: string;
  topic: string;
  type: MqttTopicMapping['type'];
  targetId: string;
  value: number;
  timestamp: number;
}

const ACTIVE_WINDOW_MS = 15000;

function readDotPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.').map((p) => p.trim()).filter(Boolean);
  let cursor: unknown = obj;
  for (const part of parts) {
    if (cursor && typeof cursor === 'object' && part in (cursor as Record<string, unknown>)) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cursor;
}

function coerceScalarToNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const upper = trimmed.toUpperCase();
    if (upper === 'ON' || upper === 'OPEN' || upper === 'TRUE' || upper === 'AKTIF') return 1;
    if (upper === 'OFF' || upper === 'CLOSED' || upper === 'FALSE' || upper === 'MATI') return 0;
    const direct = Number(trimmed);
    if (Number.isFinite(direct)) return direct;
  }
  return null;
}

/**
 * Parses raw MQTT payloads (plain numbers, ON/OFF/OPEN/CLOSED, or JSON objects)
 * into a finite number. When `jsonKey` is provided (supports dot-paths like `data.level`),
 * extraction is strictly scoped to that key.
 */
export function parseTelemetryPayload(raw: string, jsonKey?: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const cleanKey = jsonKey?.trim() || '';

  if (cleanKey) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const extracted = readDotPath(parsed as Record<string, unknown>, cleanKey);
        return coerceScalarToNumber(extracted);
      }
      return null;
    } catch {
      return coerceScalarToNumber(trimmed);
    }
  }

  const direct = coerceScalarToNumber(trimmed);
  if (direct !== null) return direct;

  try {
    const parsed = JSON.parse(trimmed);
    const scalar = coerceScalarToNumber(parsed);
    if (scalar !== null) return scalar;
    if (parsed && typeof parsed === 'object') {
      const candidateKeys = [
        'value',
        'level',
        'demand',
        'flow',
        'pressure',
        'head',
        'status',
        'state',
        'val',
        'v',
      ];
      for (const k of candidateKeys) {
        const val = (parsed as Record<string, unknown>)[k];
        const num = coerceScalarToNumber(val);
        if (num !== null) return num;
      }
    }
  } catch {
    // Not JSON
  }

  return null;
}

/**
 * Matches an MQTT topic against a subscription pattern supporting '+' and '#' wildcards.
 */
function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === topic) return true;
  const pParts = pattern.split('/');
  const tParts = topic.split('/');
  for (let i = 0; i < pParts.length; i++) {
    if (pParts[i] === '#') return true;
    if (i >= tParts.length) return false;
    if (pParts[i] !== '+' && pParts[i] !== tParts[i]) return false;
  }
  return pParts.length === tParts.length;
}

interface UseMqttTelemetryParams {
  brokers: MqttBrokerProfile[];
  settings: MqttSettings;
  mappings: MqttTopicMapping[];
  network: HydraulicNetwork;
  onFlushBatch: (updates: BufferedTelemetryUpdate[]) => void;
}

export function useMqttTelemetry({
  brokers,
  settings,
  mappings,
  network,
  onFlushBatch,
}: UseMqttTelemetryParams) {
  const [brokerStates, setBrokerStates] = useState<Record<string, MqttConnectionState>>({});
  const [brokerErrors, setBrokerErrors] = useState<Record<string, string | null>>({});
  const [dummyActive, setDummyActive] = useState(false);
  const [bufferedCount, setBufferedCount] = useState(0);
  const [logs, setLogs] = useState<TelemetryMessageLog[]>([]);
  const [clockNow, setClockNow] = useState(() => Date.now());

  // One shared WebSocket connection per broker profile
  const clientsRef = useRef<Map<string, MqttClient>>(new Map());
  const subscribedTopicsRef = useRef<Map<string, Set<string>>>(new Map());
  const bufferRef = useRef<Map<string, BufferedTelemetryUpdate>>(new Map());
  const brokersRef = useRef(brokers);
  brokersRef.current = brokers;
  const mappingsRef = useRef(mappings);
  mappingsRef.current = mappings;
  const networkRef = useRef(network);
  networkRef.current = network;
  const onFlushBatchRef = useRef(onFlushBatch);
  onFlushBatchRef.current = onFlushBatch;
  const dummyTickRef = useRef(0);

  const ingestMessage = useCallback(
    (brokerId: string, topic: string, rawPayload: string, source: 'mqtt' | 'dummy') => {
      const now = Date.now();
      const broker = brokersRef.current.find((b) => b.id === brokerId);

      const matched = mappingsRef.current.filter((m) => {
        const cleanTopic = m.topic.trim();
        if (!cleanTopic || !m.targetId) return false;
        if (source === 'mqtt' && m.brokerId !== brokerId) return false;
        return topicMatches(cleanTopic, topic);
      });

      let firstMatch: MqttTopicMapping | undefined;
      let firstParsed: number | null = null;

      for (const m of matched) {
        const val = parseTelemetryPayload(rawPayload, m.jsonKey);
        if (!firstMatch) {
          firstMatch = m;
          firstParsed = val;
        }
        if (val !== null) {
          bufferRef.current.set(m.id, {
            mappingId: m.id,
            brokerId: m.brokerId,
            topic,
            type: m.type,
            targetId: m.targetId,
            value: val,
            timestamp: now,
          });
        }
      }

      if (matched.length > 0) {
        setBufferedCount(bufferRef.current.size);
      }

      const fallbackParsed =
        firstMatch ? firstParsed : parseTelemetryPayload(rawPayload);

      const entry: TelemetryMessageLog = {
        id: `${now}-${Math.random().toString(16).slice(2, 7)}`,
        timestamp: now,
        brokerId,
        brokerName: source === 'dummy' ? 'DUMMY' : broker?.name || brokerId,
        topic,
        rawPayload: rawPayload.slice(0, 140),
        parsedValue: fallbackParsed,
        targetId: firstMatch?.targetId,
        mappingType: firstMatch?.type,
        source,
      };

      setLogs((prev) => [entry, ...prev].slice(0, 60));
    },
    []
  );

  // Throttled buffer flush loop
  useEffect(() => {
    const intervalMs = Math.max(1000, Math.min(10000, settings.throttleMs || 2500));
    const timer = window.setInterval(() => {
      if (bufferRef.current.size === 0) return;
      const batch = Array.from(bufferRef.current.values());
      bufferRef.current.clear();
      setBufferedCount(0);
      onFlushBatchRef.current(batch);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [settings.throttleMs]);

  // Lightweight heartbeat to expire green blinking dots after silence
  useEffect(() => {
    const hasTimestamps = mappings.some((m) => m.lastUpdated !== undefined);
    if (!hasTimestamps) return;
    const timer = window.setInterval(() => {
      setClockNow(Date.now());
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mappings]);

  // Automatically diff-subscribe & unsubscribe topics whenever mappings or broker states change
  useEffect(() => {
    for (const [brokerId, client] of clientsRef.current.entries()) {
      if (brokerStates[brokerId] !== 'connected' || !client.connected) continue;

      const desired = new Set(
        mappings
          .filter((m) => m.brokerId === brokerId && m.topic.trim().length > 0)
          .map((m) => m.topic.trim())
      );

      let current = subscribedTopicsRef.current.get(brokerId);
      if (!current) {
        current = new Set();
        subscribedTopicsRef.current.set(brokerId, current);
      }

      const toAdd: string[] = [];
      for (const topic of desired) {
        if (!current.has(topic)) toAdd.push(topic);
      }

      const toRemove: string[] = [];
      for (const topic of current) {
        if (!desired.has(topic)) toRemove.push(topic);
      }

      if (toAdd.length > 0) {
        client.subscribe(toAdd, { qos: 0 });
        for (const t of toAdd) current.add(t);
      }
      if (toRemove.length > 0) {
        client.unsubscribe(toRemove);
        for (const t of toRemove) current.delete(t);
      }
    }
  }, [mappings, brokerStates]);

  const disconnectBroker = useCallback((brokerId: string) => {
    const client = clientsRef.current.get(brokerId);
    if (client) {
      try {
        client.end(true);
      } catch {
        // Ignore teardown errors
      }
      clientsRef.current.delete(brokerId);
    }
    subscribedTopicsRef.current.delete(brokerId);
    setBrokerStates((prev) => ({ ...prev, [brokerId]: 'disconnected' }));
    setBrokerErrors((prev) => ({ ...prev, [brokerId]: null }));
  }, []);

  const connectBroker = useCallback(
    (broker: MqttBrokerProfile) => {
      disconnectBroker(broker.id);

      const url = broker.brokerUrl.trim();
      if (!url.startsWith('ws://') && !url.startsWith('wss://')) {
        setBrokerStates((prev) => ({ ...prev, [broker.id]: 'error' }));
        setBrokerErrors((prev) => ({
          ...prev,
          [broker.id]: 'URL harus menggunakan protokol WebSocket ws:// atau wss://',
        }));
        return;
      }

      setBrokerStates((prev) => ({ ...prev, [broker.id]: 'connecting' }));
      setBrokerErrors((prev) => ({ ...prev, [broker.id]: null }));

      try {
        const client = mqtt.connect(url, {
          clientId:
            broker.clientId.trim() ||
            `hydrotwin_${Math.random().toString(16).slice(2, 8)}`,
          username: broker.username.trim() || undefined,
          password: broker.password || undefined,
          clean: true,
          connectTimeout: 8000,
          reconnectPeriod: 5000,
        });

        clientsRef.current.set(broker.id, client);

        client.on('connect', () => {
          setBrokerStates((prev) => ({ ...prev, [broker.id]: 'connected' }));
          setBrokerErrors((prev) => ({ ...prev, [broker.id]: null }));

          const topics = Array.from(
            new Set(
              mappingsRef.current
                .filter((m) => m.brokerId === broker.id && m.topic.trim().length > 0)
                .map((m) => m.topic.trim())
            )
          );
          const subSet = new Set<string>(topics);
          subscribedTopicsRef.current.set(broker.id, subSet);
          if (topics.length > 0) {
            client.subscribe(topics, { qos: 0 });
          }
        });

        client.on('message', (topic, payload) => {
          ingestMessage(broker.id, topic, payload.toString(), 'mqtt');
        });

        client.on('error', (err) => {
          setBrokerStates((prev) => ({ ...prev, [broker.id]: 'error' }));
          setBrokerErrors((prev) => ({
            ...prev,
            [broker.id]: err?.message || `Gagal terhubung ke ${broker.name}`,
          }));
        });

        client.on('close', () => {
          setBrokerStates((prev) => ({
            ...prev,
            [broker.id]: prev[broker.id] === 'error' ? 'error' : 'disconnected',
          }));
        });
      } catch (err) {
        setBrokerStates((prev) => ({ ...prev, [broker.id]: 'error' }));
        setBrokerErrors((prev) => ({
          ...prev,
          [broker.id]:
            err instanceof Error ? err.message : 'Gagal inisialisasi klien MQTT',
        }));
      }
    },
    [disconnectBroker, ingestMessage]
  );

  const disconnectAll = useCallback(() => {
    for (const id of Array.from(clientsRef.current.keys())) {
      disconnectBroker(id);
    }
  }, [disconnectBroker]);

  // Clean disconnect all brokers on unmount
  useEffect(() => {
    return () => {
      for (const client of clientsRef.current.values()) {
        try {
          client.end(true);
        } catch {
          // Ignore
        }
      }
      clientsRef.current.clear();
      subscribedTopicsRef.current.clear();
    };
  }, []);

  // Dummy sensor generator for instant Digital Twin testing across all bindings
  useEffect(() => {
    if (!dummyActive) return;

    const emitDummyTick = () => {
      dummyTickRef.current += 1;
      const tick = dummyTickRef.current;
      const currentMappings = mappingsRef.current;
      const net = networkRef.current;

      for (const mapping of currentMappings) {
        const cleanTopic = mapping.topic.trim();
        if (!cleanTopic || !mapping.targetId) continue;

        const wrapPayload = (key: string, val: number) => {
          const customKey = mapping.jsonKey?.trim();
          if (customKey) {
            const parts = customKey.split('.').map((p) => p.trim()).filter(Boolean);
            let nested: unknown = val;
            for (let i = parts.length - 1; i >= 0; i--) {
              nested = { [parts[i]]: nested };
            }
            return JSON.stringify(nested);
          }
          return JSON.stringify({ [key]: val });
        };

        if (mapping.type === 'tank_level') {
          const tank = net.nodes.find((n) => n.id === mapping.targetId && n.type === 'tank');
          const minL = tank && tank.type === 'tank' ? tank.minLevel : 1;
          const maxL = tank && tank.type === 'tank' ? tank.maxLevel : 10;
          const mid = (minL + maxL) / 2;
          const amp = (maxL - minL) * 0.36;
          const level = Number((mid + Math.sin(tick * 0.55) * amp).toFixed(2));
          ingestMessage(mapping.brokerId, cleanTopic, wrapPayload('level', level), 'dummy');
        } else if (mapping.type === 'reservoir_head') {
          const resNode = net.nodes.find(
            (n) => n.id === mapping.targetId && n.type === 'reservoir'
          );
          const baseHead = resNode && resNode.type === 'reservoir' ? resNode.head : 82;
          const head = Number((baseHead + Math.sin(tick * 0.45) * 2.5).toFixed(2));
          ingestMessage(mapping.brokerId, cleanTopic, wrapPayload('head', head), 'dummy');
        } else if (mapping.type === 'junction_demand') {
          const demand = Number(
            (18 + Math.sin(tick * 0.7) * 14 + (tick % 6 === 0 ? 12 : 0)).toFixed(1)
          );
          ingestMessage(
            mapping.brokerId,
            cleanTopic,
            wrapPayload('demand', Math.max(4, demand)),
            'dummy'
          );
        } else if (mapping.type === 'link_status') {
          const statusVal = tick % 8 === 4 || tick % 8 === 5 ? 0 : 1;
          ingestMessage(mapping.brokerId, cleanTopic, wrapPayload('status', statusVal), 'dummy');
        } else if (mapping.type === 'pressure_sensor') {
          const isLeakWindow = tick % 6 === 3 || tick % 6 === 4;
          const pressure = isLeakWindow
            ? Number((0.68 + Math.random() * 0.14).toFixed(2))
            : Number((1.95 + Math.sin(tick * 0.4) * 0.2).toFixed(2));
          ingestMessage(mapping.brokerId, cleanTopic, wrapPayload('pressure', pressure), 'dummy');
        }
      }
    };

    emitDummyTick();
    const timer = window.setInterval(emitDummyTick, 2500);
    return () => window.clearInterval(timer);
  }, [dummyActive, ingestMessage]);

  const toggleDummy = useCallback(() => {
    setDummyActive((prev) => !prev);
  }, []);

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  const connectedBrokerCount = useMemo(
    () => brokers.filter((b) => brokerStates[b.id] === 'connected').length,
    [brokers, brokerStates]
  );

  const connectingBrokerCount = useMemo(
    () => brokers.filter((b) => brokerStates[b.id] === 'connecting').length,
    [brokers, brokerStates]
  );

  const errorBrokerCount = useMemo(
    () => brokers.filter((b) => brokerStates[b.id] === 'error').length,
    [brokers, brokerStates]
  );

  // Per-target live telemetry status for map blinking green indicator dots
  const mqttStatusByTarget = useMemo<Record<string, MqttTargetIndicator>>(() => {
    const map: Record<string, MqttTargetIndicator> = {};
    for (const m of mappings) {
      if (!m.targetId || !m.topic.trim()) continue;
      const existing = map[m.targetId] ?? {
        bound: true,
        active: false,
        topicCount: 0,
        lastUpdated: undefined,
      };
      existing.topicCount += 1;
      if (m.lastUpdated !== undefined) {
        if (existing.lastUpdated === undefined || m.lastUpdated > existing.lastUpdated) {
          existing.lastUpdated = m.lastUpdated;
        }
        if (clockNow - m.lastUpdated <= ACTIVE_WINDOW_MS) {
          existing.active = true;
        }
      }
      map[m.targetId] = existing;
    }
    return map;
  }, [mappings, clockNow]);

  const subscribedTopicsByBroker = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const b of brokers) {
      out[b.id] = Array.from(
        new Set(
          mappings
            .filter((m) => m.brokerId === b.id && m.topic.trim().length > 0)
            .map((m) => m.topic.trim())
        )
      );
    }
    return out;
  }, [brokers, mappings]);

  return {
    brokerStates,
    brokerErrors,
    connectedBrokerCount,
    connectingBrokerCount,
    errorBrokerCount,
    dummyActive,
    bufferedCount,
    logs,
    mqttStatusByTarget,
    subscribedTopicsByBroker,
    connectBroker,
    disconnectBroker,
    disconnectAll,
    toggleDummy,
    clearLogs,
  };
}
