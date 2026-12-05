import QRCode from 'qrcode';
import './styles.css';
import {
  DoctorRealtimeReceiver,
  loadSavedRoom,
  sanitizeRoomId
} from './realtime/doctorRealtimeReceiver.js';
import { evaluatePatient } from './clinical/triageEngine.js';
import { PatientOscilloscope } from './clinical/waveformRenderer.js';
import { drawRadarMap, drawTrendChart } from './clinical/trendAndRadar.js';
import { StandbyClinicalSim } from './clinical/standbyClinicalSim.js';
import { ClinicalAlarmAudio } from './clinical/alarmAudio.js';

// DOM references
const roomPill = document.getElementById('room-pill');
const streamModeTag = document.getElementById('stream-mode-tag');
const syncDot = document.getElementById('sync-dot');
const syncLabel = document.getElementById('sync-label');
const wallSummary = document.getElementById('wall-summary');
const clockReadout = document.getElementById('clock-readout');
const patientBaysEl = document.getElementById('patient-bays');
const emptyStateEl = document.getElementById('empty-state');

const countAllEl = document.getElementById('count-all');
const countCriticalEl = document.getElementById('count-critical');
const countAdvisoryEl = document.getElementById('count-advisory');
const countStableEl = document.getElementById('count-stable');

const alarmBannerEl = document.getElementById('alarm-banner');
const alarmBannerTextEl = document.getElementById('alarm-banner-text');

const focusNameEl = document.getElementById('focus-name');
const focusMetaEl = document.getElementById('focus-meta');
const focusBadgeEl = document.getElementById('focus-badge');
const focusAssessmentEl = document.getElementById('focus-assessment');
const focusHrEl = document.getElementById('focus-hr');
const focusRrEl = document.getElementById('focus-rr');
const focusRriEl = document.getElementById('focus-rri');
const focusEwsEl = document.getElementById('focus-ews');
const trendCanvas = document.getElementById('trend-canvas');
const radarCanvas = document.getElementById('radar-canvas');
const radarOccupancyEl = document.getElementById('radar-occupancy');
const noteInput = document.getElementById('doctor-note-input');
const noteSavedFlag = document.getElementById('note-saved-flag');
const eventLogEl = document.getElementById('event-log');

// Modal controls
const roomModal = document.getElementById('room-modal');
const roomInput = document.getElementById('room-input');
const modalWsState = document.getElementById('modal-ws-state');
const modalHttpsState = document.getElementById('modal-https-state');
const modalTransport = document.getElementById('modal-transport');
const modalRxCount = document.getElementById('modal-rx-count');
const btnToggleStandby = document.getElementById('btn-toggle-standby');
const qrCanvas = document.getElementById('controller-qr-canvas');
const linkOpenController = document.getElementById('link-open-controller');
const linkOpenVisualizer = document.getElementById('link-open-visualizer');

// Application State
const standbySim = new StandbyClinicalSim();
const alarmAudio = new ClinicalAlarmAudio();

let liveStreamActive = false;
let lastStreamMode = 'standby';
let activeFilter = 'all';
let sortByAcuity = true;
let selectedPatientId = null;

/** @type {Map<string, object>} */
const patientStore = new Map();
/** @type {Map<string, { el: HTMLElement, scope: PatientOscilloscope, refs: object }>} */
const bayElements = new Map();
/** @type {Map<string, Array<{ ts: number, hr: number, rr: number }>>} */
const vitalHistory = new Map();
/** @type {Map<string, string>} */
const doctorNotes = new Map();
/** @type {Set<string>} */
const acknowledgedCriticalIds = new Set();

let currentPresenters = [];
let radarHitTargets = [];
const eventLogItems = [];

function formatTime(date = new Date()) {
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function logEvent(message, severity = 'info') {
  eventLogItems.unshift({
    time: formatTime(),
    message,
    severity
  });
  if (eventLogItems.length > 40) eventLogItems.length = 40;
  renderEventLog();
}

function renderEventLog() {
  eventLogEl.innerHTML = '';
  if (eventLogItems.length === 0) {
    const li = document.createElement('li');
    li.className = 'event-item';
    li.innerHTML = `<span class="event-time">${formatTime()}</span><span>Monitoring initialized — awaiting clinical events.</span>`;
    eventLogEl.appendChild(li);
    return;
  }

  for (const item of eventLogItems.slice(0, 24)) {
    const li = document.createElement('li');
    li.className = `event-item ${item.severity}`;
    const timeSpan = document.createElement('span');
    timeSpan.className = 'event-time';
    timeSpan.textContent = item.time;
    const msgSpan = document.createElement('span');
    msgSpan.textContent = item.message;
    li.appendChild(timeSpan);
    li.appendChild(msgSpan);
    eventLogEl.appendChild(li);
  }
}

function buildSiblingUrl(subPath, room) {
  const url = new URL(subPath, window.location.href);
  url.searchParams.set('room', sanitizeRoomId(room));
  url.searchParams.set('v', '6');
  return url.toString();
}

function refreshModalPairing(room) {
  const ctrlUrl = buildSiblingUrl('../controller/', room);
  const vizUrl = buildSiblingUrl('../', room);
  linkOpenController.href = ctrlUrl;
  linkOpenVisualizer.href = vizUrl;
  QRCode.toCanvas(qrCanvas, ctrlUrl, {
    width: 144,
    margin: 1,
    color: { dark: '#0a0f14', light: '#ffffff' }
  }).catch(() => {});
}

function createBayDom(patient) {
  const bay = document.createElement('article');
  bay.className = 'patient-bay';
  bay.dataset.patientId = patient.id;
  bay.tabIndex = 0;

  bay.innerHTML = `
    <div class="acuity-rail"></div>
    <div class="bay-inner">
      <div class="bay-header">
        <div class="bay-id-group">
          <span class="bed-index"></span>
          <span class="bay-name"></span>
          <span class="triage-badge"></span>
        </div>
        <div class="bay-meta-right">
          <span class="signal-meta mono"></span>
          <span class="ews-chip"></span>
          <button type="button" class="ack-inline-btn hidden">Acknowledge</button>
        </div>
      </div>
      <div class="bay-body">
        <div class="scope-well">
          <canvas class="scope-canvas"></canvas>
        </div>
        <div class="bay-readouts">
          <div class="vital-row">
            <div class="vital-left">
              <span class="vital-name"><i class="beat-led"></i>HR</span>
              <span class="vital-ref">55–100</span>
            </div>
            <div class="vital-num-group">
              <span class="vital-num ecg"></span>
              <span class="vital-unit">bpm</span>
            </div>
          </div>
          <div class="vital-row">
            <div class="vital-left">
              <span class="vital-name">RR</span>
              <span class="vital-ref">12–20</span>
            </div>
            <div class="vital-num-group">
              <span class="vital-num resp"></span>
              <span class="vital-unit">rpm</span>
            </div>
          </div>
          <div class="vital-foot">
            <span class="rri-meta mono">R-R -- ms</span>
            <span class="zone-meta mono">Zone --</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = bay.querySelector('.scope-canvas');
  const scope = new PatientOscilloscope(canvas, patient.eval.hr, patient.eval.rr);

  const refs = {
    bedIndex: bay.querySelector('.bed-index'),
    name: bay.querySelector('.bay-name'),
    badge: bay.querySelector('.triage-badge'),
    signal: bay.querySelector('.signal-meta'),
    ews: bay.querySelector('.ews-chip'),
    ackBtn: bay.querySelector('.ack-inline-btn'),
    hrNum: bay.querySelector('.vital-num.ecg'),
    rrNum: bay.querySelector('.vital-num.resp'),
    beatLed: bay.querySelector('.beat-led'),
    rriMeta: bay.querySelector('.rri-meta'),
    zoneMeta: bay.querySelector('.zone-meta')
  };

  bay.addEventListener('click', (e) => {
    if (e.target === refs.ackBtn) return;
    selectPatient(patient.id);
  });

  bay.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectPatient(patient.id);
    }
  });

  refs.ackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    acknowledgedCriticalIds.add(patient.id);
    logEvent(`${patient.label} critical alert acknowledged by physician.`, 'stable');
    syncUi();
  });

  return { el: bay, scope, refs };
}

function selectPatient(id) {
  selectedPatientId = id;
  noteSavedFlag.textContent = '';
  noteInput.value = doctorNotes.get(id) || '';
  syncUi();
}

function recordHistory(id, hr, rr, nowMs) {
  let list = vitalHistory.get(id);
  if (!list) {
    list = [];
    vitalHistory.set(id, list);
  }
  const last = list[list.length - 1];
  if (!last || nowMs - last.ts >= 450) {
    list.push({ ts: nowMs, hr, rr });
    const cutoff = nowMs - 95000;
    while (list.length > 0 && list[0].ts < cutoff) {
      list.shift();
    }
  }
}

function reconcilePatients(rawPeople, rawPresenters) {
  const now = Date.now();
  currentPresenters = rawPresenters || [];
  const incomingIds = new Set();

  rawPeople.forEach((raw, idx) => {
    const id = String(raw.id);
    incomingIds.add(id);

    const prev = patientStore.get(id);
    const evalRes = evaluatePatient(raw);

    const rawLabel = (raw.label || `Patient ${String(idx + 1).padStart(2, '0')}`).trim();
    const record = {
      id,
      orderIndex: idx + 1,
      label: rawLabel.replace(/^(?:visitor|subject)\b/i, 'Patient'),
      x: Number(raw.x ?? 0.5),
      y: Number(raw.y ?? 0.5),
      confidence: Math.round(Math.max(0.5, Math.min(1, Number(raw.confidence ?? 0.96))) * 100),
      eval: evalRes,
      lastSeenMs: now
    };

    // Detect clinical state transitions for the Event Log
    if (!prev) {
      if (liveStreamActive) {
        logEvent(
          `${record.label} entered monitoring zone (${Math.round(evalRes.hr)} bpm, ${Math.round(evalRes.rr)} rpm).`,
          evalRes.severity === 'critical' ? 'critical' : 'info'
        );
      }
    } else if (prev.eval.severity !== evalRes.severity) {
      if (evalRes.severity === 'critical') {
        acknowledgedCriticalIds.delete(id);
        logEvent(
          `${record.label} — ${evalRes.primaryFlag} (${Math.round(evalRes.hr)} bpm, ${Math.round(evalRes.rr)} rpm).`,
          'critical'
        );
      } else if (prev.eval.severity === 'critical' && evalRes.severity !== 'critical') {
        acknowledgedCriticalIds.delete(id);
        logEvent(`${record.label} returned to ${evalRes.severity} range.`, 'stable');
      } else if (evalRes.severity === 'advisory') {
        logEvent(`${record.label} advisory: ${evalRes.primaryFlag}.`, 'advisory');
      }
    }

    if (evalRes.severity !== 'critical') {
      acknowledgedCriticalIds.delete(id);
    }

    patientStore.set(id, record);
    recordHistory(id, evalRes.hr, evalRes.rr, now);

    let entry = bayElements.get(id);
    if (!entry) {
      entry = createBayDom(record);
      bayElements.set(id, entry);
    }
    entry.scope.updateTargets(evalRes.hr, evalRes.rr, evalRes.severity);
  });

  // Remove departed patients cleanly
  for (const id of Array.from(patientStore.keys())) {
    if (!incomingIds.has(id)) {
      const old = patientStore.get(id);
      if (liveStreamActive && old) {
        logEvent(`${old.label} left sensing zone.`, 'info');
      }
      patientStore.delete(id);
      acknowledgedCriticalIds.delete(id);
      const bayEntry = bayElements.get(id);
      if (bayEntry) {
        bayEntry.el.remove();
        bayElements.delete(id);
      }
      if (selectedPatientId === id) {
        selectedPatientId = null;
      }
    }
  }

  if (!selectedPatientId && patientStore.size > 0) {
    const first = Array.from(patientStore.values())[0];
    selectedPatientId = first.id;
    noteInput.value = doctorNotes.get(first.id) || '';
  }

  syncUi();
}

function getOrderedPatients() {
  const all = Array.from(patientStore.values());
  if (sortByAcuity) {
    all.sort((a, b) => {
      if (a.eval.severityRank !== b.eval.severityRank) {
        return a.eval.severityRank - b.eval.severityRank;
      }
      return b.eval.ewsScore - a.eval.ewsScore || a.orderIndex - b.orderIndex;
    });
  } else {
    all.sort((a, b) => a.orderIndex - b.orderIndex);
  }
  return all;
}

function syncUi() {
  const all = getOrderedPatients();

  let nCritical = 0;
  let nAdvisory = 0;
  let nStable = 0;
  const unackedCritical = [];

  for (const p of all) {
    if (p.eval.severity === 'critical') {
      nCritical++;
      if (!acknowledgedCriticalIds.has(p.id)) unackedCritical.push(p);
    } else if (p.eval.severity === 'advisory') {
      nAdvisory++;
    } else {
      nStable++;
    }
  }

  countAllEl.textContent = String(all.length);
  countCriticalEl.textContent = String(nCritical);
  countAdvisoryEl.textContent = String(nAdvisory);
  countStableEl.textContent = String(nStable);

  // Critical Alarm Banner
  if (unackedCritical.length > 0) {
    alarmBannerEl.classList.remove('hidden');
    const summary = unackedCritical
      .map((p) => `${p.label}: ${p.eval.primaryFlag} (${Math.round(p.eval.hr)} bpm / ${Math.round(p.eval.rr)} rpm)`)
      .join('   |   ');
    alarmBannerTextEl.textContent = summary;
  } else {
    alarmBannerEl.classList.add('hidden');
  }

  // Filter visible patients
  const visible = activeFilter === 'all' ? all : all.filter((p) => p.eval.severity === activeFilter);
  const visibleSet = new Set(visible.map((p) => p.id));

  // Detach hidden bays & append visible bays in sorted order without recreating canvases
  for (const [id, entry] of bayElements.entries()) {
    if (!visibleSet.has(id) && entry.el.parentElement === patientBaysEl) {
      entry.el.remove();
    }
  }

  visible.forEach((p, idx) => {
    const entry = bayElements.get(p.id);
    if (!entry) return;

    const { el, refs } = entry;
    el.className = `patient-bay severity-${p.eval.severity}${p.id === selectedPatientId ? ' selected' : ''}`;

    refs.bedIndex.textContent = `CH ${String(idx + 1).padStart(2, '0')}`;
    refs.name.textContent = p.label;
    refs.badge.className = `triage-badge ${p.eval.severity}`;
    refs.badge.textContent = p.eval.primaryFlag;
    refs.signal.textContent = `Radar ${p.confidence}%`;
    refs.ews.textContent = `EWS ${p.eval.ewsScore}`;

    const showAck = p.eval.severity === 'critical' && !acknowledgedCriticalIds.has(p.id);
    refs.ackBtn.classList.toggle('hidden', !showAck);

    refs.hrNum.textContent = String(Math.round(p.eval.hr));
    refs.hrNum.className = `vital-num ecg ${p.eval.severity === 'stable' ? '' : p.eval.severity}`;
    refs.rrNum.textContent = String(Math.round(p.eval.rr));
    refs.rriMeta.textContent = `R-R ${p.eval.rrIntervalMs} ms`;
    const sector = p.x < 0.34 ? 'Bay 1' : p.x > 0.66 ? 'Bay 3' : 'Bay 2';
    refs.zoneMeta.textContent = sector;

    // Keep exact sorted DOM order cleanly
    if (patientBaysEl.children[idx] !== el) {
      patientBaysEl.insertBefore(el, patientBaysEl.children[idx] || null);
    }
  });

  emptyStateEl.classList.toggle('hidden', visible.length > 0);
  wallSummary.textContent =
    all.length === 0
      ? 'No patients currently in sensing zone'
      : `Monitoring ${all.length} ${all.length === 1 ? 'patient' : 'patients'} · ${
          liveStreamActive
            ? lastStreamMode === 'camera'
              ? 'Live Camera AI feed'
              : 'Live Controller feed'
            : 'Clinical standby simulation'
        }`;

  // Stream mode pill
  if (liveStreamActive) {
    streamModeTag.textContent = lastStreamMode === 'camera' ? 'Live · Camera' : 'Live · Manual';
    streamModeTag.classList.add('live');
  } else if (standbySim.enabled) {
    streamModeTag.textContent = 'Standby Demo';
    streamModeTag.classList.remove('live');
  } else {
    streamModeTag.textContent = 'Idle';
    streamModeTag.classList.remove('live');
  }

  // Update Right Inspector Panel
  const sel = selectedPatientId ? patientStore.get(selectedPatientId) : null;
  if (sel) {
    focusNameEl.textContent = sel.label;
    const sector = sel.x < 0.34 ? 'Bay 1 (Left)' : sel.x > 0.66 ? 'Bay 3 (Right)' : 'Bay 2 (Center)';
    focusMetaEl.textContent = `${sector} · Radar confidence ${sel.confidence}%`;
    focusBadgeEl.className = `triage-badge ${sel.eval.severity}`;
    focusBadgeEl.textContent = sel.eval.primaryFlag;
    focusAssessmentEl.textContent = sel.eval.assessment;
    focusHrEl.textContent = String(Math.round(sel.eval.hr));
    focusRrEl.textContent = String(Math.round(sel.eval.rr));
    focusRriEl.textContent = String(sel.eval.rrIntervalMs);
    focusEwsEl.textContent = String(sel.eval.ewsScore);
    drawTrendChart(trendCanvas, vitalHistory.get(sel.id) || []);
  } else {
    focusNameEl.textContent = 'No patient selected';
    focusMetaEl.textContent = 'Select a patient channel to inspect vitals trend';
    focusBadgeEl.className = 'triage-badge stable';
    focusBadgeEl.textContent = 'Idle';
    focusAssessmentEl.textContent = 'Waiting for contactless telemetry stream.';
    focusHrEl.textContent = '--';
    focusRrEl.textContent = '--';
    focusRriEl.textContent = '--';
    focusEwsEl.textContent = '0';
    drawTrendChart(trendCanvas, []);
  }

  radarOccupancyEl.textContent = `${all.length} ${all.length === 1 ? 'patient' : 'patients'} · ${currentPresenters.length} staff`;
  radarHitTargets = drawRadarMap(radarCanvas, all, currentPresenters, selectedPatientId);

  // Expose live state for automated testing & diagnostics
  window.__doctorMonitorState = {
    roomId: receiver.roomId,
    liveStreamActive,
    mode: lastStreamMode,
    transport: receiver.activeTransport,
    rxCount: receiver.receivedCount,
    wsOpenCount: receiver.wsPool?.openCount || 0,
    patientCount: all.length,
    criticalCount: nCritical,
    advisoryCount: nAdvisory,
    stableCount: nStable,
    patients: all.map((p) => ({
      id: p.id,
      label: p.label,
      hr: Math.round(p.eval.hr),
      rr: Math.round(p.eval.rr),
      ews: p.eval.ewsScore,
      severity: p.eval.severity
    }))
  };
}

// Initialize Passive Real-Time Telemetry Receiver
const initialRoom = loadSavedRoom();
roomPill.textContent = initialRoom;
roomInput.value = initialRoom;
refreshModalPairing(initialRoom);

const receiver = new DoctorRealtimeReceiver({
  onStatus(status, label, details) {
    syncDot.className = `sync-dot ${status === 'live' ? 'live' : status === 'ready' ? 'ready' : ''}`;
    syncLabel.textContent = label;
    roomPill.textContent = details.roomId;
    modalWsState.textContent = details.wsState;
    modalHttpsState.textContent = details.httpsState;
    modalTransport.textContent = details.activeTransport;
    modalRxCount.textContent = String(details.receivedCount);
  },
  onTelemetry(payload, rxCount, transportName) {
    const firstLive = !liveStreamActive;
    liveStreamActive = true;
    standbySim.enabled = false;
    lastStreamMode = payload.mode || 'manual';
    btnToggleStandby.textContent = 'Standby Off';

    if (firstLive) {
      // Clear demo patients cleanly before populating real patients
      for (const [id, entry] of bayElements.entries()) {
        entry.el.remove();
      }
      bayElements.clear();
      patientStore.clear();
      vitalHistory.clear();
      selectedPatientId = null;
      logEvent(
        `Live telemetry stream locked via ${transportName} (${payload.mode === 'camera' ? 'Camera AI' : 'Manual Map'}).`,
        'stable'
      );
    }

    reconcilePatients(payload.people, payload.presenters);
  }
});

receiver.connect(initialRoom);
renderEventLog();

// Interactive UI Wiring
document.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    activeFilter = chip.dataset.filter;
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    syncUi();
  });
});

const btnSortAcuity = document.getElementById('btn-sort-acuity');
btnSortAcuity.addEventListener('click', () => {
  sortByAcuity = !sortByAcuity;
  btnSortAcuity.classList.toggle('active', sortByAcuity);
  btnSortAcuity.textContent = sortByAcuity ? 'Acuity Sort' : 'Bed Order';
  syncUi();
});

const btnAlarmAudio = document.getElementById('btn-alarm-audio');
function toggleAudio() {
  const on = alarmAudio.toggle();
  btnAlarmAudio.textContent = on ? 'Alarm Active' : 'Alarm Muted';
  btnAlarmAudio.classList.toggle('alarm-on', on);
}
btnAlarmAudio.addEventListener('click', toggleAudio);

document.getElementById('btn-ack-all').addEventListener('click', () => {
  for (const p of patientStore.values()) {
    if (p.eval.severity === 'critical') acknowledgedCriticalIds.add(p.id);
  }
  logEvent('All active critical alerts acknowledged by attending physician.', 'stable');
  syncUi();
});

document.getElementById('btn-save-note').addEventListener('click', () => {
  if (!selectedPatientId) return;
  const txt = noteInput.value.trim();
  doctorNotes.set(selectedPatientId, txt);
  noteSavedFlag.textContent = 'Saved';
  const p = patientStore.get(selectedPatientId);
  if (txt && p) {
    logEvent(`Note recorded for ${p.label}: "${txt}"`, 'info');
  }
});

noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    document.getElementById('btn-save-note').click();
  }
});

document.getElementById('btn-clear-log').addEventListener('click', () => {
  eventLogItems.length = 0;
  renderEventLog();
});

// Click patient dot on radar floor map to focus
radarCanvas.addEventListener('click', (e) => {
  const rect = radarCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  for (const hit of radarHitTargets) {
    if (Math.hypot(x - hit.x, y - hit.y) <= hit.r) {
      selectPatient(hit.id);
      break;
    }
  }
});

// Export Clinical Vitals Snapshot (JSON)
document.getElementById('btn-export').addEventListener('click', () => {
  const snapshot = {
    generatedAt: new Date().toISOString(),
    system: 'HAYAT Contactless Clinical Telemetry',
    roomId: receiver.roomId,
    sourceMode: liveStreamActive ? lastStreamMode : 'standby',
    transport: receiver.activeTransport,
    patients: getOrderedPatients().map((p) => ({
      id: p.id,
      label: p.label,
      heartRateBpm: Math.round(p.eval.hr),
      respirationRateRpm: Math.round(p.eval.rr),
      rrIntervalMs: p.eval.rrIntervalMs,
      contactlessEws: p.eval.ewsScore,
      severity: p.eval.severity,
      clinicalFlag: p.eval.primaryFlag,
      radarConfidencePct: p.confidence,
      physicianNote: doctorNotes.get(p.id) || ''
    })),
    recentEvents: eventLogItems.slice(0, 20)
  };
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hayat-clinical-snapshot-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  logEvent('Clinical telemetry snapshot exported.', 'info');
});

// Modal handling
function toggleModal(open) {
  const next = typeof open === 'boolean' ? open : roomModal.classList.contains('hidden');
  roomModal.classList.toggle('hidden', !next);
  roomModal.setAttribute('aria-hidden', String(!next));
  if (next) refreshModalPairing(receiver.roomId);
}

document.getElementById('btn-room-modal').addEventListener('click', () => toggleModal(true));
document.getElementById('btn-sync-status').addEventListener('click', () => toggleModal(true));
document.getElementById('btn-close-modal').addEventListener('click', () => toggleModal(false));
roomModal.addEventListener('click', (e) => {
  if (e.target === roomModal) toggleModal(false);
});

document.getElementById('btn-apply-room').addEventListener('click', () => {
  const nextRoom = sanitizeRoomId(roomInput.value);
  roomInput.value = nextRoom;
  liveStreamActive = false;
  standbySim.enabled = true;
  btnToggleStandby.textContent = 'Standby On';
  receiver.connect(nextRoom, { persist: true });
  refreshModalPairing(nextRoom);
  logEvent(`Switched telemetry room to "${nextRoom}".`, 'info');
  toggleModal(false);
});

function setStandby(on) {
  standbySim.enabled = on;
  if (on) {
    liveStreamActive = false;
    lastStreamMode = 'standby';
    btnToggleStandby.textContent = 'Standby On';
  } else {
    btnToggleStandby.textContent = 'Standby Off';
    if (!liveStreamActive) reconcilePatients([], []);
  }
  syncUi();
}

btnToggleStandby.addEventListener('click', () => setStandby(!standbySim.enabled));
document.getElementById('btn-resume-standby').addEventListener('click', () => setStandby(true));

// Keyboard shortcuts for physician workflow
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if (k === 'm') toggleAudio();
  else if (k === 'a') document.getElementById('btn-ack-all').click();
  else if (k === 'escape') toggleModal(false);
});

// 60 FPS Clinical Waveform & Standby Animation Loop
let lastFrameMs = performance.now();
let lastStandbySampleMs = 0;
let lastClockSec = -1;

// Seed standby patients immediately on frame 0
reconcilePatients(standbySim.sample(0.016).people, standbySim.sample(0).presenters);

function tick(nowMs) {
  requestAnimationFrame(tick);
  const dtSec = Math.min(0.08, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;

  // Update digital clinical clock once per second
  const sec = Math.floor(Date.now() / 1000);
  if (sec !== lastClockSec) {
    lastClockSec = sec;
    clockReadout.textContent = formatTime();
  }

  // Feed standby demo patients gently if controller hasn't taken over yet
  if (!liveStreamActive && standbySim.enabled && nowMs - lastStandbySampleMs >= 650) {
    lastStandbySampleMs = nowMs;
    const sample = standbySim.sample(0.65);
    reconcilePatients(sample.people, sample.presenters);
  }

  // Step & draw every active patient oscilloscope + pulse HR beat indicator
  let hasUnackedCrit = false;
  for (const [id, entry] of bayElements.entries()) {
    entry.scope.step(dtSec);
    entry.scope.draw();
    entry.refs.beatLed.style.opacity = String((0.2 + entry.scope.beatPulse * 0.8).toFixed(2));
    const p = patientStore.get(id);
    if (p && p.eval.severity === 'critical' && !acknowledgedCriticalIds.has(id)) {
      hasUnackedCrit = true;
    }
  }

  alarmAudio.tick(hasUnackedCrit);
}

requestAnimationFrame(tick);
