/**
 * Subtle Clinical Telemetry Chime (Web Audio API).
 * Starts muted by default; when enabled by the attending physician, sounds a
 * clean two-pulse ICU chime every 6 seconds while an unacknowledged critical
 * alert is active.
 */
export class ClinicalAlarmAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.lastChimeMs = 0;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this._ensureContext();
      this._playTone(660, 0.09, 0.08);
    }
    return this.enabled;
  }

  _ensureContext() {
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _playTone(freq, durationSec, gainLevel, delaySec = 0) {
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime + delaySec;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch (_) {}
  }

  tick(hasUnackedCritical) {
    if (!this.enabled || !hasUnackedCritical) return;
    const now = Date.now();
    if (now - this.lastChimeMs < 6000) return;
    this.lastChimeMs = now;
    this._ensureContext();
    this._playTone(880, 0.14, 0.09, 0);
    this._playTone(880, 0.14, 0.09, 0.2);
  }
}
