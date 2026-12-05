import { Peer } from 'peerjs';

const STORAGE_KEY_ROOM = 'booth_vitals_room_id';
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
    ntfyTopic: `pbs_v3_hayat_${slug}`,
    ntfyAckTopic: `pbs_v3_ack_${slug}`,
    broadcastName: `pbs_v3_local_${clean}`
  };
}

export function loadSavedRoomConfig() {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  const roomId = sanitizeRoomId(urlRoom || localStorage.getItem(STORAGE_KEY_ROOM) || DEFAULT_ROOM_ID);
  return buildChannelNames(roomId);
}

export function saveRoomId(roomId) {
  localStorage.setItem(STORAGE_KEY_ROOM, sanitizeRoomId(roomId));
}

function parseTelemetryObject(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.type === 'ack' || parsed.type === 'viz_hello') return null;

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
    senderId: String(parsed.senderId || 'anon'),
    seq: Number(parsed.seq || 0),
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
 * Zero-MQTT, Port-443 Triple-Layer Realtime Receiver:
 *  1. Direct WebRTC Peer-to-Peer DataChannel via PeerJS (port 443 signaling, <15ms direct P2P)
 *  2. Firewall-proof HTTPS Port-443 SSE Cloud Relay via ntfy.sh (works through any HTTP/443 proxy)
 *  3. Same-origin BroadcastChannel (<1ms local multi-tab testing)
 */
export class BoothRealtimeReceiver {
  constructor({ onStatus, onTelemetry }) {
    this.onStatus = onStatus;
    this.onTelemetry = onTelemetry;

    this.channels = buildChannelNames(DEFAULT_ROOM_ID);
    this.roomId = this.channels.roomId;

    this.peer = null;
    this.conns = new Set();
    this.eventSource = null;
    this.broadcastChannel = null;
    this.reconnectTimer = null;

    this.receivedCount = 0;
    this.activeTransport = 'Standby';
    this.p2pState = 'connecting';
    this.httpsState = 'connecting';
    this.localState = 'idle';

    // Deduplicate across P2P + HTTPS + Local channels using (senderId -> highest seq)
    this._lastSeqBySender = new Map();
    this._lastTsBySender = new Map();
    this._disposed = false;
  }

  getChannelStates() {
    return {
      roomId: this.roomId,
      peerHostId: this.channels.peerHostId,
      ntfyTopic: this.channels.ntfyTopic,
      p2pPeers: this.conns.size,
      p2pState: this.p2pState,
      httpsState: this.httpsState,
      localState: this.localState,
      activeTransport: this.activeTransport,
      receivedCount: this.receivedCount
    };
  }

  connect(roomId) {
    this.disconnect();
    this._disposed = false;
    this.channels = buildChannelNames(roomId);
    this.roomId = this.channels.roomId;
    saveRoomId(this.roomId);

    this._lastSeqBySender.clear();
    this._lastTsBySender.clear();
    this.p2pState = 'connecting';
    this.httpsState = 'connecting';
    this.localState = 'ready';

    this._emitSummaryStatus();
    this._startLocalBroadcast();
    this._startHttpsRelay();
    this._startPeerHost();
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
      // Announce visualizer is online to any controller tab in same browser
      this.broadcastChannel.postMessage({ type: 'viz_hello', room: this.roomId });
    } catch (_) {
      this.localState = 'unavailable';
    }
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
          const payload = JSON.parse(envelope.message);
          this._handleRawPacket(payload, 'HTTPS-443');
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

    // Send one lightweight hello beacon so any already-open phone controller immediately re-links P2P & pushes state
    fetch(`https://ntfy.sh/${encodeURIComponent(this.channels.ntfyAckTopic)}`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'viz_hello',
        room: this.roomId,
        peerHostId: this.channels.peerHostId,
        ts: Date.now()
      })
    }).catch(() => {});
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
        if (type === 'unavailable-id') {
          // Another visualizer tab owns this peer ID; HTTPS-443 & BroadcastChannel still deliver everything!
          this.p2pState = 'secondary';
        } else {
          this.p2pState = 'fallback';
        }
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

  _handleRawPacket(rawObj, transportName) {
    const parsed = parseTelemetryObject(rawObj);
    if (!parsed) return null;

    // Deduplicate across P2P / HTTPS / Local channels
    const prevSeq = this._lastSeqBySender.get(parsed.senderId) ?? -1;
    const prevTs = this._lastTsBySender.get(parsed.senderId) ?? 0;
    if (parsed.seq > 0) {
      if (parsed.seq <= prevSeq && parsed.timestamp <= prevTs + 15000) {
        return null;
      }
      this._lastSeqBySender.set(parsed.senderId, parsed.seq);
    }
    this._lastTsBySender.set(parsed.senderId, parsed.timestamp);

    this.receivedCount++;
    this.activeTransport = transportName;
    this.onTelemetry?.(parsed, this.receivedCount, transportName);
    this._emitSummaryStatus();
    return parsed;
  }

  _emitSummaryStatus() {
    let state = 'connecting';
    let label = `Connecting · ${this.roomId}`;

    if (this.conns.size > 0) {
      state = 'connected';
      label =
        this.receivedCount > 0
          ? `P2P Direct · ${this.roomId} (RX #${this.receivedCount})`
          : `P2P Direct Linked · ${this.roomId}`;
    } else if (this.receivedCount > 0) {
      state = 'connected';
      label = `${this.activeTransport} · ${this.roomId} (RX #${this.receivedCount})`;
    } else if (this.p2pState === 'listening' || this.httpsState === 'ready') {
      state = 'connected';
      const readyVia =
        this.p2pState === 'listening' && this.httpsState === 'ready'
          ? 'P2P + HTTPS ready'
          : this.httpsState === 'ready'
            ? 'HTTPS-443 ready'
            : 'P2P ready';
      label = `${readyVia} · ${this.roomId}`;
    }

    this.onStatus?.(state, label, this.getChannelStates());
  }

  disconnect() {
    this._disposed = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;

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
