/**
 * Native browser MQTT.js bridge for Flutter Web Controller.
 * Uses the exact same MQTT.js WebSocket client engine as the Three.js Visualizer
 * (MQTT 3.1.1 over WSS) with automatic reconnect and instant pending-message flush,
 * eliminating mobile Safari/Chrome MqttBrowserClient quirks.
 */
(function () {
  let mqttLibPromise = null;
  let client = null;
  let activeTopic = 'booth/vitals/live/qu-pavilion-2026';
  let activeBrokerUrl = 'wss://broker.emqx.io:8084/mqtt';
  let pendingPayload = null;
  let connected = false;
  let onStatusCb = null;

  function loadMqttLib() {
    if (window.mqtt) return Promise.resolve(window.mqtt);
    if (mqttLibPromise) return mqttLibPromise;
    const sources = [
      './mqtt.min.js',
      'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/dist/mqtt.min.js',
      'https://unpkg.com/mqtt@5.10.4/dist/mqtt.min.js'
    ];
    mqttLibPromise = new Promise((resolve, reject) => {
      const tryIndex = (idx) => {
        if (idx >= sources.length) {
          reject(new Error('Failed to load mqtt.min.js'));
          return;
        }
        const s = document.createElement('script');
        s.src = sources[idx];
        s.async = true;
        s.onload = () => {
          if (window.mqtt) resolve(window.mqtt);
          else tryIndex(idx + 1);
        };
        s.onerror = () => tryIndex(idx + 1);
        document.head.appendChild(s);
      };
      tryIndex(0);
    });
    return mqttLibPromise;
  }

  function disconnect() {
    connected = false;
    if (client) {
      try {
        client.end(true);
      } catch (_) {}
      client = null;
    }
  }

  async function connect(brokerUrl, topic, roomLabel, statusCb) {
    disconnect();
    activeBrokerUrl = brokerUrl;
    activeTopic = topic;
    onStatusCb = statusCb || onStatusCb;
    onStatusCb?.('connecting', `Connecting to ${brokerUrl.replace(/^wss?:\/\//, '').split('/')[0]}...`);

    let mqtt;
    try {
      mqtt = await loadMqttLib();
    } catch (err) {
      onStatusCb?.('error', `MQTT library load failed: ${err.message}`);
      return;
    }

    const clientId = 'booth_ctrl_web_' + Math.random().toString(16).slice(2, 10);
    try {
      client = mqtt.connect(brokerUrl, {
        clientId,
        clean: true,
        protocolVersion: 4, // MQTT 3.1.1
        connectTimeout: 8000,
        reconnectPeriod: 2500,
        keepalive: 25
      });
    } catch (err) {
      onStatusCb?.('error', `Connect error: ${err.message}`);
      return;
    }

    client.on('connect', () => {
      connected = true;
      onStatusCb?.('connected', `Connected · ${roomLabel}`);
      if (pendingPayload) {
        const toSend = pendingPayload;
        pendingPayload = null;
        try {
          client.publish(activeTopic, toSend, { qos: 0, retain: false });
        } catch (_) {}
      }
    });

    client.on('reconnect', () => {
      connected = false;
      onStatusCb?.('connecting', 'Reconnecting...');
    });

    client.on('offline', () => {
      connected = false;
      onStatusCb?.('disconnected', 'Offline — retrying...');
    });

    client.on('error', (err) => {
      connected = false;
      onStatusCb?.('error', `MQTT error: ${err?.message || 'connection failed'}`);
    });
  }

  function publish(topic, payloadText, qos) {
    activeTopic = topic;
    if (!client || !connected) {
      pendingPayload = payloadText;
      if (!client && activeBrokerUrl) {
        connect(activeBrokerUrl, topic, topic.split('/').pop() || 'room', onStatusCb);
      }
      return false;
    }
    try {
      client.publish(topic, payloadText, { qos: qos ? 1 : 0, retain: false });
      return true;
    } catch (_) {
      pendingPayload = payloadText;
      return false;
    }
  }

  window.PavilionWebMqtt = {
    connect,
    publish,
    disconnect,
    isConnected: () => connected
  };
})();
