/**
 * Contactless Cardiopulmonary Triage Engine (NEWS2 HR & RR scoring).
 * Evaluates live heart rate (bpm) and respiration rate (rpm) into clinical
 * severity tiers, concise rhythm/respiratory labels, R-R interval (ms),
 * and attending-level summary assessments.
 */

export function scoreHeartRateNews2(hr) {
  if (hr <= 40 || hr >= 131) return 3;
  if (hr >= 111) return 2;
  if (hr <= 50 || (hr >= 91 && hr <= 110)) return 1;
  return 0;
}

export function scoreRespRateNews2(rr) {
  if (rr <= 8 || rr >= 25) return 3;
  if (rr >= 21) return 2;
  if (rr <= 11) return 1;
  return 0;
}

export function evaluatePatient(person) {
  const hr = Math.max(30, Math.min(200, Number(person.heartRate || 72)));
  const rr = Math.max(4, Math.min(50, Number(person.respirationRate || 15)));

  const hrScore = scoreHeartRateNews2(hr);
  const rrScore = scoreRespRateNews2(rr);
  const ewsScore = hrScore + rrScore;
  const rrIntervalMs = Math.round(60000 / hr);

  const flags = [];
  if (hr >= 120) flags.push('Tachycardia');
  else if (hr >= 100) flags.push('Elevated HR');
  else if (hr <= 50) flags.push('Bradycardia');
  else if (hr <= 55) flags.push('Low resting HR');

  if (rr >= 25) flags.push('Tachypnea');
  else if (rr >= 21) flags.push('Elevated RR');
  else if (rr <= 8) flags.push('Bradypnea');
  else if (rr <= 10) flags.push('Slow RR');

  let severity = 'stable';
  if (hr >= 120 || hr <= 50 || rr >= 25 || rr <= 8) {
    severity = 'critical';
  } else if (hr >= 100 || hr <= 55 || rr >= 21 || rr <= 10) {
    severity = 'advisory';
  }

  const primaryFlag = flags.length > 0 ? flags.join(' · ') : 'Normal sinus';

  let assessment =
    'Cardiopulmonary telemetry within normal resting bounds (HR 56–99 bpm, RR 11–20 rpm).';
  if (severity === 'critical') {
    const parts = [];
    if (hr >= 120) parts.push(`marked tachycardia at ${Math.round(hr)} bpm`);
    if (hr <= 50) parts.push(`bradycardia at ${Math.round(hr)} bpm`);
    if (rr >= 25) parts.push(`tachypnea at ${Math.round(rr)} rpm`);
    if (rr <= 8) parts.push(`bradypnea at ${Math.round(rr)} rpm`);
    assessment = `Immediate review recommended: ${parts.join(' and ')} detected via contactless radar (Contactless EWS ${ewsScore}/6).`;
  } else if (severity === 'advisory') {
    assessment = `Borderline physiological trend (${primaryFlag}). Monitor trajectory over the next 60 seconds (Contactless EWS ${ewsScore}/6).`;
  }

  return {
    hr,
    rr,
    hrScore,
    rrScore,
    ewsScore,
    rrIntervalMs,
    severity,
    severityRank: severity === 'critical' ? 0 : severity === 'advisory' ? 1 : 2,
    primaryFlag,
    assessment
  };
}
