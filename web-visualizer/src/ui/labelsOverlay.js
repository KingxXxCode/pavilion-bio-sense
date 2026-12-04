import * as THREE from 'three';
import {
  ecgWaveformSample,
  respirationEnvelope,
  vitalStateColorHex,
  vitalStateLabel
} from '../scene/boothConstants.js';

export class LabelsOverlay {
  constructor(labelsRoot, railRoot, { onSelectPerson }) {
    this.labelsRoot = labelsRoot;
    this.railRoot = railRoot;
    this.onSelectPerson = onSelectPerson;

    this.tagNodes = new Map();
    this.focusedId = null;
    this.visible = true;

    this._projVec = new THREE.Vector3();
    this._lastRailKey = '';
  }

  setVisible(flag) {
    this.visible = flag;
    this.labelsRoot.style.display = flag ? 'block' : 'none';
  }

  setFocusedId(id) {
    this.focusedId = id;
    this._lastRailKey = '';
  }

  _createVisitorTagDom() {
    const el = document.createElement('div');
    el.className = 'person-tag';
    el.innerHTML = `
      <div class="person-tag-card">
        <div class="person-tag-header">
          <span class="person-tag-name"></span>
          <span class="person-tag-state"></span>
        </div>
        <div class="person-tag-metrics">
          <div class="metric-block">
            <div class="metric-value hr"><span class="val-hr">74</span><span class="metric-unit">bpm</span></div>
            <div class="metric-caption"><span class="pulse-pip"></span>Heart</div>
          </div>
          <div class="metric-block">
            <div class="metric-value rr"><span class="val-rr">15</span><span class="metric-unit">rpm</span></div>
            <div class="metric-caption"><span class="breath-pip"></span>Breath</div>
          </div>
        </div>
        <canvas class="person-tag-wave" width="144" height="22"></canvas>
      </div>
      <div class="person-tag-stem"></div>
    `;
    this.labelsRoot.appendChild(el);
    return {
      isPresenter: false,
      el,
      card: el.querySelector('.person-tag-card'),
      nameEl: el.querySelector('.person-tag-name'),
      stateEl: el.querySelector('.person-tag-state'),
      hrEl: el.querySelector('.val-hr'),
      rrEl: el.querySelector('.val-rr'),
      pulsePip: el.querySelector('.pulse-pip'),
      breathPip: el.querySelector('.breath-pip'),
      waveCanvas: el.querySelector('.person-tag-wave'),
      waveCtx: el.querySelector('.person-tag-wave').getContext('2d')
    };
  }

  _createPresenterTagDom() {
    const el = document.createElement('div');
    el.className = 'person-tag presenter-tag';
    el.innerHTML = `
      <div class="presenter-tag-pill">
        <span class="presenter-dot"></span>
        <span class="presenter-tag-name"></span>
      </div>
      <div class="presenter-tag-stem"></div>
    `;
    this.labelsRoot.appendChild(el);
    return {
      isPresenter: true,
      el,
      nameEl: el.querySelector('.presenter-tag-name')
    };
  }

  update(visitors, presenters, camera, viewportW, viewportH, elapsed) {
    const liveIds = new Set();
    const all = [...visitors, ...presenters];

    all.forEach((entity) => {
      const key = `${entity.role}:${entity.id}`;
      liveIds.add(key);

      let node = this.tagNodes.get(key);
      if (!node) {
        node = entity.isPresenter
          ? this._createPresenterTagDom()
          : this._createVisitorTagDom();
        this.tagNodes.set(key, node);
      }

      if (!this.visible) return;

      entity.getTagAnchorWorld(this._projVec);
      this._projVec.project(camera);

      if (this._projVec.z > 1 || this._projVec.z < -1) {
        node.el.style.opacity = '0';
        return;
      }

      const sx = (this._projVec.x * 0.5 + 0.5) * viewportW;
      const sy = (-this._projVec.y * 0.5 + 0.5) * viewportH;

      node.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      node.el.style.opacity = Math.max(0, Math.min(1, entity.opacity)).toFixed(2);

      if (entity.isPresenter) {
        node.nameEl.textContent = entity.label;
        return;
      }

      const accent = vitalStateColorHex(entity.heartRate);
      node.card.style.setProperty('--accent-color', accent);
      node.nameEl.textContent = entity.label;
      node.stateEl.textContent = vitalStateLabel(entity.heartRate, entity.respirationRate);
      node.hrEl.textContent = String(Math.round(entity.heartRate));
      node.rrEl.textContent = String(Math.round(entity.respirationRate));

      const pipScale = 0.9 + entity.cardiacPulse * 0.75;
      node.pulsePip.style.transform = `scale(${pipScale.toFixed(2)})`;
      const breathScale = 0.85 + entity.breathLevel * 0.6;
      node.breathPip.style.transform = `scale(${breathScale.toFixed(2)})`;

      const ctx = node.waveCtx;
      const cw = node.waveCanvas.width;
      const ch = node.waveCanvas.height;
      ctx.clearRect(0, 0, cw, ch);

      const rrFreq = Math.max(0.08, entity.respirationRate / 60);
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const x = u * cw;
        const phase = elapsed * rrFreq - (1 - u) * 0.9;
        const y = ch * 0.58 - (respirationEnvelope(phase) * 2 - 1) * 5.5;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(52, 245, 197, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      const hrFreq = Math.max(0.4, entity.heartRate / 60);
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const u = i / 72;
        const x = u * cw;
        const phase = elapsed * hrFreq - (1 - u) * 2.2;
        const y = ch * 0.62 - ecgWaveformSample(phase) * 9.5;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#ff547d';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });

    for (const [key, node] of this.tagNodes.entries()) {
      if (!liveIds.has(key)) {
        node.el.remove();
        this.tagNodes.delete(key);
      }
    }

    const railKey =
      visitors
        .map(
          (e) =>
            `${e.id}:${e.label}:${Math.round(e.heartRate)}:${Math.round(e.respirationRate)}:${
              this.focusedId === e.id ? 1 : 0
            }`
        )
        .join('|') + `::P=${presenters.length}`;

    if (railKey !== this._lastRailKey) {
      this._lastRailKey = railKey;
      this._renderRail(visitors, presenters);
    }
  }

  _renderRail(visitors, presenters) {
    if (visitors.length === 0 && presenters.length === 0) {
      this.railRoot.innerHTML =
        '<div class="rail-empty">Booth floor clear — add visitors or presenters from controller</div>';
      return;
    }

    this.railRoot.innerHTML = '';

    if (presenters.length > 0) {
      const presBadge = document.createElement('div');
      presBadge.className = 'rail-presenter-chip';
      presBadge.innerHTML = `<span class="presenter-dot"></span><strong>${presenters.length} ${
        presenters.length === 1 ? 'Presenter' : 'Presenters'
      }</strong>`;
      this.railRoot.appendChild(presBadge);
    }

    visitors.forEach((entity) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `rail-subject${this.focusedId === entity.id ? ' focused' : ''}`;
      card.innerHTML = `
        <div class="rail-id">
          <strong>${entity.label}</strong>
          <span>${vitalStateLabel(entity.heartRate, entity.respirationRate)}</span>
        </div>
        <div class="rail-vitals">
          <span class="rail-stat hr">${Math.round(entity.heartRate)}<small>bpm</small></span>
          <span class="rail-stat rr">${Math.round(entity.respirationRate)}<small>rpm</small></span>
        </div>
      `;
      card.addEventListener('click', () => this.onSelectPerson?.(entity.id));
      this.railRoot.appendChild(card);
    });
  }
}
