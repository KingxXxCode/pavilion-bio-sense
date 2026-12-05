/**
 * Medical-Grade Dual-Channel Sweep Oscilloscope (Lead II ECG + Impedance Resp).
 * Renders true synthesized P-QRS-T cardiac waveforms and asymmetric respiratory
 * waves at 60 FPS using an ICU-style sweeping erase bar and bright phosphor cursor.
 */

function gaussian(x, mu, sigma) {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

/**
 * Synthesizes one normalized Lead II ECG cardiac cycle (phase in [0, 1)).
 * Output roughly in [-0.28, +1.05] relative to isoelectric baseline 0.
 */
export function sampleEcgCycle(phase) {
  const p = 0.14 * gaussian(phase, 0.13, 0.028);
  const q = -0.18 * gaussian(phase, 0.215, 0.0085);
  const r = 1.02 * gaussian(phase, 0.242, 0.0105);
  const s = -0.26 * gaussian(phase, 0.268, 0.0095);
  const t = 0.28 * gaussian(phase, 0.43, 0.048);
  return p + q + r + s + t;
}

/**
 * Synthesizes one realistic respiratory impedance cycle (phase in [0, 1)).
 * Shorter inspiratory upslope (~38%) followed by smooth passive expiration (~62%).
 */
export function sampleRespCycle(phase) {
  if (phase < 0.38) {
    const u = phase / 0.38;
    return -Math.cos(u * Math.PI) * 0.5 + 0.5;
  }
  const u = (phase - 0.38) / 0.62;
  return Math.cos(u * Math.PI) * 0.5 + 0.5;
}

const SWEEP_SECONDS = 5.5; // Horizontal sweep window matching ~25 mm/s central station strip

export class PatientOscilloscope {
  constructor(canvas, initialHr = 74, initialRr = 15) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.targetHr = initialHr;
    this.targetRr = initialRr;
    this.smoothHr = initialHr;
    this.smoothRr = initialRr;
    this.severity = 'stable';

    this.ecgPhase = Math.random();
    this.respPhase = Math.random();
    this.beatPulse = 0; // 1.0 right on R-peak, decays cleanly for visual HR beat LED

    this.bufferLen = 420;
    this.ecgBuf = new Float32Array(this.bufferLen);
    this.respBuf = new Float32Array(this.bufferLen);
    this.cursor = 0;
    this.cursorFrac = 0;

    // Pre-fill buffer with clean baseline wave so screens look alive immediately on frame 1
    this._prefill();
  }

  _prefill() {
    const dtPerSample = SWEEP_SECONDS / this.bufferLen;
    let ecgP = this.ecgPhase;
    let respP = this.respPhase;
    // Start sweeping cleanly from the erase-bar edge around the ring so there is ZERO discontinuity!
    const startCursor = Math.floor(this.bufferLen * 0.72);
    for (let k = 1; k <= this.bufferLen; k++) {
      const idx = (startCursor + k) % this.bufferLen;
      ecgP = (ecgP + (this.smoothHr / 60) * dtPerSample) % 1;
      respP = (respP + (this.smoothRr / 60) * dtPerSample) % 1;
      this.ecgBuf[idx] = sampleEcgCycle(ecgP);
      this.respBuf[idx] = sampleRespCycle(respP);
    }
    this.ecgPhase = ecgP;
    this.respPhase = respP;
    this.cursor = startCursor;
  }

  updateTargets(hr, rr, severity) {
    this.targetHr = Math.max(35, Math.min(190, hr));
    this.targetRr = Math.max(5, Math.min(45, rr));
    this.severity = severity || 'stable';
  }

  step(dtSec) {
    const dt = Math.min(0.08, Math.max(0.001, dtSec));
    // Smooth rate transitions so sweeps never jump or glitch
    this.smoothHr += (this.targetHr - this.smoothHr) * Math.min(1, dt * 6);
    this.smoothRr += (this.targetRr - this.smoothRr) * Math.min(1, dt * 5);

    const samplesPerSec = this.bufferLen / SWEEP_SECONDS;
    this.cursorFrac += dt * samplesPerSec;
    const steps = Math.floor(this.cursorFrac);
    this.cursorFrac -= steps;

    const dtPerSample = 1 / samplesPerSec;
    let peaked = false;

    for (let s = 0; s < steps; s++) {
      const prevPhase = this.ecgPhase;
      this.ecgPhase = (this.ecgPhase + (this.smoothHr / 60) * dtPerSample) % 1;
      this.respPhase = (this.respPhase + (this.smoothRr / 60) * dtPerSample) % 1;

      if (prevPhase < 0.24 && this.ecgPhase >= 0.24) {
        peaked = true;
      }

      this.cursor = (this.cursor + 1) % this.bufferLen;
      // Tiny realistic micro-baseline ripple
      const microNoise = Math.sin(this.cursor * 0.43 + this.respPhase * 6.28) * 0.01;
      this.ecgBuf[this.cursor] = sampleEcgCycle(this.ecgPhase) + microNoise;
      this.respBuf[this.cursor] = sampleRespCycle(this.respPhase);
    }

    if (peaked) {
      this.beatPulse = 1.0;
    } else {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.5);
    }
  }

  draw() {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx) return;

    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width));
    const cssH = Math.max(84, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Recessed oscilloscope well background
    ctx.fillStyle = '#0B1219';
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle clinical millimeter gridlines
    ctx.strokeStyle = 'rgba(143, 163, 184, 0.065)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gridStep = 22;
    for (let x = gridStep; x < cssW; x += gridStep) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, cssH);
    }
    const splitY = Math.round(cssH * 0.62);
    ctx.moveTo(0, splitY + 0.5);
    ctx.lineTo(cssW, splitY + 0.5);
    ctx.stroke();

    // Channel micro-labels inside the well
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(143, 163, 184, 0.55)';
    ctx.fillText('II', 7, 13);
    ctx.fillText('RESP', 7, splitY + 13);

    const ecgColor =
      this.severity === 'critical'
        ? '#FF5266'
        : this.severity === 'advisory'
          ? '#F5B749'
          : '#2EE59D';
    const respColor = '#58C4FF';

    const gapSamples = 14;
    const ecgBaseY = splitY * 0.73;
    const ecgAmp = splitY * 0.50;
    const respTop = splitY + 14;
    const respHeight = cssH - splitY - 21;

    // Helper to draw a sweep trace skipping the dark erase gap ahead of cursor
    const drawSweep = (buf, color, mapY, lineWidth) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      let drawing = false;
      ctx.beginPath();
      for (let i = 0; i < this.bufferLen; i++) {
        const ahead = (i - this.cursor + this.bufferLen) % this.bufferLen;
        if (ahead > 0 && ahead <= gapSamples) {
          drawing = false;
          continue;
        }
        const x = (i / (this.bufferLen - 1)) * cssW;
        const y = mapY(buf[i]);
        if (!drawing) {
          ctx.moveTo(x, y);
          drawing = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // Bright phosphor sweep tip at exact cursor
      const tipX = (this.cursor / (this.bufferLen - 1)) * cssW;
      const tipY = mapY(buf[this.cursor]);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    };

    drawSweep(this.ecgBuf, ecgColor, (v) => ecgBaseY - v * ecgAmp, 1.75);
    drawSweep(this.respBuf, respColor, (v) => respTop + (1 - v) * respHeight, 1.5);

    ctx.restore();
  }
}
