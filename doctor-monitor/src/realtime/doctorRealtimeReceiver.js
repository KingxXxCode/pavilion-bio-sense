import {
  EphemeralWsPool,
  KIND_CONTROL,
  KIND_TELEMETRY
} from './ephemeralWsRelay.js';

const STORAGE_KEY_ROOM = 'hayat_doctor_room_v1';
export const DEFAULT_ROOM_ID = 'qu-pavilion-2026';

export function sanitizeRoomId(raw) {
  const cleaned = (raw || DEFAULT_ROOM_ID)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || DEFAULT_ROOM_ID;
}

export function buildChannels(roomId) {
  const clean = sanitizeRoomId(roomId);
  const slug = clean.replace(/-/g, '_');
  return {
    roomId: clean,
    wsRoomTag: `pbs_v5_${slug}`,
    ntfyTopic: `pbs_v3_hayat_${slug}`,
    broadcastName: `pbs_v3_local_${clean}`
  };
}

export function loadSavedRoom() {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  return sanitizeRoomId(urlRoom || localStorage.getItem(STORAGE_KEY_ROOM) || DEFAULT_ROOM_ID);
}

export function saveExplicitRoom(roomId) {
  const clean = sanitizeRoomId(roomId);
  if (clean === DEFAULT_ROOM_ID) {
    localStorage.removeItem(STORAGE_KEY_ROOM);
  } else {
    localStorage.setItem(STORAGE_KEY_ROOM, clean);
  }
}

function normalizePatientLabel(rawLabel, idx) {
  const fallback = `Patient ${String(idx + 1).padStart(2, '0')}`;
  if (!rawLabel || typeof rawLabel !== 'string') return fallback;
  const cleaned = rawLabel.trim();
  if (!cleaned) return fallback;
  return cleaned.replace(/^(?:visitor|subject)\b/i, 'Patient');
}

function parseTelemetry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'ack' || raw.type === 'viz_hello' || raw.type === 'doc_hello') return null;

  const rawPeople = Array.isArray(raw.people) ? raw.people : [];
  const people = rawPeople.map((p, idx) => ({
    id: String(p.id ?? `p${idx + 1}`),
    label: normalizePatientLabel(p.label, idx),
    x: Number(p.x ?? 0.5),
    y: Number(p.y ?? 0.5),
    heartRate: Number(p.heartRate ?? p.hr ?? 74),
    respirationRate: Number(p.respirationRate ?? p.rr ?? 15),
    confidence: Number(p.confidence ?? 0.96),
    state: p.state || 'nominal'
  }));

  const presenters = Array.isArray(raw.presenters)
    ? raw.presenters.map((pr, idx) => ({
        id: String(pr.id ?? `pres${idx + 1}`),
        label: pr.label || `Presenter ${String(idx + 1).padStart(2, '0')}`,
        x: Number(pr.x ?? 0.5),
        y: Number(pr.y ?? 0.5)
      }))
    : [];

  return {
    senderId: String(raw.senderId || 'anon'),
    seq: Number(raw.seq || 0),
    isHeartbeat: Boolean(raw.isHeartbeat),
    timestamp: Number(raw.timestamp || Date.now()),
    mode: raw.mode || 'manual',
    people,
    presenters
  };
}

/**
 * Passive multi-screen telemetry receiver for the Doctor Clinical Monitor.
 * Deliberately does NOT claim the 3D Visualizer's PeerJS host ID so any number of
 * Doctor stations + the 3D Booth Visualizer can subscribe simultaneously via:
 *   1. 4-relay Port-443 Ephemeral WebSockets (WS-443, ~8-10 FPS smooth)
 *   2. Same-origin BroadcastChannel (<1ms local multi-tab)
 *   3. HTTPS-443 ntfy.sh SSE + safety poll fallback
 */
export class DoctorRealtimeReceiver {
  constructor({ onStatus, onTelemetry }) {
    this.onStatus = onStatus;
    this.onTelemetry = onTelemetry;

    this.channels = buildChannels(DEFAULT_ROOM_ID);
    this.roomId = this.channels.roomId;

    this.wsPool = null;
    this.eventSource = null;
    this.broadcastChannel = null;
    this.pollTimer = null;

    this.receivedCount = 0;
    this.activeTransport = 'Standby';
    this.wsState = 'connecting';
    this.httpsState = 'connecting';

    this._lastSeqBySender = new Map();
    this._lastTsBySender = new Map();
    this._lastFpBySender = new Map();
    this._lastVitalsBySender = new Map();
    this._activeSenderId = null;
    this._lastActiveSeenMs = 0;
    this._lastSseMsgMs = 0;
    this._disposed = false;
  }

  getState() {
    return {
      roomId: this.roomId,
      wsOpenCount: this.wsPool?.openCount || 0,
      wsState: this.wsState,
      httpsState: this.httpsState,
      activeTransport: this.activeTransport,
      receivedCount: this.receivedCount
    };
  }

  connect(roomId, { persist = false } = {}) {
    this.disconnect();
    this._disposed = false;
    this.channels = buildChannels(roomId);
    this.roomId = this.channels.roomId;
    if (persist) saveExplicitRoom(this.roomId);

    this._lastSeqBySender.clear();
    this._lastTsBySender.clear();
    this._lastFpBySender.clear();
    this._lastVitalsBySender.clear();
    this._activeSenderId = null;
    this._lastActiveSeenMs = 0;
    this.receivedCount = 0;
    this.activeTransport = 'Standby';
    this.wsState = 'connecting';
    this.httpsState = 'connecting';

    this._emitStatus();
    this._startLocalBroadcast();
    this._startEphemeralWs();
    this._startHttpsSse();
    this._startHttpsPoll();
  }

  _startLocalBroadcast() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.broadcastChannel = new BroadcastChannel(this.channels.broadcastName);
      this.broadcastChannel.onmessage = (ev) => {
        if (!ev.data) return;
        this._handlePacket(ev.data, 'Local Direct');
      };
      this.broadcastChannel.postMessage({ type: 'doc_hello', room: this.roomId });
    } catch (_) {}
  }

  _startEphemeralWs() {
    let sentHello = false;
    this.wsPool = new EphemeralWsPool({
      roomTag: this.channels.wsRoomTag,
      subscribeKinds: [KIND_TELEMETRY],
      onStatus: (openCount, total) => {
        if (this._disposed) return;
        this.wsState = openCount > 0 ? `${openCount}/${total} live` : 'reconnecting';
        if (openCount > 0 && !sentHello) {
          sentHello = true;
          this.wsPool.publish(KIND_CONTROL, {
            type: 'doc_hello',
            room: this.roomId,
            ts: Date.now()
          });
        }
        this._emitStatus();
      },
      onMessage: (payload) => {
        if (this._disposed) return;
        this._handlePacket(payload, 'WS-443');
      }
    });
    this.wsPool.connect();
  }

  _startHttpsSse() {
    const url = `https://ntfy.sh/${encodeURIComponent(this.channels.ntfyTopic)}/sse`;
    try {
      const es = new EventSource(url);
      this.eventSource = es;
      es.onopen = () => {
        if (this._disposed) return;
        this.httpsState = 'ready';
        this._emitStatus();
      };
      es.onmessage = (ev) => {
        if (this._disposed) return;
        this._lastSseMsgMs = Date.now();
        try {
          const envelope = JSON.parse(ev.data);
          if (envelope.event === 'message' && typeof envelope.message === 'string') {
            this._handlePacket(JSON.parse(envelope.message), 'HTTPS-443');
          }
        } catch (_) {}
      };
      es.onerror = () => {
        if (this._disposed) return;
        this.httpsState = 'reconnecting';
        this._emitStatus();
      };
    } catch (_) {
      this.httpsState = 'offline';
    }
  }

  _startHttpsPoll() {
    const poll = async () => {
      if (this._disposed) return;
      if (this.wsPool && this.wsPool.openCount > 0 && this.receivedCount > 0) return;
      if (Date.now() - this._lastSseMsgMs < 6000) return;
      try {
        const res = await fetch(
          `https://ntfy.sh/${encodeURIComponent(this.channels.ntfyTopic)}/json?poll=1&since=30s`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const lines = (await res.text()).trim().split('\n').filter(Boolean);
        for (const line of lines.slice(-3)) {
          try {
            const env = JSON.parse(line);
            if (env.event === 'message' && typeof env.message === 'string') {
              this._handlePacket(JSON.parse(env.message), 'HTTPS-443');
            }
          } catch (_) {}
        }
      } catch (_) {}
    };
    this.pollTimer = setInterval(poll, 4500);
  }

  _fingerprint(p) {
    const people = p.people.map((x) => `${x.id}:${x.x.toFixed(2)},${x.y.toFixed(2)}`).join('|');
    const pres = p.presenters.map((x) => `${x.id}:${x.x.toFixed(2)},${x.y.toFixed(2)}`).join('|');
    return `${p.mode}#${people}#${pres}`;
  }

  _vitalsEdited(senderId, parsed) {
    const prev = this._lastVitalsBySender.get(senderId);
    const next = new Map(
      parsed.people.map((p) => [p.id, { hr: p.heartRate, rr: p.respirationRate }])
    );
    this._lastVitalsBySender.set(senderId, next);
    if (!prev || prev.size !== next.size) return false;
    for (const [id, v] of next.entries()) {
      const old = prev.get(id);
      if (!old) return true;
      if (Math.abs(v.hr - old.hr) >= 5 || Math.abs(v.rr - old.rr) >= 3) return true;
    }
    return false;
  }

  _handlePacket(raw, transport) {
    const parsed = parseTelemetry(raw);
    if (!parsed) return null;

    const prevSeq = this._lastSeqBySender.get(parsed.senderId) ?? -1;
    const prevTs = this._lastTsBySender.get(parsed.senderId) ?? 0;
    if (parsed.seq > 0) {
      if (parsed.seq <= prevSeq && parsed.timestamp <= prevTs + 15000) {
        return null;
      }
      this._lastSeqBySender.set(parsed.senderId, parsed.seq);
    }
    this._lastTsBySender.set(parsed.senderId, parsed.timestamp);

    const fp = this._fingerprint(parsed);
    const prevFp = this._lastFpBySender.get(parsed.senderId);
    const vitalsChanged = this._vitalsEdited(parsed.senderId, parsed);
    this._lastFpBySender.set(parsed.senderId, fp);

    const hasPrev = prevFp !== undefined;
    const stateChanged = hasPrev ? fp !== prevFp || vitalsChanged : false;
    const isPassive = parsed.isHeartbeat || (hasPrev && !stateChanged);

    const now = Date.now();
    const activeAlive = this._activeSenderId !== null && now - this._lastActiveSeenMs < 45000;
    if (this._activeSenderId && parsed.senderId !== this._activeSenderId) {
      if ((!stateChanged || isPassive) && activeAlive) {
        return null;
      }
      this._activeSenderId = parsed.senderId;
      this._lastActiveSeenMs = now;
    } else {
      this._activeSenderId = parsed.senderId;
      this._lastActiveSeenMs = now;
    }

    this.receivedCount++;
    this.activeTransport = transport;
    this.onTelemetry?.(parsed, this.receivedCount, transport);
    this._emitStatus();
    return parsed;
  }

  _emitStatus() {
    let status = 'connecting';
    let label = `Linking · ${this.roomId}`;

    if (this.receivedCount > 0) {
      status = 'live';
      label = `${this.activeTransport} · RX #${this.receivedCount}`;
    } else if ((this.wsPool && this.wsPool.openCount > 0) || this.httpsState === 'ready') {
      status = 'ready';
      label = `WS ${this.wsState}`;
    }

    this.onStatus?.(status, label, this.getState());
  }

  disconnect() {
    this._disposed = true;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.wsPool) {
      try {
        this.wsPool.disconnect();
      } catch (_) {}
      this.wsPool = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch (_) {}
      this.eventSource = null;
    }
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.close();
      } catch (_) {}
      this.broadcastChannel = null;
    }
  }
}
