'use strict';
// Floating mini orb: mirrors SAHIL's state while the full HUD is hidden.
(() => {
  const api = window.sahil;
  const c = document.getElementById('c');
  const ctx = c.getContext('2d');
  const COLORS = {
    standby: [0, 229, 255], listening: [92, 242, 255], recording: [180, 250, 255], transcribing: [180, 250, 255],
    thinking: [157, 123, 255], speaking: [61, 255, 168], error: [255, 77, 109], offline: [93, 143, 176],
  };
  let mode = 'standby';
  let level = 0;
  let smooth = 0;
  let col = COLORS.standby.slice();
  let a = 0, b = 0;
  const rgba = (k, al) => `rgba(${k[0] | 0},${k[1] | 0},${k[2] | 0},${al})`;

  function frame(t) {
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    if (c.width !== r.width * dpr) { c.width = r.width * dpr; c.height = r.height * dpr; }
    const w = c.width, h = c.height, x = w / 2, y = h / 2, R = Math.min(w, h) / 2 * 0.94;
    const target = COLORS[mode] || COLORS.standby;
    for (let i = 0; i < 3; i++) col[i] += (target[i] - col[i]) * 0.08;
    smooth += (level - smooth) * (level > smooth ? 0.4 : 0.08);
    const e = mode === 'thinking' ? 2.2 : mode === 'standby' ? 0.5 : 1.1;
    a += 0.004 * e; b -= 0.009 * e;
    ctx.clearRect(0, 0, w, h);

    // dark backing disc so it reads on any wallpaper
    const bg = ctx.createRadialGradient(x, y, 0, x, y, R);
    bg.addColorStop(0, 'rgba(4,20,48,0.92)'); bg.addColorStop(0.85, 'rgba(1,6,16,0.88)'); bg.addColorStop(1, 'rgba(1,6,16,0)');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();

    const ring = (rad, a0, a1, lw, al, blur = 0) => {
      ctx.beginPath(); ctx.arc(x, y, rad, a0, a1); ctx.lineWidth = lw * dpr; ctx.strokeStyle = rgba(col, al);
      ctx.shadowBlur = blur * dpr; ctx.shadowColor = rgba(col, 1); ctx.stroke(); ctx.shadowBlur = 0;
    };
    for (let i = 0; i < 60; i++) {
      const an = a + (i / 60) * Math.PI * 2;
      ctx.strokeStyle = rgba(col, i % 5 ? 0.25 : 0.7); ctx.lineWidth = dpr;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * R * 0.86, y + Math.sin(an) * R * 0.86); ctx.lineTo(x + Math.cos(an) * R * 0.93, y + Math.sin(an) * R * 0.93); ctx.stroke();
    }
    ring(R * 0.78, b, b + 1.6, 3, 0.9, 10);
    ring(R * 0.78, b + Math.PI, b + Math.PI + 1.1, 3, 0.7, 10);
    ring(R * 0.68, -a * 2, -a * 2 + 4.4, 1.2, 0.5);
    // voice spikes
    for (let i = 0; i < 48; i++) {
      const an = (i / 48) * Math.PI * 2;
      const v = smooth * (0.5 + 0.5 * Math.sin(t * 0.012 + i * 0.9));
      const r0 = R * 0.5, r1 = r0 + R * (0.02 + v * 0.14);
      ctx.strokeStyle = rgba(col, 0.4 + v * 0.6); ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0); ctx.lineTo(x + Math.cos(an) * r1, y + Math.sin(an) * r1); ctx.stroke();
    }
    const p = 1 + Math.sin(t * 0.003) * 0.03 + smooth * 0.2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.45 * p);
    g.addColorStop(0, rgba([255, 255, 255], 0.55)); g.addColorStop(0.35, rgba(col, 0.35)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.45 * p, 0, Math.PI * 2); ctx.fill();
    ring(R * 0.46 * p, 0, Math.PI * 2, 2, 0.9, 14);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  api.onUiState((s) => {
    if (s.mode) mode = s.mode;
    if (typeof s.level === 'number') level = s.level;
    if (s.label) document.getElementById('label').textContent = s.label;
    if (typeof s.text === 'string') document.getElementById('text').textContent = s.text;
  });
  document.getElementById('expand').addEventListener('click', () => api.closeMini());
  api.requestUiState();
})();
