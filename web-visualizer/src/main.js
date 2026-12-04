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

// 1. Three.js Renderer, Scene, Camera & Post-Processing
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
scene.fog = new THREE.FogExp2(0x06090e, 0.052);

const camera = new THREE.PerspectiveCamera(
  44,
  window.innerWidth / window.innerHeight,
  0.1,
  48
);
camera.position.set(1.95, 2.38, 4.75);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minPolarAngle = 0.18;
controls.minDistance = 1.6;
controls.maxDistance = 12.0;
controls.target.set(-0.15, 1.24, -1.15);
controls.update();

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

// 2. Booth Digital Twin, Video Screens & Holographic People/Presenters
let updateVideoMuteUi = () => {};
const screenDisplays = new BoothScreenDisplays({
  onMuteChange: (muted) => updateVideoMuteUi(muted)
});
const booth = createBoothScene(screenDisplays);
scene.add(booth.root);

const peopleManager = new PeopleManager(scene);
const standbySim = new StandbySimulator();

// 3. Camera Preset Director
const CAMERA_PRESETS = {
  hero: { pos: new THREE.Vector3(1.95, 2.38, 4.75), target: new THREE.Vector3(-0.15, 1.24, -1.15) },
  front: { pos: new THREE.Vector3(0.0, 1.92, 5.1), target: new THREE.Vector3(0.0, 1.32, -1.85) },
  side: { pos: new THREE.Vector3(3.4, 2.02, 3.6), target: new THREE.Vector3(-2.3, 1.32, -0.55) },
  top: { pos: new THREE.Vector3(0.0, 8.0, 2.55), target: new THREE.Vector3(0.0, 0.25, -0.35) },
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
    const first = Array.from(peopleManager.visitors.values())[0];
    if (first) focusOnPerson(first.id);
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

controls.addEventListener('start', () => {
  cameraTransitioning = false;
  if (activeCameraPreset === 'orbit') {
    activeCameraPreset = 'manual';
    document.querySelectorAll('.cam-btn').forEach((btn) => btn.classList.remove('active'));
  }
});

// 4. HUD, Labels Overlay & MQTT Bridge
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
const screenModeSelect = document.getElementById('select-screen-mode');
const settingsDrawer = document.getElementById('settings-drawer');
const videoMuteBtn = document.getElementById('btn-video-mute');
const videoMuteText = document.getElementById('video-mute-text');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');
const videoMuteCheckbox = document.getElementById('toggle-video-mute');

updateVideoMuteUi = (muted) => {
  const isMuted = Boolean(muted);
  videoMuteBtn.classList.toggle('is-muted', isMuted);
  videoMuteBtn.setAttribute('aria-pressed', String(isMuted));
  videoMuteText.textContent = isMuted ? 'Unmute Video' : 'Mute Video';
  iconSoundOn.style.display = isMuted ? 'none' : 'block';
  iconSoundOff.style.display = isMuted ? 'block' : 'none';
  if (videoMuteCheckbox) {
    videoMuteCheckbox.checked = isMuted;
  }
};
updateVideoMuteUi(screenDisplays.muted);

let liveMqttActive = false;
let lastMqttMode = 'standby';
let lastRemoteCameraPreset = null;
let lastRemoteScreenMode = null;
let lastRemoteVideoMuted = null;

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
  [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
    'wss://broker.hivemq.com:8884/mqtt'
  ].includes(initialConfig.brokerUrl)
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
  onTelemetry(payload, rxCount) {
    liveMqttActive = true;
    standbySim.enabled = false;
    lastMqttMode = payload.mode || 'manual';

    statusDotEl.className = 'live-dot live-stream';
    statusLabelEl.textContent = `Live · ${mqttBridge.roomId} (RX #${rxCount})`;
    metaLastMsgEl.textContent = `${new Date().toLocaleTimeString()} (#${rxCount})`;

    peopleManager.reconcileVisitors(payload.people);
    if (payload.presenters !== null) {
      peopleManager.reconcilePresenters(payload.presenters);
    }
    updateDemoButtonUi();

    if (payload.cameraPreset && payload.cameraPreset !== lastRemoteCameraPreset) {
      lastRemoteCameraPreset = payload.cameraPreset;
      if (payload.cameraPreset !== activeCameraPreset) {
        setCameraPreset(payload.cameraPreset);
      }
    }
    if (payload.screenMode && payload.screenMode !== lastRemoteScreenMode) {
      lastRemoteScreenMode = payload.screenMode;
      if (payload.screenMode !== screenDisplays.mode) {
        screenDisplays.setMode(payload.screenMode);
        screenModeSelect.value = payload.screenMode;
      }
    }
    if (payload.videoMuted !== null && payload.videoMuted !== lastRemoteVideoMuted) {
      const isInitialSync = lastRemoteVideoMuted === null;
      lastRemoteVideoMuted = payload.videoMuted;
      // On first remote packet only enforce mute=true; subsequent explicit toggles apply both ways
      if (!isInitialSync || payload.videoMuted === true) {
        screenDisplays.setMuted(payload.videoMuted, { fromUser: false });
      }
    }
  }
});

mqttBridge.connect(initialConfig.brokerUrl, initialConfig.roomId);
updateDemoButtonUi();

// 5. UI Controls & Keyboard Shortcuts
document.querySelectorAll('.cam-btn').forEach((btn) => {
  btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam));
});

demoToggleBtn.addEventListener('click', () => {
  if (liveMqttActive) {
    liveMqttActive = false;
    standbySim.enabled = true;
    statusDotEl.className = 'live-dot connected';
    statusLabelEl.textContent = `MQTT ready · ${mqttBridge.roomId}`;
  } else {
    standbySim.enabled = !standbySim.enabled;
    if (!standbySim.enabled) {
      peopleManager.reconcileVisitors([]);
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

screenModeSelect.addEventListener('change', () => {
  screenDisplays.setMode(screenModeSelect.value);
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
  } catch (_) {}
});

document.querySelectorAll('[data-scenario]').forEach((btn) => {
  btn.addEventListener('click', () => {
    liveMqttActive = false;
    standbySim.setScenario(btn.dataset.scenario);
    if (btn.dataset.scenario === 'clear') {
      peopleManager.reconcileVisitors([]);
    }
    updateDemoButtonUi();
  });
});

videoMuteBtn.addEventListener('click', () => {
  screenDisplays.toggleMute();
});

videoMuteCheckbox.addEventListener('change', (e) => {
  screenDisplays.setMuted(e.target.checked, { fromUser: true });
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
  else if (k === 'm') screenDisplays.toggleMute();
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

// 6. Main Render Loop
const clock = new THREE.Clock();
let lastStandbyFeed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.08);
  const elapsed = clock.elapsedTime;

  if (!liveMqttActive && standbySim.enabled && elapsed - lastStandbyFeed > 0.25) {
    lastStandbyFeed = elapsed;
    const sample = standbySim.sample(elapsed);
    peopleManager.reconcileVisitors(sample.people);
    peopleManager.reconcilePresenters(sample.presenters);
  }

  const { visitors, presenters, all } = peopleManager.update(dt, elapsed);

  const vText = visitors.length === 1 ? '1 visitor' : `${visitors.length} visitors`;
  const pText = presenters.length === 1 ? '1 presenter' : `${presenters.length} presenters`;
  occupancyLabelEl.textContent = `${vText}, ${pText}`;

  booth.update(elapsed, all);
  screenDisplays.update(
    elapsed,
    visitors.map((p) => ({
      id: p.id,
      label: p.label,
      x: p.normX,
      y: p.normY,
      heartRate: p.heartRate,
      respirationRate: p.respirationRate
    })),
    {
      live: liveMqttActive,
      topic: mqttBridge.topic,
      presenterCount: presenters.length
    }
  );

  if (activeCameraPreset === 'orbit') {
    const angle = elapsed * 0.14;
    const radius = 5.3;
    camGoalPos.set(
      Math.sin(angle) * radius * 0.72,
      2.25 + Math.sin(elapsed * 0.23) * 0.28,
      Math.cos(angle) * radius * 0.55 + 2.35
    );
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

  if (bloomEnabled) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }

  labelsOverlay.update(visitors, presenters, camera, window.innerWidth, window.innerHeight, elapsed);
}

animate();
