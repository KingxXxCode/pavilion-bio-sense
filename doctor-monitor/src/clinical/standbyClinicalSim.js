/**
 * Clinical Standby Telemetry Generator.
 * Provides 3 realistic resting/advisory patients so the Doctor Console renders
 * live physiological waveforms immediately when opened standalone. Yields
 * instantaneously on the first real packet from the Presenter Controller.
 */
export class StandbyClinicalSim {
  constructor() {
    this.enabled = true;
    this.t = 0;
  }

  sample(dtSec) {
    this.t += dtSec;
    const t = this.t;
    return {
      mode: 'standby',
      presenters: [{ id: 'pres1', label: 'Attending Staff', x: 0.5, y: 0.5 }],
      people: [
        {
          id: 'demo_1',
          label: 'Patient 01',
          x: 0.28 + Math.sin(t * 0.14) * 0.03,
          y: 0.34,
          heartRate: 71 + Math.sin(t * 0.35) * 3.2,
          respirationRate: 14 + Math.cos(t * 0.22) * 1.1,
          confidence: 0.98
        },
        {
          id: 'demo_2',
          label: 'Patient 02',
          x: 0.54 + Math.cos(t * 0.12) * 0.03,
          y: 0.58,
          heartRate: 106 + Math.sin(t * 0.42 + 1.1) * 4.5,
          respirationRate: 21.5 + Math.sin(t * 0.26) * 1.3,
          confidence: 0.96
        },
        {
          id: 'demo_3',
          label: 'Patient 03',
          x: 0.77,
          y: 0.42 + Math.sin(t * 0.16) * 0.03,
          heartRate: 63 + Math.cos(t * 0.28 + 2.2) * 2.4,
          respirationRate: 13 + Math.sin(t * 0.19) * 0.9,
          confidence: 0.97
        }
      ]
    };
  }
}
