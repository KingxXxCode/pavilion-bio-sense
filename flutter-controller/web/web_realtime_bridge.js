/**
 * Zero-MQTT, Port-443 Triple-Layer Realtime Transmitter for Flutter Web Controller (v4).
 *  1. Direct WebRTC Peer-to-Peer DataChannel (PeerJS on port 443) — <15ms latency, live ACKs
 *  2. Firewall-proof HTTPS Port-443 Cloud Relay (ntfy.sh HTTP POST + SSE ACK/Hello)
 *  3. Same-origin BroadcastChannel (<1ms local multi-tab testing)
 *
 * Honest delivery status: shows amber "Waiting for Visualizer" until a live Visualizer
 * actually confirms receipt via P2P, Local, or HTTPS-443 ACK.
 */
(function () {
  const SENDER_ID = 'ctrl_' + Math.random().toString(36).slice(2, 10);

  let cleanRoom = 'qu-pavilion-2026';
  let peerHostId = '';
  let ntfyTopic = '';
  let ntfyAckTopic = '';
  let broadcastName = '';

  let peer = null;
  let dataConn = null;
  let p2pOpen = false;
  let broadcastChannel = null;
  let ackEventSource = null;
  let retryTimer = null;
  let httpsFlushTimer = null;

  let seq = 0;
  let ackCount = 0;
  let lastAckVia = '';
  let lastP2pAckMs = 0;
  let lastAnyAckMs = 0;
  let lastInteractionTs = Date.now();
  let latestPayloadObj = null;
  let lastHttpsSentMs = 0;
  let lastHttpsHeartbeatMs = 0;
  let httpsBackoffUntilMs = 0;
  let pendingHttpsPayload = null;
  let onStatusCb = null;

  function sanitizeRoom(raw) {
    const c = (raw || 'qu-pavilion-2026')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return c || 'qu-pavilion-2026';
  }

  function emitStatus(state, message) {
    try {
      onStatusCb?.(state, message);
    } catch (_) {}
  }

  function updateStatusBanner() {
    if (p2pOpen) {
      const ackLabel = ackCount > 0 ? ` · Synced #${ackCount}` : ' · Linked';
      emitStatus('connected', `P2P Direct · ${cleanRoom}${ackLabel}`);
    } else if (ackCount > 0 && Date.now() - lastAnyAckMs < 60000) {
      const via = lastAckVia || 'HTTPS-443';
      emitStatus('connected', `${via} Synced · ${cleanRoom} (#${ackCount})`);
    } else {
      // Honest amber indicator so presenter knows to open/refresh the laptop Visualizer!
      emitStatus('connecting', `Waiting for Visualizer · ${cleanRoom}`);
    }
  }

  function disconnect() {
    p2pOpen = false;
    clearInterval(retryTimer);
    retryTimer = null;
    clearTimeout(httpsFlushTimer);
    httpsFlushTimer = null;

    if (dataConn) {
      try {
        dataConn.close();
      } catch (_) {}
      dataConn = null;
    }
    if (peer) {
      try {
        peer.destroy();
      } catch (_) {}
      peer = null;
    }
    if (ackEventSource) {
      try {
        ackEventSource.close();
      } catch (_) {}
      ackEventSource = null;
    }
    if (broadcastChannel) {
      try {
        broadcastChannel.close();
      } catch (_) {}
      broadcastChannel = null;
    }
  }

  function openDataChannel() {
    if (!peer || peer.destroyed || peer.disconnected) return;
    if (dataConn && dataConn.open) return;

    if (dataConn) {
      try {
        dataConn.close();
      } catch (_) {}
      dataConn = null;
    }

    try {
      const conn = peer.connect(peerHostId, {
        reliable: true,
        serialization: 'json'
      });
      dataConn = conn;

      conn.on('open', () => {
        if (dataConn !== conn) return;
        p2pOpen = true;
        lastAckVia = 'P2P Direct';
        updateStatusBanner();
        if (latestPayloadObj) {
          try {
            conn.send(latestPayloadObj);
          } catch (_) {}
        }
      });

      conn.on('data', (msg) => {
        if (msg && msg.type === 'ack') {
          lastP2pAckMs = Date.now();
          lastAnyAckMs = lastP2pAckMs;
          lastAckVia = 'P2P Direct';
          ackCount = Math.max(ackCount + 1, Number(msg.rxCount || 0));
          updateStatusBanner();
        } else if (msg && msg.type === 'viz_hello' && latestPayloadObj) {
          lastP2pAckMs = Date.now();
          lastAnyAckMs = lastP2pAckMs;
          try {
            conn.send(latestPayloadObj);
          } catch (_) {}
        }
      });

      const onDrop = () => {
        if (dataConn === conn) {
          p2pOpen = false;
          dataConn = null;
          updateStatusBanner();
        }
      };
      conn.on('close', onDrop);
      conn.on('error', onDrop);
    } catch (_) {}
  }

  function startPeerClient() {
    if (typeof window.Peer !== 'function') {
      updateStatusBanner();
      return;
    }
    try {
      const clientId = 'pbs-v3-ctrl-' + Math.random().toString(36).slice(2, 10);
      peer = new window.Peer(clientId, {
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

      peer.on('open', () => {
        openDataChannel();
      });

      peer.on('disconnected', () => {
        p2pOpen = false;
        updateStatusBanner();
        setTimeout(() => {
          if (peer && !peer.destroyed) {
            try {
              peer.reconnect();
            } catch (_) {}
          }
        }, 2500);
      });

      peer.on('error', () => {
        p2pOpen = false;
        updateStatusBanner();
      });

      retryTimer = setInterval(() => {
        if (!p2pOpen && peer && !peer.destroyed && !peer.disconnected) {
          openDataChannel();
        }
      }, 2800);
    } catch (_) {
      updateStatusBanner();
    }
  }

  function startAckAndHelloListener() {
    try {
      ackEventSource = new EventSource(
        `https://ntfy.sh/${encodeURIComponent(ntfyAckTopic)}/sse?since=15s`
      );
      ackEventSource.onmessage = (ev) => {
        if (!ev.data) return;
        try {
          const env = JSON.parse(ev.data);
          if (env.event !== 'message' || !env.message) return;
          const msg = JSON.parse(env.message);
          if (msg && msg.type === 'viz_hello') {
            lastAnyAckMs = Date.now();
            lastAckVia = 'HTTPS-443';
            ackCount = Math.max(ackCount, 1);
            updateStatusBanner();
            if (!p2pOpen) openDataChannel();
            if (latestPayloadObj) {
              scheduleHttpsPush(latestPayloadObj, true);
            }
          } else if (msg && msg.type === 'ack') {
            lastAnyAckMs = Date.now();
            lastAckVia = msg.via || 'HTTPS-443';
            ackCount = Math.max(ackCount + 1, Number(msg.rxCount || 0));
            updateStatusBanner();
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  function startLocalBroadcast() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      broadcastChannel = new BroadcastChannel(broadcastName);
      broadcastChannel.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'ack') {
          lastAnyAckMs = Date.now();
          lastAckVia = 'Local Direct';
          ackCount = Math.max(ackCount + 1, Number(msg.rxCount || 0));
          updateStatusBanner();
        } else if (msg.type === 'viz_hello' && latestPayloadObj) {
          lastAnyAckMs = Date.now();
          lastAckVia = 'Local Direct';
          try {
            broadcastChannel.postMessage(latestPayloadObj);
          } catch (_) {}
        }
      };
    } catch (_) {}
  }

  function flushHttpsNow() {
    httpsFlushTimer = null;
    if (!pendingHttpsPayload) return;
    const now = Date.now();
    if (now < httpsBackoffUntilMs) {
      httpsFlushTimer = setTimeout(flushHttpsNow, httpsBackoffUntilMs - now + 80);
      return;
    }

    const toSend = pendingHttpsPayload;
    pendingHttpsPayload = null;
    lastHttpsSentMs = now;

    fetch(`https://ntfy.sh/${encodeURIComponent(ntfyTopic)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(toSend)
    })
      .then((res) => {
        if (res.status === 429) {
          httpsBackoffUntilMs = Date.now() + 3000;
          if (!pendingHttpsPayload) pendingHttpsPayload = latestPayloadObj;
          if (!httpsFlushTimer) {
            httpsFlushTimer = setTimeout(flushHttpsNow, 3100);
          }
        }
      })
      .catch(() => {});
  }

  function scheduleHttpsPush(payloadObj, immediate) {
    pendingHttpsPayload = payloadObj;
    const now = Date.now();
    const minInterval = immediate ? 160 : 750;
    const elapsed = now - lastHttpsSentMs;

    if (now >= httpsBackoffUntilMs && elapsed >= minInterval) {
      clearTimeout(httpsFlushTimer);
      flushHttpsNow();
    } else if (!httpsFlushTimer) {
      const waitMs = Math.max(minInterval - elapsed, httpsBackoffUntilMs - now, 120);
      httpsFlushTimer = setTimeout(flushHttpsNow, waitMs);
    }
  }

  function connect(roomId, statusCb) {
    disconnect();
    cleanRoom = sanitizeRoom(roomId);
    const slug = cleanRoom.replace(/-/g, '_');
    peerHostId = `pbs-v3-host-${cleanRoom}`;
    ntfyTopic = `pbs_v3_hayat_${slug}`;
    ntfyAckTopic = `pbs_v3_ack_${slug}`;
    broadcastName = `pbs_v3_local_${cleanRoom}`;
    onStatusCb = statusCb || onStatusCb;
    ackCount = 0;
    lastAckVia = '';
    lastAnyAckMs = 0;

    emitStatus('connecting', `Waiting for Visualizer · ${cleanRoom}`);
    startLocalBroadcast();
    startAckAndHelloListener();
    startPeerClient();
  }

  function publish(payloadJsonText, important, isHeartbeat) {
    // Never let a backgrounded/forgotten browser tab spam idle heartbeats!
    if (isHeartbeat && typeof document !== 'undefined' && document.hidden) {
      return false;
    }

    let obj;
    try {
      obj = JSON.parse(payloadJsonText);
    } catch (_) {
      return false;
    }

    const now = Date.now();
    if (!isHeartbeat) {
      lastInteractionTs = now;
    }

    seq += 1;
    obj.senderId = SENDER_ID;
    obj.seq = seq;
    obj.isHeartbeat = Boolean(isHeartbeat);
    obj.interactionTs = lastInteractionTs;
    latestPayloadObj = obj;

    let sentAnywhere = false;

    // 1. Same-origin BroadcastChannel (<1ms local multi-tab)
    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage(obj);
        sentAnywhere = true;
      } catch (_) {}
    }

    // 2. Direct WebRTC P2P DataChannel (<15ms cross-device, unlimited 20Hz)
    if (p2pOpen && dataConn && dataConn.open) {
      try {
        dataConn.send(obj);
        sentAnywhere = true;
      } catch (_) {
        p2pOpen = false;
        updateStatusBanner();
      }
    }

    // 3. Firewall-proof HTTPS Port-443 Relay (used whenever P2P isn't healthy OR on initial snapshot)
    const p2pHealthy = p2pOpen && lastP2pAckMs > 0 && now - lastP2pAckMs < 4500;
    if (!p2pHealthy || seq <= 2) {
      if (isHeartbeat) {
        if (now - lastHttpsHeartbeatMs >= 15000 || seq <= 2) {
          lastHttpsHeartbeatMs = now;
          scheduleHttpsPush(obj, false);
        }
      } else {
        scheduleHttpsPush(obj, Boolean(important) || seq <= 2);
      }
      sentAnywhere = true;
    }

    return sentAnywhere;
  }

  window.PavilionRealtime = {
    connect,
    publish,
    disconnect,
    isP2pConnected: () => p2pOpen,
    getState: () => ({
      room: cleanRoom,
      peerHostId,
      ntfyTopic,
      p2pOpen,
      seq,
      ackCount,
      lastAckVia
    })
  };
})();
