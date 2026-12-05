/**
 * Renders the Selected Patient's 90-second Dual HR/RR Trend Graph and
 * the Interactive Contactless Sensing Radar Floor Map.
 */

export function drawTrendChart(canvas, historyPoints) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const w = Math.max(160, Math.round(rect.width));
  const h = Math.max(96, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#0B1219';
  ctx.fillRect(0, 0, w, h);

  const padL = 30;
  const padR = 26;
  const padT = 12;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const mapHrY = (hr) => padT + (1 - Math.max(0, Math.min(1, (hr - 40) / 130))) * plotH;
  const mapRrY = (rr) => padT + (1 - Math.max(0, Math.min(1, (rr - 6) / 30))) * plotH;

  // Shaded normal HR corridor (55-100 bpm)
  const y100 = mapHrY(100);
  const y55 = mapHrY(55);
  ctx.fillStyle = 'rgba(46, 229, 157, 0.065)';
  ctx.fillRect(padL, y100, plotW, y55 - y100);

  // Reference lines (120 tachycardia threshold, 100, 60)
  ctx.font = '500 9.5px "IBM Plex Mono", monospace';
  const ticks = [
    { val: 120, color: 'rgba(255, 82, 102, 0.35)' },
    { val: 100, color: 'rgba(143, 163, 184, 0.14)' },
    { val: 60, color: 'rgba(143, 163, 184, 0.14)' }
  ];
  for (const t of ticks) {
    const y = Math.round(mapHrY(t.val)) + 0.5;
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();

    ctx.fillStyle = t.val === 120 ? 'rgba(255, 118, 134, 0.8)' : 'rgba(143, 163, 184, 0.65)';
    ctx.fillText(String(t.val), 4, y + 3);
  }

  // Right-side RR ticks (12 and 24)
  ctx.fillStyle = 'rgba(88, 196, 255, 0.65)';
  ctx.fillText('24', w - padR + 5, Math.round(mapRrY(24)) + 3);
  ctx.fillText('12', w - padR + 5, Math.round(mapRrY(12)) + 3);

  const pts = historyPoints || [];
  if (pts.length < 2) {
    ctx.fillStyle = 'rgba(143, 163, 184, 0.6)';
    ctx.font = '400 11px "IBM Plex Sans", sans-serif';
    ctx.fillText('Collecting real-time vital trend...', padL + 10, padT + plotH * 0.52);
    ctx.restore();
    return;
  }

  const now = pts[pts.length - 1].ts;
  const windowMs = 90000;
  const mapX = (ts) => padL + Math.max(0, Math.min(1, 1 - (now - ts) / windowMs)) * plotW;

  // Draw Respiration trend (sky blue)
  ctx.strokeStyle = '#58C4FF';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = mapX(p.ts);
    const y = mapRrY(p.rr);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Draw Heart Rate trend (emerald)
  ctx.strokeStyle = '#2EE59D';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = mapX(p.ts);
    const y = mapHrY(p.hr);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Bottom time axis hints
  ctx.fillStyle = 'rgba(143, 163, 184, 0.55)';
  ctx.font = '400 9.5px "IBM Plex Mono", monospace';
  ctx.fillText('-90s', padL, h - 4);
  ctx.fillText('Now', w - padR - 18, h - 4);

  ctx.restore();
}

export function drawRadarMap(canvas, patients, presenters, selectedId) {
  if (!canvas) return [];
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const rect = canvas.getBoundingClientRect();
  const w = Math.max(160, Math.round(rect.width));
  const h = Math.max(130, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#0B1219';
  ctx.fillRect(0, 0, w, h);

  const presenterBandH = 26;
  // Presenter corridor behind desks
  ctx.fillStyle = 'rgba(227, 195, 134, 0.08)';
  ctx.fillRect(0, 0, w, presenterBandH);
  ctx.strokeStyle = 'rgba(227, 195, 134, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, presenterBandH + 0.5);
  ctx.lineTo(w, presenterBandH + 0.5);
  ctx.stroke();

  // Radar range arcs radiating from center sensing array
  const cx = w * 0.5;
  const cy = presenterBandH + 2;
  ctx.strokeStyle = 'rgba(88, 196, 255, 0.13)';
  [0.28, 0.56, 0.85].forEach((frac) => {
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w * 0.55, (h - presenterBandH) * frac), 0.15, Math.PI - 0.15);
    ctx.stroke();
  });

  // Sensing array badge at center desk
  ctx.fillStyle = '#58C4FF';
  ctx.fillRect(cx - 18, presenterBandH - 3, 36, 5);
  ctx.font = '500 9px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(227, 195, 134, 0.72)';
  ctx.fillText('CLINICAL STAFF / DESK ARRAY', 8, 15);

  // Draw presenters in gold corridor
  (presenters || []).forEach((pr) => {
    const px = 14 + Math.max(0, Math.min(1, pr.x)) * (w - 28);
    const py = 7 + Math.max(0, Math.min(1, pr.y)) * (presenterBandH - 13);
    ctx.fillStyle = '#E3C386';
    ctx.beginPath();
    ctx.arc(px, py, 3.8, 0, Math.PI * 2);
    ctx.fill();
  });

  // Draw monitored patients with hit regions
  const hitTargets = [];
  const zoneTop = presenterBandH + 14;
  const zoneH = h - zoneTop - 14;

  (patients || []).forEach((p) => {
    const px = 18 + Math.max(0, Math.min(1, p.x)) * (w - 36);
    const py = zoneTop + Math.max(0, Math.min(1, p.y)) * zoneH;
    const isSel = p.id === selectedId;
    const color =
      p.eval.severity === 'critical'
        ? '#FF5266'
        : p.eval.severity === 'advisory'
          ? '#F5B749'
          : '#2EE59D';

    // Sensing beam from array to patient
    ctx.strokeStyle = isSel ? color : 'rgba(88, 196, 255, 0.16)';
    ctx.lineWidth = isSel ? 1.4 : 0.9;
    ctx.beginPath();
    ctx.moveTo(cx, presenterBandH + 2);
    ctx.lineTo(px, py);
    ctx.stroke();

    if (isSel) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, isSel ? 5.5 : 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#EDF3F8';
    const shortTag = `${p.label.replace(/^Subject\s*/i, 'S').replace(/^(?:Patient|Visitor)\s*/i, 'P')} · ${Math.round(p.eval.hr)}`;
    const tx = Math.min(w - 64, Math.max(6, px + 8));
    const ty = Math.min(h - 6, Math.max(zoneTop + 4, py + 3));
    ctx.fillText(shortTag, tx, ty);

    hitTargets.push({ id: p.id, x: px, y: py, r: 16 });
  });

  ctx.restore();
  return hitTargets;
}
