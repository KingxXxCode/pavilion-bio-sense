import * as THREE from 'three';

/**
 * Spatial coordinate contract matching the physical booth from the venue video.
 * Normalized MQTT coordinates (x, y) in [0..1]:
 *   x = 0.0 -> Left side (Bay 1 edge), x = 0.5 -> Center (Bay 2), x = 1.0 -> Right side (Bay 3 edge)
 *   y = 0.0 -> Right in front of the main back podium tables
 *   y = 1.0 -> Front visitor perimeter of the booth
 */
export const BOOTH = {
  width: 8.8,
  depth: 5.8,
  height: 3.45,
  backWallZ: -2.6,
  leftWallX: -4.4,
  rightWallX: 4.4,
  bayPositionsX: [-2.42, 0.0, 2.42],
  tableZ: -1.78,
  tableWidth: 1.66,
  tableHeight: 0.96,
  tableDepth: 0.78,
  sensorOrigin: new THREE.Vector3(0, 1.06, -1.52),
  // Active standing floor zone where visitors are mapped from normalized MQTT (x, y)
  zone: {
    minX: -3.25,
    maxX: 3.25,
    minZ: -0.95,
    maxZ: 2.35
  }
};

export function normalizedToBoothWorld(nx, ny, out = new THREE.Vector3()) {
  const cx = THREE.MathUtils.clamp(Number.isFinite(nx) ? nx : 0.5, 0.02, 0.98);
  const cy = THREE.MathUtils.clamp(Number.isFinite(ny) ? ny : 0.5, 0.04, 0.96);
  const wx = THREE.MathUtils.lerp(BOOTH.zone.minX, BOOTH.zone.maxX, cx);
  const wz = THREE.MathUtils.lerp(BOOTH.zone.minZ, BOOTH.zone.maxZ, cy);
  return out.set(wx, 0, wz);
}

/**
 * Physiological ECG-inspired biphasic cardiac pulse wave in [0..1].
 * phase in [0..1) represents one full heartbeat cycle (BPM / 60 Hz).
 */
export function cardiacPulseEnvelope(phase) {
  const p = ((phase % 1) + 1) % 1;
  // Sharp systolic R-peak (S1) + softer dicrotic T-wave echo (S2)
  const s1 = Math.exp(-Math.pow((p - 0.14) / 0.042, 2));
  const s2 = 0.42 * Math.exp(-Math.pow((p - 0.34) / 0.068, 2));
  const dip = -0.14 * Math.exp(-Math.pow((p - 0.08) / 0.022, 2));
  return Math.max(0, Math.min(1.0, s1 + s2 + dip));
}

/**
 * Signed ECG waveform sample in [-0.35..1.0] for oscilloscope drawing.
 */
export function ecgWaveformSample(phase) {
  const p = ((phase % 1) + 1) % 1;
  const pWave = 0.14 * Math.exp(-Math.pow((p - 0.12) / 0.032, 2));
  const qDip = -0.18 * Math.exp(-Math.pow((p - 0.21) / 0.012, 2));
  const rSpike = 1.0 * Math.exp(-Math.pow((p - 0.24) / 0.015, 2));
  const sDip = -0.28 * Math.exp(-Math.pow((p - 0.275) / 0.014, 2));
  const tWave = 0.26 * Math.exp(-Math.pow((p - 0.44) / 0.052, 2));
  return pWave + qDip + rSpike + sDip + tWave;
}

/**
 * Asymmetric physiological respiration envelope in [0..1].
 * Inhale (~40% of cycle) rises cleanly; exhale (~60%) eases out gently.
 */
export function respirationEnvelope(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.4) {
    const t = p / 0.4;
    return 0.5 - 0.5 * Math.cos(Math.PI * t);
  }
  const t = (p - 0.4) / 0.6;
  return 0.5 + 0.5 * Math.cos(Math.PI * Math.pow(t, 0.85));
}

export function vitalStateColorHex(hr) {
  if (hr >= 115) return '#ff4e6a';
  if (hr >= 95) return '#ff9b52';
  if (hr <= 62) return '#34f5c5';
  return '#3ce8ff';
}

export function vitalStateLabel(hr, rr) {
  if (hr >= 115 || rr >= 26) return 'Elevated';
  if (hr >= 95 || rr >= 21) return 'Active';
  if (hr <= 64 && rr <= 14) return 'Calm';
  return 'Nominal';
}
