import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const enc = new TextEncoder();

export const EPHEMERAL_RELAYS = [
  'wss://relay.snort.social',
  'wss://nostr.mom',
  'wss://nos.lol',
  'wss://relay.primal.net'
];

export const KIND_TELEMETRY = 21337;
export const KIND_CONTROL = 21338;

function signEvent(privKey, pubHex, kind, roomTag, payloadObj) {
  const created_at = Math.floor(Date.now() / 1000);
  const tags = [['t', roomTag]];
  const content = JSON.stringify(payloadObj);
  const serialized = JSON.stringify([0, pubHex, created_at, kind, tags, content]);
  const idBytes = sha256(enc.encode(serialized));
  const id = bytesToHex(idBytes);
  const sig = bytesToHex(schnorr.sign(idBytes, privKey));
  return { id, pubkey: pubHex, created_at, kind, tags, content, sig };
}

export class EphemeralWsPool {
  constructor({ roomTag, subscribeKinds = [], onMessage, onStatus }) {
    this.roomTag = roomTag;
    this.subscribeKinds = subscribeKinds;
    this.onMessage = onMessage;
    this.onStatus = onStatus;

    this.privKey = crypto.getRandomValues(new Uint8Array(32));
    this.pubHex = bytesToHex(schnorr.getPublicKey(this.privKey));
    this.sockets = new Map();
    this.seenEventIds = new Set();
    this.disposed = false;
    this.openCount = 0;
  }

  connect() {
    this.disposed = false;
    for (const url of EPHEMERAL_RELAYS) {
      this._connectOne(url);
    }
  }

  _connectOne(url) {
    if (this.disposed) return;
    const prev = this.sockets.get(url);
    if (prev?.retryTimer) clearTimeout(prev.retryTimer);
    if (prev?.ws) {
      try {
        prev.ws.close();
      } catch (_) {}
    }

    const entry = { ws: null, open: false, retryTimer: null };
    this.sockets.set(url, entry);

    let ws;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      this._scheduleRetry(url, entry);
      return;
    }
    entry.ws = ws;

    ws.addEventListener('open', () => {
      if (this.disposed || entry.ws !== ws) return;
      entry.open = true;
      this._updateOpenCount();
      if (this.subscribeKinds.length > 0) {
        try {
          ws.send(
            JSON.stringify([
              'REQ',
              'pbs_doc_sub',
              { kinds: this.subscribeKinds, '#t': [this.roomTag] }
            ])
          );
        } catch (_) {}
      }
    });

    ws.addEventListener('message', (ev) => {
      if (this.disposed) return;
      try {
        const frame = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        if (!Array.isArray(frame) || frame[0] !== 'EVENT' || !frame[2]) return;
        const event = frame[2];
        if (!event.id || !event.content) return;
        if (this.seenEventIds.has(event.id)) return;
        this.seenEventIds.add(event.id);
        if (this.seenEventIds.size > 400) {
          const arr = Array.from(this.seenEventIds);
          this.seenEventIds = new Set(arr.slice(-200));
        }
        const payload = JSON.parse(event.content);
        this.onMessage?.(payload, event.kind, url);
      } catch (_) {}
    });

    const onDown = () => {
      if (entry.ws !== ws) return;
      const wasOpen = entry.open;
      entry.open = false;
      if (wasOpen) this._updateOpenCount();
      this._scheduleRetry(url, entry);
    };

    ws.addEventListener('close', onDown);
    ws.addEventListener('error', onDown);
  }

  _scheduleRetry(url, entry) {
    if (this.disposed) return;
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = setTimeout(() => this._connectOne(url), 3200);
  }

  _updateOpenCount() {
    let count = 0;
    for (const e of this.sockets.values()) {
      if (e.open) count++;
    }
    this.openCount = count;
    this.onStatus?.(count, EPHEMERAL_RELAYS.length);
  }

  publish(kind, payloadObj) {
    if (this.disposed) return 0;
    const openSockets = [];
    for (const e of this.sockets.values()) {
      if (e.open && e.ws && e.ws.readyState === 1) {
        openSockets.push(e.ws);
      }
    }
    if (openSockets.length === 0) return 0;

    const ev = signEvent(this.privKey, this.pubHex, kind, this.roomTag, payloadObj);
    const frame = JSON.stringify(['EVENT', ev]);
    let sent = 0;
    for (const ws of openSockets.slice(0, 3)) {
      try {
        ws.send(frame);
        sent++;
      } catch (_) {}
    }
    return sent;
  }

  disconnect() {
    this.disposed = true;
    for (const e of this.sockets.values()) {
      if (e.retryTimer) clearTimeout(e.retryTimer);
      if (e.ws) {
        try {
          e.ws.close();
        } catch (_) {}
      }
    }
    this.sockets.clear();
    this.openCount = 0;
  }
}
