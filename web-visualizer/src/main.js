import './styles.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { BoothScreenDisplays } from './scene/screenDisplays.js';
import { createBoothScene } from './scene/createBooth.js';
import { PeopleManager } from './scene/peopleManager.js';
import { StandbySimulator } from './scene/standbySimulator.js';
import { LabelsOverlay } from './ui/labelsOverlay.js';
import {
  BoothMqttBridge,
  buildTopic,
  loadSavedMqttConfig
} from './mqtt/mqttClient.js';

// ---------------------------------------------------------------------------
// 1. THREE.JS RENDERER, SCENE, CAMERA & POST-PROCESSING
// ---------------------------------------------------------------------------
const canvasRoot = document.getElementById('canvas-root');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
canvasRoot.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06090e);
scene.fog = new THREE.FogExp2(0x06090e, 0.055);

const camera = new THREE.PerspectiveCamera(
  44,
  window.innerWidth / window.innerHeight,
  0.1,
  45
);
camera.position.set(1.65, 2.28, 4.45);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minPolarAngle = 0.18;
controls.minDistance = 1.6;
controls.maxDistance = 11.5;
controls.target.set(-0.25, 1.24, -1.25);
controls.update();

// Post-processing bloom (crisp luminous particle & architectural edge glow)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34,
  0.38,
  0.42
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
let bloomEnabled = true;

// ---------------------------------------------------------------------------
// 2. BOOTH DIGITAL TWIN, LIVE SCREENS & HOLOGRAPHIC PEOPLE
// ---------------------------------------------------------------------------
const screenDisplays = new BoothScreenDisplays();
const booth = createBoothScene(screenDisplays);
scene.add(booth.root);

const peopleManager = new PeopleManager(scene);
const standbySim = new StandbySimulator();

// ---------------------------------------------------------------------------
// 3. CAMERA PRESET DIRECTOR
// ---------------------------------------------------------------------------
const CAMERA_PRESETS = {
  hero: { pos: new THREE.Vector3(1.85, 2.22, 4.35), target: new THREE.Vector3(-0.2, 1.22, -1.2) },
  front: { pos: new THREE.Vector3(0.0, 1.85, 4.75), target: new THREE.Vector3(0.0, 1.32, -1.85) },
  side: { pos: new THREE.Vector3(3.15, 1.95, 3.35), target: new THREE.Vector3(-2.35, 1.32, -0.55) },
  top: { pos: new THREE.Vector3(0.0, 7.6, 2.35), target: new THREE.Vector3(0.0, 0.25, -0.35) },
  orbit: null
};

let activeCameraPreset = 'hero';
let cameraTransitioning = false;
const camGoalPos = CAMERA_PRESETS.hero.pos.clone();
const camGoalTarget = CAMERA_PRESETS.hero.target.clone();
let focusedPersonId = null;

function setCameraPreset(presetName) {
  if (!presetName) return;
  if (presetName === 'focus') {
    const first = Array.from(peopleManager.entities.values())[0];
    if (first) {
      focusOnPerson(first.id);
    }
    return;
  }

  focusedPersonId = null;
  labelsOverlay.setFocusedId(null);
  activeCameraPreset = presetName;

  document.querySelectorAll('.cam-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === presetName);
  });

  if (presetName !== 'orbit' && CAMERA_PRESETS[presetName]) {
    camGoalPos.copy(CAMERA_PRESETS[presetName].pos);
    camGoalTarget.copy(CAMERA_PRESETS[presetName].target);
    cameraTransitioning = true;
  } else {
    cameraTransitioning = false;
  }
}

function focusOnPerson(personId) {
  if (focusedPersonId === personId) {
    setCameraPreset('hero');
    return;
  }
  focusedPersonId = personId;
  activeCameraPreset = 'focus';
  labelsOverlay.setFocusedId(personId);
  document.querySelectorAll('.cam-btn').forEach((btn) => btn.classList.remove('active'));
}

// Stop auto-transition if the presenter manually orbits with the mouse
controls.addEventListener('start', () => {
  cameraTransitioning = false;
  if (activeCameraPreset === 'orbit') {
    activeCameraPreset = 'manual';
    document.querySelectorAll('.cam-btn').forEach((btn) => btn.classList.remove('active'));
  }
});

// ---------------------------------------------------------------------------
// 4. HUD, LABELS OVERLAY & MQTT BRIDGE
// ---------------------------------------------------------------------------
const labelsOverlay = new LabelsOverlay(
  document.getElementById('labels-layer'),
  document.getElementById('subjects-rail'),
  { onSelectPerson: focusOnPerson }
);

const statusDotEl = document.getElementById('mqtt-status-dot');
const statusLabelEl = document.getElementById('mqtt-status-label');
const occupancyLabelEl = document.getElementById('occupancy-label');
const demoToggleBtn = document.getElementById('btn-demo-toggle');
const demoToggleText = document.getElementById('demo-toggle-text');
const metaModeEl = document.getElementById('meta-mode');
const metaLastMsgEl = document.getElementById('meta-last-msg');

const brokerPresetSelect = document.getElementById('select-broker-preset');
const brokerInput = document.getElementById('input-broker');
const roomInput = document.getElementById('input-room');
const computedTopicEl = document.getElementById('computed-topic');
const settingsDrawer = document.getElementById('settings-drawer');

let liveMqttActive = false;
let lastMqttPacketTime = 0;
let lastMqttMode = 'standby';

function updateDemoButtonUi() {
  if (liveMqttActive) {
    demoToggleBtn.classList.remove('active');
    demoToggleBtn.classList.add('live-locked');
    demoToggleText.textContent = `Live · ${lastMqttMode === 'camera' ? 'Camera' : 'Manual'}`;
    metaModeEl.textContent = `Live MQTT (${lastMqttMode})`;
  } else if (standbySim.enabled) {
    demoToggleBtn.classList.add('active');
    demoToggleBtn.classList.remove('live-locked');
    demoToggleText.textContent = 'Standby Sim';
    metaModeEl.textContent = 'Local Standby Sim';
  } else {
    demoToggleBtn.classList.remove('active', 'live-locked');
    demoToggleText.textContent = 'Waiting for MQTT';
    metaModeEl.textContent = 'Idle (Awaiting MQTT)';
  }
}

const initialConfig = loadSavedMqttConfig();
brokerInput.value = initialConfig.brokerUrl;
roomInput.value = initialConfig.roomId;
computedTopicEl.textContent = initialConfig.topic;

if (
  initialConfig.brokerUrl === 'wss://broker.emqx.io:8084/mqtt' ||
  initialConfig.brokerUrl === 'wss://broker.hivemq.com:8884/mqtt'
) {
  brokerPresetSelect.value = initialConfig.brokerUrl;
} else {
  brokerPresetSelect.value = 'custom';
}

const mqttBridge = new BoothMqttBridge({
  onStatus(state, message, topic) {
    statusDotEl.className = 'live-dot';
    if (state === 'connected') {
      statusDotEl.classList.add(liveMqttActive ? 'live-stream' : 'connected');
    } else if (state === 'error') {
      statusDotEl.classList.add('error');
    }
    statusLabelEl.textContent = message;
    computedTopicEl.textContent = topic;
  },
  onTelemetry(payload) {
    liveMqttActive = true;
    standbySim.enabled = false;
    lastMqttPacketTime = performance.now();
    lastMqttMode = payload.mode || 'manual';

    statusDotEl.className = 'live-dot live-stream';
    statusLabelEl.textContent = `Live MQTT · ${mqttBridge.roomId}`;
    metaLastMsgEl.textContent = new Date().toLocaleTimeString();

    peopleManager.reconcile(payload.people);
    updateDemoButtonUi();

    if (payload.cameraPreset && payload.cameraPreset !== activeCameraPreset) {
      setCameraPreset(payload.cameraPreset);
    }
  }
});

mqttBridge.connect(initialConfig.brokerUrl, initialConfig.roomId);
updateDemoButtonUi();

// ---------------------------------------------------------------------------
// 5. UI INTERACTIONS & SHORTCUTS
// ---------------------------------------------------------------------------
document.querySelectorAll('.cam-btn').forEach((btn) => {
  btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam));
});

demoToggleBtn.addEventListener('click', () => {
  if (liveMqttActive) {
    // Allow returning to local standby preview if presenter wants
    liveMqttActive = false;
    standbySim.enabled = true;
    statusDotEl.className = 'live-dot connected';
    statusLabelEl.textContent = `MQTT ready · ${mqttBridge.roomId}`;
  } else {
    standbySim.enabled = !standbySim.enabled;
    if (!standbySim.enabled) {
      peopleManager.reconcile([]);
    }
  }
  updateDemoButtonUi();
});

function toggleSettings(forceOpen) {
  const open =
    typeof forceOpen === 'boolean' ? forceOpen : !settingsDrawer.classList.contains('open');
  settingsDrawer.classList.toggle('open', open);
  settingsDrawer.setAttribute('aria-hidden', String(!open));
}

document.getElementById('btn-settings').addEventListener('click', () => toggleSettings());
document.getElementById('btn-close-settings').addEventListener('click', () => toggleSettings(false));

brokerPresetSelect.addEventListener('change', () => {
  if (brokerPresetSelect.value !== 'custom') {
    brokerInput.value = brokerPresetSelect.value;
  }
});

roomInput.addEventListener('input', () => {
  computedTopicEl.textContent = buildTopic(roomInput.value);
});

document.getElementById('btn-reconnect').addEventListener('click', () => {
  liveMqttActive = false;
  mqttBridge.connect(brokerInput.value, roomInput.value);
  updateDemoButtonUi();
});

document.getElementById('btn-copy-link').addEventListener('click', async () => {
  const url = new URL('./controller/', window.location.href);
  url.searchParams.set('room', roomInput.value.trim() || 'qu-pavilion-2026');
  try {
    await navigator.clipboard.writeText(url.toString());
    const btn = document.getElementById('btn-copy-link');
    btn.textContent = 'Copied Controller URL';
    setTimeout(() => (btn.textContent = 'Copy Controller URL'), 1600);
  } catch (_) {
    // ignore clipboard fallback
  }
});

document.querySelectorAll('[data-scenario]').forEach((btn) => {
  btn.addEventListener('click', () => {
    liveMqttActive = false;
    standbySim.setScenario(btn.dataset.scenario);
    if (btn.dataset.scenario === 'clear') {
      peopleManager.reconcile([]);
    }
    updateDemoButtonUi();
  });
});

document.getElementById('toggle-tags').addEventListener('change', (e) => {
  labelsOverlay.setVisible(e.target.checked);
});

document.getElementById('toggle-beams').addEventListener('change', (e) => {
  peopleManager.showBeams = e.target.checked;
});

document.getElementById('toggle-bloom').addEventListener('change', (e) => {
  bloomEnabled = e.target.checked;
});

function toggleHudHidden() {
  document.body.classList.toggle('hud-hidden');
}

document.getElementById('btn-hud-hide').addEventListener('click', toggleHudHidden);
document.getElementById('btn-restore-hud').addEventListener('click', toggleHudHidden);

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

document.getElementById('btn-fullscreen').addEventListener('click', toggleFullscreen);

window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'h') toggleHudHidden();
  else if (k === 'f') toggleFullscreen();
  else if (k === 's') toggleSettings();
  else if (k === '1') setCameraPreset('hero');
  else if (k === '2') setCameraPreset('orbit');
  else if (k === '3') setCameraPreset('front');
  else if (k === '4') setCameraPreset('side');
  else if (k === '5') setCameraPreset('top');
  else if (k === 'escape') toggleSettings(false);
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
});

// ---------------------------------------------------------------------------
// 6. MAIN REAL-TIME RENDER LOOP
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let lastStandbyFeed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.08);
  const elapsed = clock.elapsedTime;

  // Feed gentle standby simulation when no live MQTT messages have taken over
  if (!liveMqttActive && standbySim.enabled && elapsed - lastStandbyFeed > 0.25) {
    lastStandbyFeed = elapsed;
    peopleManager.reconcile(standbySim.sample(elapsed));
  }

  // Update holographic people shaders, heartbeat & respiration envelopes
  const activePeople = peopleManager.update(dt, elapsed);

  // Update occupancy readout
  occupancyLabelEl.textContent =
    activePeople.length === 1 ? '1 person detected' : `${activePeople.length} people detected`;

  // Update booth floor radar shader, ceiling particles, and live wall screen CanvasTextures
  booth.update(elapsed, activePeople);
  screenDisplays.update(
    elapsed,
    activePeople.map((p) => ({
      id: p.id,
      label: p.label,
      x: p.normX,
      y: p.normY,
      heartRate: p.heartRate,
      respirationRate: p.respirationRate
    })),
    {
      live: liveMqttActive,
      topic: mqttBridge.topic
    }
  );

  // Camera director smooth transitions / cinematic auto-orbit / subject focus
  if (activeCameraPreset === 'orbit') {
    const angle = elapsed * 0.14;
    const radius = 5.15;
    camGoalPos.set(Math.sin(angle) * radius * 0.72, 2.18 + Math.sin(elapsed * 0.23) * 0.28, Math.cos(angle) * radius * 0.55 + 2.2);
    camGoalTarget.set(0.0, 1.24, -1.05);
    camera.position.lerp(camGoalPos, Math.min(1, dt * 1.8));
    controls.target.lerp(camGoalTarget, Math.min(1, dt * 2.2));
  } else if (activeCameraPreset === 'focus' && focusedPersonId) {
    const targetPerson = peopleManager.getEntityById(focusedPersonId);
    if (targetPerson) {
      camGoalTarget.set(targetPerson.worldPos.x, 1.28, targetPerson.worldPos.z);
      camGoalPos.set(
        targetPerson.worldPos.x + Math.sin(elapsed * 0.35) * 0.65,
        1.78,
        targetPerson.worldPos.z + 2.15
      );
      camera.position.lerp(camGoalPos, Math.min(1, dt * 3.5));
      controls.target.lerp(camGoalTarget, Math.min(1, dt * 4.2));
    } else {
      setCameraPreset('hero');
    }
  } else if (cameraTransitioning) {
    camera.position.lerp(camGoalPos, Math.min(1, dt * 4.2));
    controls.target.lerp(camGoalTarget, Math.min(1, dt * 4.5));
    if (
      camera.position.distanceTo(camGoalPos) < 0.03 &&
      controls.target.distanceTo(camGoalTarget) < 0.03
    ) {
      cameraTransitioning = false;
    }
  }

  controls.update();

  // Render scene (with optional bloom post-processing)
  if (bloomEnabled) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }

  // Project floating 3D vitals callouts cleanly onto viewport
  labelsOverlay.update(activePeople, camera, window.innerWidth, window.innerHeight, elapsed);
}

animate();
