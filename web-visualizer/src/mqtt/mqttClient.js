import mqtt from 'mqtt';

const STORAGE_KEY_BROKER = 'booth_vitals_broker_url';
const STORAGE_KEY_ROOM = 'booth_vitals_room_id';

export const DEFAULT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
export const DEFAULT_ROOM_ID = 'qu-pavilion-2026';

const utf8Decoder = new TextDecoder('utf-8');

export function buildTopic(roomId) {
  const clean = (roomId || DEFAULT_ROOM_ID).trim().replace(/^\/+|\/+$/g, '') || DEFAULT_ROOM_ID;
  return `booth/vitals/live/${clean}`;
}

export function loadSavedMqttConfig() {
  const params = new URLSearchParams(window.location.search);
  const urlBroker = params.get('broker');
  const urlRoom = params.get('room');

  const brokerUrl =
    urlBroker || localStorage.getItem(STORAGE_KEY_BROKER) || DEFAULT_BROKER_URL;
  const roomId = urlRoom || localStorage.getItem(STORAGE_KEY_ROOM) || DEFAULT_ROOM_ID;

  return { brokerUrl, roomId, topic: buildTopic(roomId) };
}

export function saveMqttConfig(brokerUrl, roomId) {
  localStorage.setItem(STORAGE_KEY_BROKER, brokerUrl);
  localStorage.setItem(STORAGE_KEY_ROOM, roomId);
}

function decodeMqttPayload(payload) {
  if (typeof payload === 'string') return payload;
  if (payload instanceof Uint8Array) return utf8Decoder.decode(payload);
  if (payload && typeof payload.toString === 'function') return payload.toString('utf-8');
  return '';
}

function parseTelemetryMessage(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object') return null;

  const rawPeople = Array.isArray(parsed.people) ? parsed.people : [];
  const people = rawPeople.map((p, idx) => ({
    id: String(p.id ?? `p${idx + 1}`),
    label: p.label || `Subject ${String(idx + 1).padStart(2, '0')}`,
    x: Number(p.x ?? 0.5),
    y: Number(p.y ?? 0.5),
    heartRate: Number(p.heartRate ?? p.hr ?? 74),
    respirationRate: Number(p.respirationRate ?? p.rr ?? 15),
    confidence: Number(p.confidence ?? 0.96),
    state: p.state || 'nominal'
  }));

  const hasPresenters = Array.isArray(parsed.presenters);
  const presenters = hasPresenters
    ? parsed.presenters.map((pr, idx) => ({
        id: String(pr.id ?? `pres${idx + 1}`),
        label: pr.label || `Presenter ${String(idx + 1).padStart(2, '0')}`,
        x: Number(pr.x ?? 0.5),
        y: Number(pr.y ?? 0.5)
      }))
    : null;

  return {
    timestamp: Number(parsed.timestamp || Date.now()),
    mode: parsed.mode || 'manual',
    cameraPreset: parsed.cameraPreset || null,
    screenMode: parsed.screenMode || null,
    videoMuted: typeof parsed.videoMuted === 'boolean' ? parsed.videoMuted : null,
    count: people.length,
    people,
    presenters
  };
}

export class BoothMqttBridge {
  constructor({ onStatus, onTelemetry }) {
    this.onStatus = onStatus;
    this.onTelemetry = onTelemetry;
    this.client = null;
    this.brokerUrl = DEFAULT_BROKER_URL;
    this.roomId = DEFAULT_ROOM_ID;
    this.topic = buildTopic(DEFAULT_ROOM_ID);
    this.connected = false;
    this.receivedCount = 0;
  }

  connect(brokerUrl, roomId) {
    this.disconnect();
    this.brokerUrl = (brokerUrl || DEFAULT_BROKER_URL).trim();
    this.roomId = (roomId || DEFAULT_ROOM_ID).trim() || DEFAULT_ROOM_ID;
    this.topic = buildTopic(this.roomId);
    saveMqttConfig(this.brokerUrl, this.roomId);

    this.onStatus?.('connecting', `Connecting to broker...`, this.topic);

    const clientId = `booth_web_${Math.random().toString(16).slice(2, 10)}`;

    try {
      this.client = mqtt.connect(this.brokerUrl, {
        clientId,
        clean: true,
        protocolVersion: 4, // MQTT 3.1.1 (universal across EMQX, HiveMQ, Mosquitto)
        connectTimeout: 8000,
        reconnectPeriod: 2500,
        keepalive: 25
      });
    } catch (err) {
      this.onStatus?.('error', `Invalid broker URL: ${err.message}`, this.topic);
      return;
    }

    this.client.on('connect', () => {
      this.connected = true;
      this.client.subscribe(this.topic, { qos: 0 }, (err) => {
        if (err) {
          this.onStatus?.('error', `Subscribe failed: ${err.message}`, this.topic);
        } else {
          this.onStatus?.('connected', `MQTT ready · ${this.roomId}`, this.topic);
        }
      });
    });

    this.client.on('reconnect', () => {
      this.connected = false;
      this.onStatus?.('connecting', 'Reconnecting MQTT...', this.topic);
    });

    this.client.on('offline', () => {
      this.connected = false;
      this.onStatus?.('error', 'Broker offline', this.topic);
    });

    this.client.on('error', (err) => {
      this.connected = false;
      this.onStatus?.('error', `MQTT error: ${err?.message || 'connection failed'}`, this.topic);
    });

    this.client.on('message', (_topic, payloadBuffer) => {
      try {
        const text = decodeMqttPayload(payloadBuffer);
        const data = parseTelemetryMessage(text);
        if (data) {
          this.receivedCount++;
          this.onTelemetry?.(data, this.receivedCount);
        }
      } catch (err) {
        console.warn('[MQTT] Ignored malformed payload:', err);
      }
    });
  }

  disconnect() {
    if (this.client) {
      try {
        this.client.end(true);
      } catch (_) {}
      this.client = null;
    }
    this.connected = false;
  }
}
