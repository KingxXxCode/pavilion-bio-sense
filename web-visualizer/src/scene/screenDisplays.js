import * as THREE from 'three';
import { ecgWaveformSample, respirationEnvelope, vitalStateColorHex } from './boothConstants.js';

/**
 * Manages both:
 *  1. The looping HAYAT showcase VideoTexture (`./hayat-screen.mp4`) playing across
 *     the booth's recessed wall displays.
 *  2. Live animated CanvasTextures (ECG waveforms, spatial radar, harmonic spectrum,
 *     and side-wall occupancy overview) so users can run Video on all 3 main screens
 *     (default), Hybrid (Video Center + Live Telemetry Sides), or Telemetry Only.
 */
export class BoothScreenDisplays {
  constructor({ onMuteChange } = {}) {
    this.onMuteChange = onMuteChange;
    this.screens = {
      bay1: this._createScreenCanvas(1024, 576),
      bay2: this._createScreenCanvas(1024, 576),
      bay3: this._createScreenCanvas(1024, 576),
      side: this._createScreenCanvas(768, 432)
    };
    this._lastUpdate = 0;
    this.mode = 'video'; // 'video' | 'hybrid' | 'telemetry'

    // Create looping HTMLVideoElement for the booth screens (mounted invisibly so Safari/Chrome always decode frames)
    this.videoEl = document.createElement('video');
    this.videoEl.id = 'booth-screen-video';
    this.videoEl.src = './hayat-screen.mp4';
    this.videoEl.crossOrigin = 'anonymous';
    this.videoEl.loop = true;
    this.videoEl.muted = false;
    this.videoEl.volume = 0.85;
    this.videoEl.playsInline = true;
    this.videoEl.setAttribute('playsinline', '');
    this.videoEl.setAttribute('webkit-playsinline', '');
    this.videoEl.autoplay = true;
    this.videoEl.preload = 'auto';
    this.videoEl.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;';
    document.body.appendChild(this.videoEl);

    this.videoReady = false;
    this._userExplicitlyMuted = false;

    this.videoEl.addEventListener('canplay', () => {
      this.videoReady = true;
      this.tryPlayVideo();
    });
    this.videoEl.addEventListener('volumechange', () => {
      this.onMuteChange?.(this.muted);
    });

    this.videoTexture = new THREE.VideoTexture(this.videoEl);
    this.videoTexture.colorSpace = THREE.SRGBColorSpace;
    this.videoTexture.minFilter = THREE.LinearFilter;
    this.videoTexture.magFilter = THREE.LinearFilter;
    this.videoTexture.generateMipmaps = false;

    this.tryPlayVideo();
    // Ensure playback starts on first pointer/key gesture if browser throttled autoplay
    const unlock = () => {
      if (this.videoEl.paused) {
        this.tryPlayVideo();
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    this._screenMaterials = [];
  }

  get muted() {
    return Boolean(this.videoEl?.muted);
  }

  setMuted(muted, { fromUser = true } = {}) {
    if (!this.videoEl) return;
    const nextMuted = Boolean(muted);
    if (fromUser) {
      this._userExplicitlyMuted = nextMuted;
    }
    this.videoEl.muted = nextMuted;
    if (!nextMuted) {
      this.videoEl.volume = 0.85;
      const p = this.videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Browser blocked unmuted playback before user gesture; keep video running muted
          this.videoEl.muted = true;
          this.videoEl.play().catch(() => {});
          this.onMuteChange?.(true);
        });
      }
    } else if (this.videoEl.paused) {
      this.videoEl.play().catch(() => {});
    }
    this.onMuteChange?.(this.muted);
  }

  toggleMute() {
    this.setMuted(!this.muted, { fromUser: true });
    return this.muted;
  }

  tryPlayVideo() {
    if (!this.videoEl) return;
    const p = this.videoEl.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Fallback to muted autoplay so the 3D booth screens animate immediately
        if (!this.videoEl.muted) {
          this.videoEl.muted = true;
          this.onMuteChange?.(true);
          const retry = this.videoEl.play();
          if (retry && typeof retry.catch === 'function') {
            retry.catch(() => {});
          }
        }
      });
    }
  }

  registerBayMaterials(bayMaterials, sideMaterial) {
    this._screenMaterials = bayMaterials;
    this._sideMaterial = sideMaterial;
    this._applyModeToMaterials();
  }

  setMode(mode) {
    this.mode = mode || 'video';
    this._applyModeToMaterials();
  }

  _applyModeToMaterials() {
    if (!this._screenMaterials || this._screenMaterials.length < 3) return;
    const [m1, m2, m3] = this._screenMaterials;
    const useVideo = this.videoReady || this.videoEl.readyState >= 2;

    if (this.mode === 'video' && useVideo) {
      m1.map = this.videoTexture;
      m2.map = this.videoTexture;
      m3.map = this.videoTexture;
      if (this._sideMaterial) this._sideMaterial.map = this.videoTexture;
    } else if (this.mode === 'hybrid' && useVideo) {
      m1.map = this.screens.bay1.texture;
      m2.map = this.videoTexture;
      m3.map = this.screens.bay3.texture;
      if (this._sideMaterial) this._sideMaterial.map = this.screens.side.texture;
    } else {
      m1.map = this.screens.bay1.texture;
      m2.map = this.screens.bay2.texture;
      m3.map = this.screens.bay3.texture;
      if (this._sideMaterial) this._sideMaterial.map = this.screens.side.texture;
    }
    [m1, m2, m3, this._sideMaterial].forEach((m) => {
      if (m) m.needsUpdate = true;
    });
  }

  _createScreenCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, ctx, texture, width, height };
  }

  update(elapsed, people, meta) {
    // Switch seamlessly onto video texture as soon as first video frame decodes
    if ((this.mode === 'video' || this.mode === 'hybrid') && this.videoEl.readyState >= 2) {
      if (!this.videoReady) {
        this.videoReady = true;
        this._applyModeToMaterials();
      } else if (this.mode === 'video' && this._screenMaterials[0]?.map !== this.videoTexture) {
        this._applyModeToMaterials();
      }
      if (this.videoEl.paused) {
        this.tryPlayVideo();
      }
    }

    // Only redraw canvas telemetry textures when visible (saves GPU/CPU when pure video mode is active!)
    if (this.mode === 'video' && this.videoReady) return;
    if (elapsed - this._lastUpdate < 0.045) return;
    this._lastUpdate = elapsed;

    this._drawBay1Waveforms(this.screens.bay1, elapsed, people);
    if (this.mode === 'telemetry' || !this.videoReady) {
      this._drawBay2Radar(this.screens.bay2, elapsed, people, meta);
    }
    this._drawBay3Spectrum(this.screens.bay3, elapsed, people);
    this._drawSideOverview(this.screens.side, elapsed, people, meta);

    Object.values(this.screens).forEach((s) => {
      s.texture.needsUpdate = true;
    });
  }

  _drawBackdrop(ctx, w, h) {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#050912');
    bg.addColorStop(0.5, '#071122');
    bg.addColorStop(1, '#040811');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(60, 232, 255, 0.065)';
    ctx.lineWidth = 1;
    const step = 48;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(60, 232, 255, 0.45)';
    ctx.lineWidth = 2;
    const m = 18;
    const l = 20;
    ctx.beginPath();
    ctx.moveTo(m, m + l); ctx.lineTo(m, m); ctx.lineTo(m + l, m);
    ctx.moveTo(w - m - l, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + l);
    ctx.moveTo(m, h - m - l); ctx.lineTo(m, h - m); ctx.lineTo(m + l, h - m);
    ctx.moveTo(w - m - l, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - l);
    ctx.stroke();
  }

  _drawBay1Waveforms(screen, t, people) {
    const { ctx, width: w, height: h } = screen;
    this._drawBackdrop(ctx, w, h);

    for (let r = 0; r < 6; r++) {
      ctx.beginPath();
      const baseY = h * 0.62 + r * 26;
      for (let x = 0; x <= w; x += 24) {
        const y =
          baseY +
          Math.sin(x * 0.006 + t * 1.15 + r * 0.55) * 42 +
          Math.cos(x * 0.011 - t * 0.7 + r) * 18;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(38, 156, 255, ${0.14 - r * 0.016})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.fillStyle = '#eef4fa';
    ctx.font = '600 26px "Space Grotesk", sans-serif';
    ctx.fillText('Cardiorespiratory Telemetry', 42, 62);
    ctx.fillStyle = 'rgba(60, 232, 255, 0.85)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(`CHANNELS ${people.length}`, w - 185, 60);

    const active = people.slice(0, 4);
    if (active.length === 0) {
      ctx.fillStyle = 'rgba(140, 156, 176, 0.75)';
      ctx.font = '500 24px "Space Grotesk", sans-serif';
      ctx.fillText('Awaiting subjects inside sensing zone...', 42, h * 0.52);
      return;
    }

    const rowHeight = (h - 130) / Math.max(active.length, 2);
    active.forEach((p, idx) => {
      const top = 96 + idx * rowHeight;
      const midY = top + rowHeight * 0.56;
      const traceLeft = 225;
      const traceW = w - traceLeft - 44;

      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(40, top + 4, w - 80, rowHeight - 12);

      ctx.fillStyle = '#eef4fa';
      ctx.font = '600 20px "Space Grotesk", sans-serif';
      ctx.fillText(p.label || `Subject 0${idx + 1}`, 56, top + 34);

      ctx.fillStyle = '#ff6085';
      ctx.font = '700 26px "Space Grotesk", sans-serif';
      ctx.fillText(`${Math.round(p.heartRate)}`, 56, top + 70);
      ctx.fillStyle = 'rgba(238, 244, 250, 0.55)';
      ctx.font = '500 14px "JetBrains Mono", monospace';
      ctx.fillText('BPM', 108, top + 70);

      ctx.fillStyle = '#34f5c5';
      ctx.font = '700 24px "Space Grotesk", sans-serif';
      ctx.fillText(`${Math.round(p.respirationRate)}`, 148, top + 70);
      ctx.fillStyle = 'rgba(238, 244, 250, 0.55)';
      ctx.font = '500 13px "JetBrains Mono", monospace';
      ctx.fillText('RPM', 186, top + 70);

      const rrFreq = Math.max(0.08, p.respirationRate / 60);
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const u = i / 140;
        const x = traceLeft + u * traceW;
        const phase = t * rrFreq - (1 - u) * 1.4 + idx * 0.31;
        const val = respirationEnvelope(phase) * 2 - 1;
        const y = midY + 10 - val * (rowHeight * 0.22);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(52, 245, 197, 0.58)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const hrFreq = Math.max(0.4, p.heartRate / 60);
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const u = i / 200;
        const x = traceLeft + u * traceW;
        const phase = t * hrFreq - (1 - u) * 3.1 + idx * 0.17;
        const val = ecgWaveformSample(phase);
        const y = midY + 4 - val * (rowHeight * 0.34);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#ff4f7b';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      const tipVal = ecgWaveformSample(t * hrFreq + idx * 0.17);
      const tipY = midY + 4 - tipVal * (rowHeight * 0.34);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(traceLeft + traceW, tipY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  _drawBay2Radar(screen, t, people, meta) {
    const { ctx, width: w, height: h } = screen;
    this._drawBackdrop(ctx, w, h);

    const cx = w * 0.37;
    const cy = h * 0.53;
    const maxR = h * 0.39;

    const sweepAngle = (t * 0.9) % (Math.PI * 2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sweepAngle);
    const sweepGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, maxR);
    sweepGrad.addColorStop(0, 'rgba(60, 232, 255, 0.25)');
    sweepGrad.addColorStop(1, 'rgba(60, 232, 255, 0.0)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, -0.55, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(60, 232, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(maxR, 0);
    ctx.stroke();
    ctx.restore();

    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (maxR / 4) * i, 0, Math.PI * 2);
      ctx.strokeStyle = i === 4 ? 'rgba(60, 232, 255, 0.36)' : 'rgba(60, 232, 255, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const mapW = maxR * 1.65;
    const mapH = maxR * 1.45;
    people.forEach((p, idx) => {
      const px = cx - mapW / 2 + p.x * mapW;
      const py = cy - mapH / 2 + p.y * mapH;
      const color = vitalStateColorHex(p.heartRate);
      const pulse = 1 + 0.55 * Math.sin(t * (p.heartRate / 60) * Math.PI * 2);

      ctx.beginPath();
      ctx.arc(px, py, 12 + pulse * 8, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(px, py, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.fillStyle = '#eef4fa';
      ctx.font = '600 15px "JetBrains Mono", monospace';
      ctx.fillText(`S${idx + 1} ${Math.round(p.heartRate)}/${Math.round(p.respirationRate)}`, px + 14, py + 5);
    });

    const rx = w * 0.67;
    ctx.fillStyle = 'rgba(60, 232, 255, 0.85)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(meta.live ? 'LIVE TELEMETRY STREAM' : 'STANDBY SIMULATION', rx, 95);

    ctx.fillStyle = '#eef4fa';
    ctx.font = '700 116px "Space Grotesk", sans-serif';
    ctx.fillText(`${people.length}`, rx, 224);

    ctx.fillStyle = 'rgba(238, 244, 250, 0.68)';
    ctx.font = '500 22px "Space Grotesk", sans-serif';
    ctx.fillText(people.length === 1 ? 'Active patient' : 'Active patients', rx, 260);
  }

  _drawBay3Spectrum(screen, t, people) {
    const { ctx, width: w, height: h } = screen;
    this._drawBackdrop(ctx, w, h);

    ctx.fillStyle = '#eef4fa';
    ctx.font = '600 26px "Space Grotesk", sans-serif';
    ctx.fillText('Harmonic Biometric Spectrum', 42, 62);
    ctx.fillStyle = 'rgba(52, 245, 197, 0.85)';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillText('60 GHz PHASE ARRAY', w - 245, 60);

    const barCount = 44;
    const startX = 46;
    const areaW = w - 92;
    const baseY = h * 0.64;
    const maxBarH = h * 0.44;
    const gap = 5;
    const barW = (areaW - gap * (barCount - 1)) / barCount;

    for (let i = 0; i < barCount; i++) {
      const freqNorm = i / (barCount - 1);
      let energy = 0.08 + 0.05 * Math.sin(t * 2.4 + i * 0.45);
      people.forEach((p, idx) => {
        const rrPeak = THREE.MathUtils.clamp((p.respirationRate / 60) / 2.6, 0.04, 0.35);
        const hrPeak = THREE.MathUtils.clamp((p.heartRate / 60) / 2.6, 0.28, 0.92);
        const rrBell = Math.exp(-Math.pow((freqNorm - rrPeak) / 0.045, 2));
        const hrBell = Math.exp(-Math.pow((freqNorm - hrPeak) / 0.048, 2));
        energy += rrBell * 0.65 + hrBell * 0.78 * (0.7 + 0.3 * Math.sin(t * (p.heartRate / 60) * 6.28 + idx));
      });
      energy = Math.min(1.0, energy);
      const bh = energy * maxBarH;
      const x = startX + i * (barW + gap);
      const grad = ctx.createLinearGradient(0, baseY - bh, 0, baseY);
      if (freqNorm < 0.33) {
        grad.addColorStop(0, '#34f5c5');
        grad.addColorStop(1, 'rgba(52, 245, 197, 0.14)');
      } else {
        grad.addColorStop(0, '#ff537d');
        grad.addColorStop(0.55, '#3ce8ff');
        grad.addColorStop(1, 'rgba(60, 232, 255, 0.12)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, baseY - bh, barW, bh);
    }
  }

  _drawSideOverview(screen, t, people, meta) {
    const { ctx, width: w, height: h } = screen;
    this._drawBackdrop(ctx, w, h);

    ctx.fillStyle = 'rgba(60, 232, 255, 0.82)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText('HAYAT PAVILION NODE', 36, 56);

    ctx.fillStyle = '#eef4fa';
    ctx.font = '700 44px "Space Grotesk", sans-serif';
    ctx.fillText('Contactless Vitals', 36, 118);

    ctx.fillStyle = 'rgba(140, 156, 176, 0.9)';
    ctx.font = '500 19px "Space Grotesk", sans-serif';
    ctx.fillText(`Topic: ${meta.topic}`, 36, 156);

    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      for (let x = 36; x <= w - 36; x += 12) {
        const y = h * 0.68 + Math.sin(x * 0.014 + t * (1.8 + k * 0.6) + k) * (24 + k * 12);
        if (x === 36) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = k === 0 ? '#3ce8ff' : k === 1 ? '#34f5c5' : '#ff4f7b';
      ctx.globalAlpha = 0.75 - k * 0.18;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = '#eef4fa';
    ctx.font = '600 24px "Space Grotesk", sans-serif';
    ctx.fillText(`Patients: ${people.length}   Presenters: ${meta.presenterCount ?? 0}`, 36, h - 38);
  }
}
