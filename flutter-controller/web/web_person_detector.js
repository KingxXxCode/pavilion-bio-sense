/**
 * Browser-native multi-person camera detector for Flutter Web Controller.
 * Uses getUserMedia + TensorFlow.js COCO-SSD (loaded lazily on first camera start)
 * to detect all "person" bounding boxes in real time on phone & laptop browsers,
 * tracks subjects across frames, synthesizes realistic HR/RR vitals, draws
 * futuristic HUD corner brackets, and pushes normalized telemetry into Flutter.
 */
(function () {
  let modelPromise = null;
  let activeStream = null;
  let rafId = null;
  let running = false;
  let detectBusy = false;
  let lastDetectMs = 0;

  let facingMode = 'environment';
  let mirrorX = false;
  let vitalProfile = 'mixed';
  let onDetectionsCb = null;
  let onStatusCb = null;

  let videoEl = null;
  let canvasEl = null;
  let ctx = null;

  let nextTrackIndex = 1;
  const tracks = new Map();

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        resolve();
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureModel() {
    if (modelPromise) return modelPromise;
    modelPromise = (async () => {
      onStatusCb?.('loading', 'Loading on-device person AI model...');
      await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
      await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
      if (window.tf && window.tf.ready) {
        await window.tf.ready();
      }
      const model = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
      onStatusCb?.('ready', 'COCO-SSD Person AI Live');
      return model;
    })().catch((err) => {
      modelPromise = null;
      throw err;
    });
    return modelPromise;
  }

  function sampleVitals(profile) {
    if (profile === 'calm') {
      return [58 + Math.random() * 11, 11 + Math.random() * 3.5];
    }
    if (profile === 'normal') {
      return [68 + Math.random() * 14, 13 + Math.random() * 4.5];
    }
    if (profile === 'elevated') {
      return [108 + Math.random() * 26, 22 + Math.random() * 7.5];
    }
    const r = Math.random();
    if (r < 0.28) return [60 + Math.random() * 9, 12 + Math.random() * 3];
    if (r < 0.78) return [70 + Math.random() * 16, 14 + Math.random() * 4.5];
    return [98 + Math.random() * 24, 20 + Math.random() * 6.5];
  }

  function colorForHr(hr) {
    if (hr >= 115) return '#ff3b6b';
    if (hr >= 95) return '#ff9b52';
    if (hr <= 62) return '#34f5c5';
    return '#3ce8ff';
  }

  function resetTracks() {
    tracks.clear();
    nextTrackIndex = 1;
  }

  function matchAndUpdateTracks(personBoxes, nowMs) {
    const usedTrackKeys = new Set();

    personBoxes.forEach((box) => {
      const cx = (box.left + box.right) * 0.5;
      const cy = (box.top + box.bottom) * 0.5;
      const boothX = Math.max(0.06, Math.min(0.94, mirrorX ? 1 - cx : cx));
      const boxH = Math.max(0.08, Math.min(0.98, box.bottom - box.top));
      const depthNorm = Math.max(0, Math.min(1, (boxH - 0.16) / 0.62));
      const boothY = Math.max(0.1, Math.min(0.92, 0.14 + depthNorm * 0.74));

      // Nearest-centroid association to keep stable IDs & vitals
      let bestKey = null;
      let bestDist = 0.28;
      for (const [key, tr] of tracks.entries()) {
        if (usedTrackKeys.has(key)) continue;
        const tcx = (tr.left + tr.right) * 0.5;
        const tcy = (tr.top + tr.bottom) * 0.5;
        const d = Math.hypot(cx - tcx, cy - tcy);
        if (d < bestDist) {
          bestDist = d;
          bestKey = key;
        }
      }

      if (bestKey) {
        usedTrackKeys.add(bestKey);
        const tr = tracks.get(bestKey);
        tr.x = tr.x * 0.65 + boothX * 0.35;
        tr.y = tr.y * 0.65 + boothY * 0.35;
        tr.left = tr.left * 0.55 + box.left * 0.45;
        tr.top = tr.top * 0.55 + box.top * 0.45;
        tr.right = tr.right * 0.55 + box.right * 0.45;
        tr.bottom = tr.bottom * 0.55 + box.bottom * 0.45;
        tr.score = box.score;
        tr.lastSeenMs = nowMs;
      } else {
        const idx = nextTrackIndex++;
        const key = `w_${idx}`;
        const [baseHr, baseRr] = sampleVitals(vitalProfile);
        tracks.set(key, {
          key,
          displayIndex: idx,
          x: boothX,
          y: boothY,
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
          baseHr,
          baseRr,
          score: box.score,
          lastSeenMs: nowMs
        });
        usedTrackKeys.add(key);
      }
    });

    // Grace period of 1.3s to prevent single-frame flicker
    for (const [key, tr] of tracks.entries()) {
      if (nowMs - tr.lastSeenMs > 1300) {
        tracks.delete(key);
      }
    }

    const tSec = nowMs / 1000;
    const sorted = Array.from(tracks.values()).sort((a, b) => a.displayIndex - b.displayIndex);

    return sorted.map((tr, i) => {
      const hr = Math.max(48, Math.min(165, tr.baseHr + Math.sin(tSec * 0.45 + tr.displayIndex * 1.7) * 2.2));
      const rr = Math.max(8, Math.min(36, tr.baseRr + Math.cos(tSec * 0.28 + tr.displayIndex * 1.1) * 1.1));
      return {
        id: `web_${tr.key}`,
        label: `Patient ${i + 1}`,
        x: tr.x,
        y: tr.y,
        heartRate: hr,
        respirationRate: rr,
        confidence: tr.score || 0.9,
        left: tr.left,
        top: tr.top,
        right: tr.right,
        bottom: tr.bottom
      };
    });
  }

  function drawOverlay(items) {
    if (!canvasEl || !ctx || !videoEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvasEl.width !== w || canvasEl.height !== h) {
      canvasEl.width = w;
      canvasEl.height = h;
    }

    ctx.clearRect(0, 0, w, h);

    const vw = videoEl.videoWidth || 640;
    const vh = videoEl.videoHeight || 480;
    const scale = Math.max(w / vw, h / vh);
    const drawnW = vw * scale;
    const drawnH = vh * scale;
    const offsetX = (w - drawnW) * 0.5;
    const offsetY = (h - drawnH) * 0.5;

    const isFront = facingMode === 'user';

    items.forEach((item) => {
      let l = item.left;
      let r = item.right;
      if (isFront) {
        l = 1 - item.right;
        r = 1 - item.left;
      }
      const x1 = offsetX + l * drawnW;
      const y1 = offsetY + item.top * drawnH;
      const x2 = offsetX + r * drawnW;
      const y2 = offsetY + item.bottom * drawnH;
      const bw = Math.max(20, x2 - x1);
      const bh = Math.max(20, y2 - y1);

      const accent = colorForHr(item.heartRate);
      ctx.fillStyle = `${accent}18`;
      ctx.fillRect(x1, y1, bw, bh);

      const cLen = Math.max(12, Math.min(28, Math.min(bw, bh) * 0.22));
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x1, y1 + cLen); ctx.lineTo(x1, y1); ctx.lineTo(x1 + cLen, y1);
      // Top-right
      ctx.moveTo(x2 - cLen, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + cLen);
      // Bottom-left
      ctx.moveTo(x1, y2 - cLen); ctx.lineTo(x1, y2); ctx.lineTo(x1 + cLen, y2);
      // Bottom-right
      ctx.moveTo(x2 - cLen, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - cLen);
      ctx.stroke();

      const tag = `${item.label}  ${Math.round(item.heartRate)} bpm  ${Math.round(item.respirationRate)} rpm`;
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(tag).width;
      const px = Math.max(8, Math.min(w - tw - 22, x1));
      const py = Math.max(8, Math.min(h - 30, y1 - 28));

      ctx.fillStyle = 'rgba(9, 13, 20, 0.82)';
      ctx.fillRect(px, py, tw + 14, 22);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px, py, tw + 14, 22);

      ctx.fillStyle = '#eef4fa';
      ctx.fillText(tag, px + 7, py + 15);
    });
  }

  function loop() {
    if (!running) return;
    rafId = requestAnimationFrame(loop);

    const nowMs = performance.now();
    if (detectBusy || !videoEl || videoEl.readyState < 2 || nowMs - lastDetectMs < 115) {
      return;
    }

    if (!modelPromise) return;
    detectBusy = true;
    lastDetectMs = nowMs;

    modelPromise
      .then((model) => model.detect(videoEl, 8, 0.32))
      .then((predictions) => {
        if (!running) return;
        const vw = videoEl.videoWidth || 640;
        const vh = videoEl.videoHeight || 480;
        const persons = predictions
          .filter((p) => p.class === 'person')
          .map((p) => {
            const [bx, by, bw, bh] = p.bbox;
            return {
              left: Math.max(0, bx / vw),
              top: Math.max(0, by / vh),
              right: Math.min(1, (bx + bw) / vw),
              bottom: Math.min(1, (by + bh) / vh),
              score: p.score
            };
          });

        const tracked = matchAndUpdateTracks(persons, Date.now());
        drawOverlay(tracked);
        if (onDetectionsCb) {
          onDetectionsCb(JSON.stringify(tracked));
        }
      })
      .catch(() => {})
      .finally(() => {
        detectBusy = false;
      });
  }

  async function start(containerEl, opts) {
    stop();
    facingMode = opts?.facingMode || facingMode || 'environment';
    mirrorX = Boolean(opts?.mirrorX);
    vitalProfile = opts?.vitalProfile || 'mixed';
    onDetectionsCb = opts?.onDetections || null;
    onStatusCb = opts?.onStatus || null;
    resetTracks();

    containerEl.innerHTML = '';
    containerEl.style.position = 'relative';
    containerEl.style.width = '100%';
    containerEl.style.height = '100%';
    containerEl.style.overflow = 'hidden';
    containerEl.style.background = '#090d14';

    videoEl = document.createElement('video');
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.autoplay = true;
    videoEl.style.position = 'absolute';
    videoEl.style.inset = '0';
    videoEl.style.width = '100%';
    videoEl.style.height = '100%';
    videoEl.style.objectFit = 'cover';
    videoEl.style.transform = facingMode === 'user' ? 'scaleX(-1)' : 'none';

    canvasEl = document.createElement('canvas');
    canvasEl.style.position = 'absolute';
    canvasEl.style.inset = '0';
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    canvasEl.style.pointerEvents = 'none';
    ctx = canvasEl.getContext('2d');

    containerEl.appendChild(videoEl);
    containerEl.appendChild(canvasEl);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onStatusCb?.('error', 'Camera API requires HTTPS or localhost.');
      return;
    }

    onStatusCb?.('loading', 'Requesting camera permission...');
    try {
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 640 },
          height: { ideal: 480 }
        },
        audio: false
      });
    } catch (_) {
      // Fallback to any available webcam if rear facingMode unavailable on laptop
      try {
        activeStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err) {
        onStatusCb?.('error', `Camera permission denied: ${err.message || err}`);
        return;
      }
    }

    videoEl.srcObject = activeStream;
    await videoEl.play();
    running = true;

    try {
      await ensureModel();
      loop();
    } catch (err) {
      onStatusCb?.('error', `AI model failed to load: ${err.message || err}`);
    }
  }

  function updateOptions(opts) {
    if (typeof opts?.mirrorX === 'boolean') mirrorX = opts.mirrorX;
    if (opts?.vitalProfile && opts.vitalProfile !== vitalProfile) {
      vitalProfile = opts.vitalProfile;
      resetTracks();
    }
  }

  function stop() {
    running = false;
    detectBusy = false;
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
    resetTracks();
  }

  window.PavilionWebCamera = {
    start,
    stop,
    updateOptions,
    resetTracks
  };
})();
