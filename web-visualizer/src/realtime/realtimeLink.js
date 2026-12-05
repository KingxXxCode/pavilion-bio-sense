import { Peer } from 'peerjs';
import {
  EphemeralWsPool,
  KIND_CONTROL,
  KIND_TELEMETRY
} from './ephemeralWsRelay.js';

const STORAGE_KEY_ROOM = 'booth_vitals_explicit_room_v4';
export const DEFAULT_ROOM_ID = 'qu-pavilion-2026';

export function sanitizeRoomId(raw) {
  const cleaned = (raw || DEFAULT_ROOM_ID)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || DEFAULT_ROOM_ID;
}

export function buildChannelNames(roomId) {
  const clean = sanitizeRoomId(roomId);
  const slug = clean.replace(/-/g, '_');
  return {
    roomId: clean,
    peerHostId: `pbs-v3-host-${clean}`,
    wsRoomTag: `pbs_v5_${slug}`,
    ntfyTopic: `pbs_v3_hayat_${slug}`,
    ntfyAckTopic: `pbs_v3_ack_${slug}`,
    broadcastName: `pbs_v3_local_${clean}`
  };
}

export function loadSavedRoomConfig() {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  // Root URL always defaults cleanly to qu-pavilion-2026 unless explicitly saved via Apply Room
  const roomId = sanitizeRoomId(
    urlRoom || localStorage.getItem(STORAGE_KEY_ROOM) || DEFAULT_ROOM_ID
  );
  return buildChannelNames(roomId);
}

export function saveExplicitRoomId(roomId) {
  const clean = sanitizeRoomId(roomId);
  if (clean === DEFAULT_ROOM_ID) {
    localStorage.removeItem(STORAGE_KEY_ROOM);
  } else {
    localStorage.setItem(STORAGE_KEY_ROOM, clean);
  }
}

function parseTelemetryObject(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.type === 'ack' || parsed.type === 'viz_hello') return null;

  const rawPeople = Array.isArray(parsed.people) ? parsed.people : [];
  const people = rawPeople.map((p, idx) => ({
    id: String(p.id ?? `p${idx + 1}`),
    label: String(p.label || `Patient ${String(idx + 1).padStart(2, '0')}`).replace(/^(?:visitor|subject)\b/i, 'Patient'),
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
    senderId: String(parsed.senderId || 'anon'),
    seq: Number(parsed.seq || 0),
    isHeartbeat: Boolean(parsed.isHeartbeat),
    interactionTs: Number(parsed.interactionTs || parsed.timestamp || 0),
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

/**
 * Zero-MQTT, Port-443 Quad-Layer Realtime Receiver (v4):
 *  1. Direct WebRTC Peer-to-Peer DataChannel via PeerJS (port 443 signaling, <15ms direct P2P)
 *  2. Firewall-proof HTTPS Port-443 SSE Stream via ntfy.sh
 *  3. Automatic HTTPS Port-443 Polling safety net (recovers if a proxy buffers SSE or tab sleeps)
 *  4. Same-origin BroadcastChannel (<1ms local multi-tab testing)
 *
 * Also prevents idle background controller tabs from overwriting the active controller.
 */
export class BoothRealtimeReceiver {
  constructor({ onStatus, onTelemetry }) {
    this.onStatus = onStatus;
    this.onTelemetry = onTelemetry;

    this.channels = buildChannelNames(DEFAULT_ROOM_ID);
    this.roomId = this.channels.roomId;

    this.peer = null;
    this.conns = new Set();
    this.wsPool = null;
    this.eventSource = null;
    this.broadcastChannel = null;
    this.reconnectTimer = null;
    this.pollTimer = null;

    this.receivedCount = 0;
    this.activeTransport = 'Standby';
    this.p2pState = 'connecting';
    this.wsState = 'connecting';
    this.httpsState = 'connecting';
    this.localState = 'idle';

    // Deduplication & active-controller ownership (prevents forgotten tabs fighting active phone)
    this._lastSeqBySender = new Map();
    this._lastTsBySender = new Map();
    this._lastFingerprintBySender = new Map();
    this._lastVitalsSigBySender = new Map();
    this._activeSenderId = null;
    this._lastActiveSeenMs = 0;
    this._lastSseMsgMs = 0;
    this._lastWsAckSentMs = 0;
    this._lastHttpsAckSentMs = 0;
    this._disposed = false;
  }

  getChannelStates() {
    return {
      roomId: this.roomId,
      peerHostId: this.channels.peerHostId,
      ntfyTopic: this.channels.ntfyTopic,
      p2pPeers: this.conns.size,
      p2pState: this.p2pState,
      wsState: this.wsState,
      httpsState: this.httpsState,
      localState: this.localState,
      activeTransport: this.activeTransport,
      receivedCount: this.receivedCount
    };
  }

  connect(roomId, { persist = false } = {}) {
    this.disconnect();
    this._disposed = false;
    this.channels = buildChannelNames(roomId);
    this.roomId = this.channels.roomId;
    if (persist) {
      saveExplicitRoomId(this.roomId);
    }

    this._lastSeqBySender.clear();
    this._lastTsBySender.clear();
    this._lastFingerprintBySender.clear();
    this._lastVitalsSigBySender.clear();
    this._activeSenderId = null;
    this._lastActiveSeenMs = 0;
    this.p2pState = 'connecting';
    this.wsState = 'connecting';
    this.httpsState = 'connecting';
    this.localState = 'ready';

    this._emitSummaryStatus();
    this._startLocalBroadcast();
    this._startEphemeralWs();
    this._startHttpsRelay();
    this._startHttpsPollSafetyNet();
    this._startPeerHost();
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
            type: 'viz_hello',
            room: this.roomId,
            ts: Date.now()
          });
        }
        this._emitSummaryStatus();
      },
      onMessage: (payload) => {
        if (this._disposed) return;
        const accepted = this._handleRawPacket(payload, 'WS-443');
        if (accepted) {
          const now = Date.now();
          if (now - this._lastWsAckSentMs >= 450) {
            this._lastWsAckSentMs = now;
            this.wsPool?.publish(KIND_CONTROL, {
              type: 'ack',
              seq: accepted.seq,
              rxCount: this.receivedCount,
              via: 'WS-443',
              ts: now
            });
          }
        }
      }
    });
    this.wsPool.connect();
  }

  _startLocalBroadcast() {
    if (typeof BroadcastChannel === 'undefined') {
      this.localState = 'unsupported';
      return;
    }
    try {
      this.broadcastChannel = new BroadcastChannel(this.channels.broadcastName);
      this.localState = 'ready';
      this.broadcastChannel.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        const accepted = this._handleRawPacket(msg, 'Local Direct');
        if (accepted) {
          try {
            this.broadcastChannel.postMessage({
              type: 'ack',
              seq: accepted.seq,
              rxCount: this.receivedCount,
              via: 'Local Direct'
            });
          } catch (_) {}
        }
      };
      this.broadcastChannel.postMessage({ type: 'viz_hello', room: this.roomId });
    } catch (_) {
      this.localState = 'unavailable';
    }
  }

  _sendHttpsAckOrHello(type, seq = 0) {
    const now = Date.now();
    if (type === 'ack' && now - this._lastHttpsAckSentMs < 4500) return;
    this._lastHttpsAckSentMs = now;

    fetch(`https://ntfy.sh/${encodeURIComponent(this.channels.ntfyAckTopic)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        type,
        room: this.roomId,
        peerHostId: this.channels.peerHostId,
        seq,
        rxCount: this.receivedCount,
        via: 'HTTPS-443',
        ts: now
      })
    }).catch(() => {});
  }

  _startHttpsRelay() {
    const sseUrl = `https://ntfy.sh/${encodeURIComponent(this.channels.ntfyTopic)}/sse?since=20s`;
    try {
      this.eventSource = new EventSource(sseUrl);
      this.eventSource.onopen = () => {
        if (this._disposed) return;
        this.httpsState = 'ready';
        this._emitSummaryStatus();
      };
      this.eventSource.onmessage = (ev) => {
        if (this._disposed || !ev.data) return;
        try {
          const envelope = JSON.parse(ev.data);
          if (envelope.event !== 'message' || !envelope.message) return;
          this._lastSseMsgMs = Date.now();
          const payload = JSON.parse(envelope.message);
          const accepted = this._handleRawPacket(payload, 'HTTPS-443');
          if (accepted) {
            this._sendHttpsAckOrHello('ack', accepted.seq);
          }
        } catch (_) {}
      };
      this.eventSource.onerror = () => {
        if (this._disposed) return;
        this.httpsState = 'reconnecting';
        this._emitSummaryStatus();
      };
    } catch (_) {
      this.httpsState = 'error';
    }

    // Announce visualizer boot so any open phone immediately re-links P2P & pushes state
    this._sendHttpsAckOrHello('viz_hello', 0);
  }

  _startHttpsPollSafetyNet() {
    // Only polls if WebRTC P2P is NOT active AND SSE hasn't delivered in the last 3s
    this.pollTimer = setInterval(async () => {
      if (this._disposed || this.conns.size > 0) return;
      if (Date.now() - this._lastSseMsgMs < 3200) return;
      try {
        const res = await fetch(
          `https://ntfy.sh/${encodeURIComponent(this.channels.ntfyTopic)}/json?poll=1&since=8s`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const text = await res.text();
        if (!text.trim()) return;
        const lines = text.trim().split('\n');
        let lastAccepted = null;
        for (const line of lines) {
          try {
            const env = JSON.parse(line);
            if (env.event !== 'message' || !env.message) continue;
            const payload = JSON.parse(env.message);
            const acc = this._handleRawPacket(payload, 'HTTPS-443');
            if (acc) lastAccepted = acc;
          } catch (_) {}
        }
        if (lastAccepted) {
          this.httpsState = 'ready';
          this._sendHttpsAckOrHello('ack', lastAccepted.seq);
        }
      } catch (_) {}
    }, 3500);
  }

  _startPeerHost() {
    try {
      const peer = new Peer(this.channels.peerHostId, {
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' }
          ]
        }
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this._disposed || this.peer !== peer) return;
        this.p2pState = 'listening';
        this._emitSummaryStatus();
      });

      peer.on('connection', (conn) => {
        if (this._disposed || this.peer !== peer) return;
        this._attachDataConnection(conn);
      });

      peer.on('disconnected', () => {
        if (this._disposed || this.peer !== peer) return;
        this.p2pState = 'reconnecting';
        this._emitSummaryStatus();
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => {
          if (!this._disposed && this.peer === peer && !peer.destroyed) {
            try {
              peer.reconnect();
            } catch (_) {}
          }
        }, 2200);
      });

      peer.on('error', (err) => {
        if (this._disposed || this.peer !== peer) return;
        const type = err?.type || '';
        this.p2pState = type === 'unavailable-id' ? 'secondary' : 'fallback';
        this._emitSummaryStatus();
      });
    } catch (_) {
      this.p2pState = 'fallback';
      this._emitSummaryStatus();
    }
  }

  _attachDataConnection(conn) {
    conn.on('open', () => {
      this.conns.add(conn);
      this.p2pState = 'connected';
      this._emitSummaryStatus();
      try {
        conn.send({ type: 'viz_hello', room: this.roomId, rxCount: this.receivedCount });
      } catch (_) {}
    });

    conn.on('data', (raw) => {
      let obj = raw;
      if (typeof raw === 'string') {
        try {
          obj = JSON.parse(raw);
        } catch (_) {
          return;
        }
      }
      const accepted = this._handleRawPacket(obj, 'WebRTC P2P');
      if (accepted && conn.open) {
        try {
          conn.send({
            type: 'ack',
            seq: accepted.seq,
            rxCount: this.receivedCount,
            via: 'WebRTC P2P'
          });
        } catch (_) {}
      }
    });

    const cleanup = () => {
      this.conns.delete(conn);
      if (this.conns.size === 0 && this.p2pState === 'connected') {
        this.p2pState = 'listening';
        this._emitSummaryStatus();
      }
    };
    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }

  _computeStructuralFingerprint(parsed) {
    const pSig = parsed.people
      .map((p) => `${p.id}:${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join('|');
    const prSig = (parsed.presenters || [])
      .map((pr) => `${pr.id}:${pr.x.toFixed(2)},${pr.y.toFixed(2)}`)
      .join('|');
    return [
      parsed.mode,
      parsed.cameraPreset || '',
      parsed.screenMode || '',
      String(parsed.videoMuted),
      pSig,
      prSig
    ].join('#');
  }

  _hasSignificantVitalsChange(senderId, parsed) {
    const prev = this._lastVitalsSigBySender.get(senderId);
    const next = new Map(
      parsed.people.map((p) => [p.id, { hr: p.heartRate, rr: p.respirationRate }])
    );
    this._lastVitalsSigBySender.set(senderId, next);
    if (!prev || prev.size !== next.size) return false;
    for (const [id, v] of next.entries()) {
      const old = prev.get(id);
      if (!old) return true;
      // Ignore small organic drift (+/-3 bpm, +/-2 rpm); treat slider moves as real user edits
      if (Math.abs(v.hr - old.hr) >= 5 || Math.abs(v.rr - old.rr) >= 3) {
        return true;
      }
    }
    return false;
  }

  _handleRawPacket(rawObj, transportName) {
    const parsed = parseTelemetryObject(rawObj);
    if (!parsed) return null;

    // 1. Deduplicate identical or out-of-order packets from the same sender
    const prevSeq = this._lastSeqBySender.get(parsed.senderId) ?? -1;
    const prevTs = this._lastTsBySender.get(parsed.senderId) ?? 0;
    if (parsed.seq > 0) {
      if (parsed.seq <= prevSeq && parsed.timestamp <= prevTs + 15000) {
        return null;
      }
      this._lastSeqBySender.set(parsed.senderId, parsed.seq);
    }
    this._lastTsBySender.set(parsed.senderId, parsed.timestamp);

    // 2. Detect whether this sender actually made a real edit vs passive/idle heartbeat
    const fp = this._computeStructuralFingerprint(parsed);
    const prevFp = this._lastFingerprintBySender.get(parsed.senderId);
    const vitalsEdited = this._hasSignificantVitalsChange(parsed.senderId, parsed);
    this._lastFingerprintBySender.set(parsed.senderId, fp);

    const hasPrev = prevFp !== undefined;
    const stateChanged = hasPrev ? fp !== prevFp || vitalsEdited : false;
    const isPassiveHeartbeat = parsed.isHeartbeat || (hasPrev && !stateChanged);

    const now = Date.now();
    const activeStillAlive =
      this._activeSenderId !== null && now - this._lastActiveSeenMs < 45000;

    if (this._activeSenderId && parsed.senderId !== this._activeSenderId) {
      // Another controller tab can ONLY take over if the user genuinely edited something on it
      // (or if the previous active controller has gone completely silent for 45s)
      if (!stateChanged && activeStillAlive) {
        return null;
      }
      if (isPassiveHeartbeat && activeStillAlive) {
        return null;
      }
      this._activeSenderId = parsed.senderId;
      this._lastActiveSeenMs = now;
    } else {
      this._activeSenderId = parsed.senderId;
      this._lastActiveSeenMs = now;
    }

    this.receivedCount++;
    this.activeTransport = transportName;
    this.onTelemetry?.(parsed, this.receivedCount, transportName);
    this._emitSummaryStatus();
    return parsed;
  }

  _emitSummaryStatus() {
    let state = 'connecting';
    let label = `Linking v5 · ${this.roomId}`;

    if (this.conns.size > 0) {
      state = 'connected';
      label =
        this.receivedCount > 0
          ? `P2P Direct · ${this.roomId} (RX #${this.receivedCount})`
          : `P2P Linked · ${this.roomId}`;
    } else if (this.receivedCount > 0) {
      state = 'connected';
      label = `${this.activeTransport} · ${this.roomId} (RX #${this.receivedCount})`;
    } else if (
      (this.wsPool && this.wsPool.openCount > 0) ||
      this.p2pState === 'listening' ||
      this.httpsState === 'ready'
    ) {
      state = 'connected';
      label = `v5 Ready · ${this.roomId}`;
    }

    this.onStatus?.(state, label, this.getChannelStates());
  }

  disconnect() {
    this._disposed = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this.pollTimer);
    this.pollTimer = null;

    if (this.wsPool) {
      try {
        this.wsPool.disconnect();
      } catch (_) {}
      this.wsPool = null;
    }

    for (const c of this.conns) {
      try {
        c.close();
      } catch (_) {}
    }
    this.conns.clear();

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch (_) {}
      this.peer = null;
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
