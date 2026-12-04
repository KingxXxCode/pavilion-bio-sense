/**
 * Local fallback simulation scenarios for standby display (before the Flutter
 * presenter controller sends live MQTT data) and instant local preview testing.
 */
export const STANDBY_SCENARIOS = {
  solo: [
    { id: 'sim-1', label: 'Subject 01', x: 0.24, y: 0.34, heartRate: 72, respirationRate: 14 }
  ],
  duo: [
    { id: 'sim-1', label: 'Subject 01', x: 0.24, y: 0.36, heartRate: 74, respirationRate: 15 },
    { id: 'sim-2', label: 'Subject 02', x: 0.62, y: 0.48, heartRate: 86, respirationRate: 18 }
  ],
  crowd: [
    { id: 'sim-1', label: 'Subject 01', x: 0.19, y: 0.30, heartRate: 71, respirationRate: 14 },
    { id: 'sim-2', label: 'Subject 02', x: 0.48, y: 0.40, heartRate: 84, respirationRate: 17 },
    { id: 'sim-3', label: 'Subject 03', x: 0.78, y: 0.34, heartRate: 98, respirationRate: 21 },
    { id: 'sim-4', label: 'Subject 04', x: 0.36, y: 0.72, heartRate: 66, respirationRate: 13 }
  ],
  elevated: [
    { id: 'sim-1', label: 'Subject 01', x: 0.48, y: 0.36, heartRate: 128, respirationRate: 28 },
    { id: 'sim-2', label: 'Subject 02', x: 0.76, y: 0.56, heartRate: 64, respirationRate: 12 }
  ],
  clear: []
};

export class StandbySimulator {
  constructor() {
    this.enabled = true;
    this.basePeople = STANDBY_SCENARIOS.duo.map((p) => ({ ...p }));
  }

  setScenario(name) {
    const preset = STANDBY_SCENARIOS[name] || STANDBY_SCENARIOS.duo;
    this.basePeople = preset.map((p) => ({ ...p }));
    this.enabled = true;
  }

  sample(elapsed) {
    return this.basePeople.map((p, idx) => ({
      ...p,
      // Subtle organic physiological drift + tiny standing weight shift
      x: p.x + Math.sin(elapsed * 0.28 + idx * 1.9) * 0.018,
      y: p.y + Math.cos(elapsed * 0.22 + idx * 2.3) * 0.014,
      heartRate: Math.round(p.heartRate + Math.sin(elapsed * 0.42 + idx * 1.7) * 2.2),
      respirationRate: Math.round(p.respirationRate + Math.cos(elapsed * 0.27 + idx * 1.1) * 1.1)
    }));
  }
}
