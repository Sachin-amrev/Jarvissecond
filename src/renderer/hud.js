'use strict';
// Animated HUD visuals: background grid/particles, the AI core, voice waveform
// and the mini radar. Pure canvas, driven by one requestAnimationFrame loop.
window.HUD = (() => {
  const PALETTE = {
    standby: { main: [0, 229, 255], accent: [30, 143, 255], energy: 0.35, glow: 0.55 },
    listening: { main: [0, 229, 255], accent: [92, 242, 255], energy: 0.7, glow: 0.9 },
    recording: { main: [120, 245, 255], accent: [255, 255, 255], energy: 1.0, glow: 1.0 },
    thinking: { main: [157, 123, 255], accent: [0, 229, 255], energy: 1.6, glow: 0.95 },
    speaking: { main: [0, 229, 255], accent: [61, 255, 168], energy: 0.9, glow: 1.0 },
    error: { main: [255, 77, 109], accent: [255, 179, 71], energy: 0.6, glow: 0.9 },
    offline: { main: [93, 143, 176], accent: [60, 90, 120], energy: 0.15, glow: 0.3 },
  };

  let state = 'standby';
  let level = 0; // 0..1 audio level (mic or speech)
  let smooth = 0;
  let getFreq = null; // () => Uint8Array
  let colorNow = PALETTE.standby.main.slice();
  let accentNow = PALETTE.standby.accent.slice();
  let energy = 0.35;
  let glow = 0.55;
  const rot = { a: 0, b: 0, c: 0, d: 0, sweep: 0 };
  const waveHist = new Array(96).fill(0);

  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const lerp = (a, b, t) => a + (b - a) * t;

  function fit(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w, h, dpr };
  }

  // ---------- background ----------
  const bg = document.getElementById('bg');
  const bgx = bg.getContext('2d');
  const particles = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), v: 0.0002 + Math.random() * 0.0006 }));
  const glyphs = '0123456789ABCDEF';
  const streams = Array.from({ length: 14 }, (_, i) => ({ x: i < 7 ? 0.01 + i * 0.012 : 0.9 + (i - 7) * 0.012, y: Math.random(), s: 0.001 + Math.random() * 0.002, txt: '' }));

  function drawBackground(t) {
    const { w, h, dpr } = fit(bg);
    bgx.clearRect(0, 0, w, h);

    // perspective floor grid
    const horizon = h * 0.62;
    bgx.strokeStyle = rgba([0, 229, 255], 0.07);
    bgx.lineWidth = 1 * dpr;
    const off = (t * 0.00004) % 1;
    for (let i = 0; i < 18; i++) {
      const p = (i + off) / 18;
      const y = horizon + Math.pow(p, 2.2) * (h - horizon);
      bgx.globalAlpha = p;
      bgx.beginPath(); bgx.moveTo(0, y); bgx.lineTo(w, y); bgx.stroke();
    }
    bgx.globalAlpha = 1;
    for (let i = -24; i <= 24; i++) {
      bgx.beginPath();
      bgx.moveTo(w / 2 + i * w * 0.012, horizon);
      bgx.lineTo(w / 2 + i * w * 0.12, h);
      bgx.stroke();
    }

    // faint concentric HUD rings in the background
    bgx.strokeStyle = rgba([0, 229, 255], 0.035);
    for (let r = 1; r <= 4; r++) {
      bgx.beginPath(); bgx.arc(w / 2, h * 0.46, Math.min(w, h) * (0.22 + r * 0.12), 0, Math.PI * 2); bgx.stroke();
    }

    // particles
    for (const p of particles) {
      p.y -= p.v * (1 + energy);
      if (p.y < 0) { p.y = 1; p.x = Math.random(); }
      const s = (0.6 + p.z * 1.6) * dpr;
      bgx.fillStyle = rgba([0, 229, 255], 0.15 + p.z * 0.45);
      bgx.fillRect(p.x * w, p.y * h, s, s);
    }

    // hex data streams at the edges
    bgx.font = `${10 * dpr}px Menlo, monospace`;
    for (const s of streams) {
      s.y += s.s;
      if (s.y > 1.1) { s.y = -0.2; }
      if (Math.random() < 0.08) s.txt = Array.from({ length: 12 }, () => glyphs[(Math.random() * 16) | 0]).join('');
      for (let k = 0; k < s.txt.length; k++) {
        bgx.fillStyle = rgba([0, 229, 255], 0.03 + (k / s.txt.length) * 0.12);
        bgx.fillText(s.txt[k], s.x * w, (s.y * h) + k * 12 * dpr);
      }
    }
  }

  // ---------- core ----------
  const core = document.getElementById('core');
  const cx2 = core.getContext('2d');

  function arc(ctx, x, y, r, a0, a1, width, color, blur = 0) {
    ctx.beginPath();
    ctx.arc(x, y, r, a0, a1);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.shadowBlur = blur;
    ctx.shadowColor = color;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawCore(t, dt) {
    const { w, h, dpr } = fit(core);
    const ctx = cx2;
    ctx.clearRect(0, 0, w, h);
    const x = w / 2, y = h / 2;
    const R = Math.min(w, h) / 2 * 0.96;
    const c = colorNow, a = accentNow;
    const e = energy;
    const sp = dt * 0.001;

    rot.a += sp * 0.12 * (0.5 + e);
    rot.b -= sp * 0.25 * (0.5 + e);
    rot.c += sp * 0.6 * (0.4 + e);
    rot.d -= sp * 1.1 * (0.3 + e);
    rot.sweep += sp * 1.4 * (0.5 + e);

    // outer tick ring
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.a);
    for (let i = 0; i < 144; i++) {
      const ang = (i / 144) * Math.PI * 2;
      const long = i % 12 === 0;
      const r1 = R * (long ? 0.9 : 0.93), r2 = R * 0.965;
      ctx.strokeStyle = rgba(c, long ? 0.8 * glow : 0.3 * glow);
      ctx.lineWidth = (long ? 2 : 1) * dpr;
      ctx.beginPath(); ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1); ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2); ctx.stroke();
    }
    ctx.restore();

    // segmented ring
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.b);
    for (let i = 0; i < 24; i++) {
      const a0 = (i / 24) * Math.PI * 2;
      if (i % 6 === 5) continue;
      arc(ctx, 0, 0, R * 0.84, a0, a0 + (Math.PI * 2) / 24 * 0.78, 6 * dpr, rgba(c, 0.32 * glow));
    }
    ctx.restore();

    // big partial arcs
    ctx.save(); ctx.translate(x, y);
    ctx.rotate(rot.c);
    arc(ctx, 0, 0, R * 0.76, 0, Math.PI * 0.55, 3 * dpr, rgba(c, 0.9 * glow), 14 * dpr);
    arc(ctx, 0, 0, R * 0.76, Math.PI, Math.PI * 1.35, 3 * dpr, rgba(a, 0.8 * glow), 14 * dpr);
    ctx.rotate(rot.d - rot.c);
    arc(ctx, 0, 0, R * 0.69, Math.PI * 0.2, Math.PI * 0.9, 1.5 * dpr, rgba(c, 0.7 * glow), 8 * dpr);
    arc(ctx, 0, 0, R * 0.69, Math.PI * 1.3, Math.PI * 1.75, 1.5 * dpr, rgba(c, 0.7 * glow), 8 * dpr);
    ctx.restore();

    // dashed ring
    ctx.save(); ctx.translate(x, y); ctx.rotate(-rot.a * 2);
    ctx.setLineDash([4 * dpr, 8 * dpr]);
    arc(ctx, 0, 0, R * 0.63, 0, Math.PI * 2, 1 * dpr, rgba(c, 0.45 * glow));
    ctx.setLineDash([]);
    ctx.restore();

    // radar sweep
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.sweep);
    const grad = ctx.createConicGradient(0, 0, 0);
    grad.addColorStop(0, rgba(c, 0.35 * glow));
    grad.addColorStop(0.12, rgba(c, 0));
    grad.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // audio-reactive spikes
    const freq = getFreq ? getFreq() : null;
    const bars = 96;
    ctx.save(); ctx.translate(x, y);
    for (let i = 0; i < bars; i++) {
      const ang = (i / bars) * Math.PI * 2 - Math.PI / 2;
      let v;
      if (freq && freq.length) {
        const idx = Math.floor(((i < bars / 2 ? i : bars - i) / (bars / 2)) * freq.length * 0.45);
        v = (freq[idx] || 0) / 255;
      } else {
        v = smooth * (0.5 + 0.5 * Math.sin(t * 0.008 + i * 0.7) * Math.sin(t * 0.003 + i * 0.23));
      }
      const base = R * 0.44;
      const len = R * (0.012 + Math.max(0, v) * 0.13 * (0.4 + smooth));
      ctx.strokeStyle = rgba(c, 0.35 + Math.min(0.6, v));
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * base, Math.sin(ang) * base);
      ctx.lineTo(Math.cos(ang) * (base + len), Math.sin(ang) * (base + len));
      ctx.stroke();
    }
    ctx.restore();

    // inner rings + reactor core
    const pulse = 1 + Math.sin(t * 0.003 * (1 + e)) * 0.03 + smooth * 0.22;
    arc(ctx, x, y, R * 0.4 * pulse, 0, Math.PI * 2, 2 * dpr, rgba(c, 0.9 * glow), 20 * dpr);
    arc(ctx, x, y, R * 0.34 * pulse, 0, Math.PI * 2, 1 * dpr, rgba(a, 0.5 * glow), 0);
    const rg = ctx.createRadialGradient(x, y, 0, x, y, R * 0.36 * pulse);
    rg.addColorStop(0, rgba([255, 255, 255], 0.85 * glow));
    rg.addColorStop(0.25, rgba(c, 0.55 * glow));
    rg.addColorStop(0.7, rgba(c, 0.12 * glow));
    rg.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(x, y, R * 0.36 * pulse, 0, Math.PI * 2); ctx.fill();

    // crosshair marks
    ctx.strokeStyle = rgba(c, 0.5 * glow);
    ctx.lineWidth = 1 * dpr;
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * R * 0.98, y + Math.sin(ang) * R * 0.98);
      ctx.lineTo(x + Math.cos(ang) * R * 0.88, y + Math.sin(ang) * R * 0.88);
      ctx.stroke();
    }
  }

  // ---------- waveform ----------
  const wave = document.getElementById('wave');
  const wx = wave.getContext('2d');
  function drawWave() {
    const { w, h, dpr } = fit(wave);
    wx.clearRect(0, 0, w, h);
    waveHist.push(smooth);
    waveHist.shift();
    const n = waveHist.length;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = waveHist[i];
      const bh = Math.max(1.5 * dpr, v * h * 0.95);
      wx.fillStyle = rgba(colorNow, 0.25 + v * 0.75);
      wx.fillRect(i * bw + bw * 0.2, (h - bh) / 2, bw * 0.6, bh);
    }
  }

  // ---------- mini radar ----------
  const radar = document.getElementById('radar');
  const rx = radar.getContext('2d');
  const blips = Array.from({ length: 7 }, () => ({ a: Math.random() * Math.PI * 2, r: 0.2 + Math.random() * 0.75 }));
  function drawRadar(t) {
    const { w, h, dpr } = fit(radar);
    rx.clearRect(0, 0, w, h);
    const x = w * 0.18, y = h / 2, R = h * 0.46;
    for (let i = 1; i <= 3; i++) { rx.strokeStyle = rgba([0, 229, 255], 0.2); rx.lineWidth = dpr; rx.beginPath(); rx.arc(x, y, (R * i) / 3, 0, Math.PI * 2); rx.stroke(); }
    const sweep = (t * 0.002) % (Math.PI * 2);
    rx.save(); rx.translate(x, y); rx.rotate(sweep);
    const g = rx.createConicGradient(0, 0, 0);
    g.addColorStop(0, 'rgba(0,229,255,0.5)'); g.addColorStop(0.15, 'rgba(0,229,255,0)'); g.addColorStop(1, 'rgba(0,229,255,0)');
    rx.fillStyle = g; rx.beginPath(); rx.arc(0, 0, R, 0, Math.PI * 2); rx.fill(); rx.restore();
    for (const b of blips) {
      const diff = (sweep - b.a + Math.PI * 4) % (Math.PI * 2);
      const alpha = Math.max(0, 1 - diff / 2.5);
      rx.fillStyle = `rgba(0,229,255,${alpha})`;
      rx.beginPath(); rx.arc(x + Math.cos(b.a) * R * b.r, y + Math.sin(b.a) * R * b.r, 2.2 * dpr, 0, Math.PI * 2); rx.fill();
    }
    // bar meters on the right side
    const bars = 18;
    for (let i = 0; i < bars; i++) {
      const v = 0.25 + 0.75 * Math.abs(Math.sin(t * 0.0015 + i * 0.6) * Math.cos(t * 0.0007 + i));
      const bx = w * 0.4 + i * (w * 0.58 / bars);
      const bh = v * h * 0.8;
      rx.fillStyle = `rgba(0,229,255,${0.2 + v * 0.5})`;
      rx.fillRect(bx, h - bh - h * 0.1, (w * 0.58 / bars) * 0.6, bh);
    }
  }


  // =====================================================================
  //  THEME VARIANTS
  // =====================================================================
  let theme = 'nexus';
  const TAU = Math.PI * 2;
  const THEME_BASE = { sentinel: [79, 180, 255], circuit: [47, 128, 255], reactor: [127, 233, 255], workshop: [90, 200, 255] };

  function sector(ctx, x, y, r0, r1, a0, a1) {
    ctx.beginPath();
    ctx.arc(x, y, r1, a0, a1);
    ctx.arc(x, y, r0, a1, a0, true);
    ctx.closePath();
  }

  // ---------- SENTINEL: radar scope ----------
  const scopeBlips = Array.from({ length: 12 }, () => ({ a: Math.random() * TAU, r: 0.18 + Math.random() * 0.74, s: 0.7 + Math.random() }));
  function drawCoreRadar(t, dt) {
    const { w, h, dpr } = fit(core);
    const ctx = cx2;
    ctx.clearRect(0, 0, w, h);
    const x = w / 2, y = h / 2, R = Math.min(w, h) / 2 * 0.96, RS = R * 0.86;
    const c = colorNow;
    const sp = dt * 0.001;
    rot.sweep += sp * (0.8 + energy * 0.9);
    rot.a += sp * 0.05 * (0.5 + energy);

    const bgG = ctx.createRadialGradient(x, y, 0, x, y, RS);
    bgG.addColorStop(0, rgba(c, 0.14));
    bgG.addColorStop(1, rgba(c, 0.03));
    ctx.fillStyle = bgG;
    ctx.beginPath(); ctx.arc(x, y, RS, 0, TAU); ctx.fill();

    // grid + sweep, clipped to the scope
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, RS, 0, TAU); ctx.clip();
    ctx.strokeStyle = rgba(c, 0.08);
    ctx.lineWidth = dpr;
    const step = RS / 8;
    for (let k = -8; k <= 8; k++) {
      ctx.beginPath(); ctx.moveTo(x + k * step, y - RS); ctx.lineTo(x + k * step, y + RS); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - RS, y + k * step); ctx.lineTo(x + RS, y + k * step); ctx.stroke();
    }
    ctx.translate(x, y);
    ctx.rotate(rot.sweep);
    const g = ctx.createConicGradient(-1.0, 0, 0);
    g.addColorStop(0, rgba(c, 0));
    g.addColorStop(0.155, rgba(c, 0.55 * glow));
    g.addColorStop(0.1595, rgba(c, 0));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, RS, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba([220, 245, 255], 0.9);
    ctx.lineWidth = 2 * dpr;
    ctx.shadowBlur = 16 * dpr; ctx.shadowColor = rgba(c, 1);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(RS, 0); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();

    // range rings and crosshair
    for (let k = 1; k <= 4; k++) {
      if (k % 2) ctx.setLineDash([5 * dpr, 6 * dpr]);
      arc(ctx, x, y, (RS * k) / 4, 0, TAU, 1.2 * dpr, rgba(c, 0.45 * glow));
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = rgba(c, 0.55 * glow);
    ctx.lineWidth = dpr;
    ctx.beginPath(); ctx.moveTo(x - R, y); ctx.lineTo(x + R, y); ctx.moveTo(x, y - R); ctx.lineTo(x, y + R); ctx.stroke();
    ctx.strokeStyle = rgba(c, 0.15);
    ctx.beginPath(); ctx.moveTo(x - RS * 0.7, y - RS * 0.7); ctx.lineTo(x + RS * 0.7, y + RS * 0.7); ctx.moveTo(x + RS * 0.7, y - RS * 0.7); ctx.lineTo(x - RS * 0.7, y + RS * 0.7); ctx.stroke();

    // bezel: ticks + segmented band
    arc(ctx, x, y, R * 0.885, 0, TAU, 2 * dpr, rgba(c, 0.8 * glow), 10 * dpr);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.a);
    for (let i = 0; i < 180; i++) {
      const ang = (i / 180) * TAU;
      const big = i % 15 === 0;
      ctx.strokeStyle = rgba(c, big ? 0.9 : 0.35);
      ctx.lineWidth = (big ? 2 : 1) * dpr;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * R * 0.905, Math.sin(ang) * R * 0.905);
      ctx.lineTo(Math.cos(ang) * R * (big ? 0.955 : 0.93), Math.sin(ang) * R * (big ? 0.955 : 0.93));
      ctx.stroke();
    }
    for (let i = 0; i < 48; i++) {
      if (i % 4 === 3) continue;
      const a0 = (i / 48) * TAU;
      arc(ctx, 0, 0, R * 0.985, a0, a0 + TAU / 48 * 0.7, 4 * dpr, rgba(c, (i % 3 ? 0.25 : 0.6) * glow));
    }
    ctx.restore();

    // blips light up as the sweep passes
    const sw = ((rot.sweep % TAU) + TAU) % TAU;
    const pts = [];
    for (const b of scopeBlips) {
      const diff = ((sw - b.a) % TAU + TAU) % TAU;
      const lit = Math.max(0.18, 1 - diff / 3.2);
      const bx = x + Math.cos(b.a) * b.r * RS, by = y + Math.sin(b.a) * b.r * RS;
      pts.push([bx, by]);
      ctx.fillStyle = rgba([210, 240, 255], lit);
      ctx.shadowBlur = 18 * dpr * lit; ctx.shadowColor = rgba(c, 1);
      ctx.beginPath(); ctx.arc(bx, by, (2 + lit * 3 * b.s) * dpr, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      arc(ctx, bx, by, (6 + lit * 6) * dpr, 0, TAU, dpr, rgba(c, 0.35 * lit));
    }
    ctx.strokeStyle = rgba(c, 0.18);
    ctx.lineWidth = dpr;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();

    // center: reacts to voice
    const pr = R * (0.06 + smooth * 0.16);
    arc(ctx, x, y, pr, 0, TAU, 2 * dpr, rgba(c, 0.9), 14 * dpr);
    arc(ctx, x, y, pr * 1.8, 0, TAU, dpr, rgba(c, 0.35));
    ctx.fillStyle = '#eaf8ff';
    ctx.shadowBlur = 20 * dpr; ctx.shadowColor = rgba(c, 1);
    ctx.beginPath(); ctx.arc(x, y, 4 * dpr, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
  }

  // ---------- REACTOR: green rings + gold core ----------
  function drawCoreReactor(t, dt) {
    const { w, h, dpr } = fit(core);
    const ctx = cx2;
    ctx.clearRect(0, 0, w, h);
    const x = w / 2, y = h / 2, R = Math.min(w, h) / 2 * 0.98;
    const err = state === 'error';
    const G = err ? [255, 77, 109] : state === 'thinking' ? [120, 255, 220] : [70, 255, 170];
    const B = [140, 225, 255];
    const sp = dt * 0.001;
    rot.a += sp * 0.08 * (0.5 + energy);
    rot.b -= sp * 0.3 * (0.5 + energy);
    rot.c += sp * 0.9 * (0.4 + energy);
    rot.d -= sp * 1.6 * (0.3 + energy);

    // outer thin rings + rotating arcs
    arc(ctx, x, y, R * 0.97, 0, TAU, dpr, rgba(B, 0.45));
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.a);
    arc(ctx, 0, 0, R * 0.995, 0.3, 1.3, 2 * dpr, rgba(B, 0.8), 8 * dpr);
    arc(ctx, 0, 0, R * 0.995, 3.4, 4.0, 2 * dpr, rgba(B, 0.8), 8 * dpr);
    ctx.restore();

    // command band (buttons sit on this)
    const segs = 22;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU + 0.02, a1 = ((i + 1) / segs) * TAU - 0.02;
      sector(ctx, x, y, R * 0.79, R * 0.92, a0, a1);
      ctx.fillStyle = 'rgba(8, 34, 120, 0.55)';
      ctx.fill();
      ctx.strokeStyle = rgba(B, 0.55);
      ctx.lineWidth = dpr;
      ctx.stroke();
    }
    arc(ctx, x, y, R * 0.76, 0, TAU, 1.5 * dpr, rgba(B, 0.6));

    // tick ring
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.b);
    for (let i = 0; i < 90; i++) {
      const ang = (i / 90) * TAU;
      ctx.strokeStyle = rgba([255, 255, 255], i % 5 ? 0.35 : 0.85);
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.moveTo(Math.cos(ang) * R * 0.7, Math.sin(ang) * R * 0.7); ctx.lineTo(Math.cos(ang) * R * 0.735, Math.sin(ang) * R * 0.735); ctx.stroke();
    }
    ctx.restore();

    // green energy rings
    ctx.save(); ctx.translate(x, y);
    ctx.rotate(rot.c);
    arc(ctx, 0, 0, R * 0.64, 0, TAU, 16 * dpr, rgba(G, 0.25 * glow));
    ctx.setLineDash([28 * dpr, 10 * dpr]);
    arc(ctx, 0, 0, R * 0.64, 0, TAU, 16 * dpr, rgba(G, 0.9 * glow), 26 * dpr);
    ctx.setLineDash([]);
    ctx.rotate(rot.d - rot.c);
    ctx.setLineDash([10 * dpr, 6 * dpr]);
    arc(ctx, 0, 0, R * 0.57, 0, TAU, 5 * dpr, rgba([235, 255, 245], 0.9 * glow));
    ctx.setLineDash([]);
    arc(ctx, 0, 0, R * 0.53, 0.4, 2.2, 4 * dpr, rgba(G, 0.9), 14 * dpr);
    arc(ctx, 0, 0, R * 0.53, 3.5, 5.3, 4 * dpr, rgba(G, 0.9), 14 * dpr);
    ctx.restore();
    arc(ctx, x, y, R * 0.48, 0, TAU, 7 * dpr, rgba([240, 255, 250], 0.85 * glow), 20 * dpr);

    // gold core
    const pulse = 1 + Math.sin(t * 0.004 * (1 + energy)) * 0.025 + smooth * 0.18;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, R * 0.44 * pulse);
    rg.addColorStop(0, err ? '#ffe0e6' : '#fff7cc');
    rg.addColorStop(0.22, err ? '#ff8095' : '#ffd23f');
    rg.addColorStop(0.55, err ? '#d0304a' : '#ff9a12');
    rg.addColorStop(0.8, err ? 'rgba(160,20,40,0.5)' : 'rgba(255,150,20,0.45)');
    rg.addColorStop(1, 'rgba(255,150,20,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(x, y, R * 0.44 * pulse, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(-rot.c * 0.7);
    for (let k = 1; k <= 5; k++) {
      ctx.setLineDash([(6 + k * 3) * dpr, 4 * dpr]);
      arc(ctx, 0, 0, R * (0.08 + k * 0.06) * pulse, 0, TAU, 1.2 * dpr, rgba([255, 240, 190], 0.55));
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ---------- CIRCUIT: white arc core ----------
  function drawCoreArc(t, dt) {
    const { w, h, dpr } = fit(core);
    const ctx = cx2;
    ctx.clearRect(0, 0, w, h);
    const x = w / 2, y = h / 2, R = Math.min(w, h) / 2 * 0.95;
    const B = state === 'error' ? [255, 77, 109] : state === 'thinking' ? [140, 110, 255] : [40, 125, 255];
    const sp = dt * 0.001;
    rot.a += sp * 0.15 * (0.5 + energy);
    rot.b -= sp * 0.25 * (0.5 + energy);

    arc(ctx, x, y, R * 0.98, 0, TAU, 3 * dpr, rgba(B, 0.9), 16 * dpr);
    arc(ctx, x, y, R * 0.87, 0, TAU, 20 * dpr, rgba(B, 0.9 * glow), 34 * dpr);
    arc(ctx, x, y, R * 0.87, 0, TAU, 6 * dpr, rgba([150, 200, 255], 0.5 * glow));
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(x, y, R * 0.8, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.a);
    ctx.setLineDash([3 * dpr, 7 * dpr]);
    arc(ctx, 0, 0, R * 0.76, 0, TAU, 3 * dpr, rgba(B, 0.7));
    ctx.setLineDash([]);
    ctx.restore();
    arc(ctx, x, y, R * 0.7, 0, TAU, 4 * dpr, rgba(B, 0.85), 14 * dpr);

    // coils
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.b);
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * TAU + 0.05, a1 = ((i + 1) / 10) * TAU - 0.05;
      sector(ctx, 0, 0, R * 0.47, R * 0.64, a0, a1);
      ctx.fillStyle = rgba(B, 0.22 + smooth * 0.3);
      ctx.fill();
      ctx.strokeStyle = rgba([170, 210, 255], 0.85);
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    }
    ctx.restore();

    // white core
    const pulse = 1 + Math.sin(t * 0.003 * (1 + energy)) * 0.03 + smooth * 0.2;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, R * 0.44 * pulse);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.45, 'rgba(225,238,255,0.98)');
    rg.addColorStop(0.75, rgba(B, 0.55));
    rg.addColorStop(1, rgba(B, 0));
    ctx.fillStyle = rg;
    ctx.shadowBlur = 40 * dpr; ctx.shadowColor = rgba([180, 210, 255], 1);
    ctx.beginPath(); ctx.arc(x, y, R * 0.44 * pulse, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    arc(ctx, x, y, R * 0.36 * pulse, 0, TAU, 2 * dpr, 'rgba(150,190,255,0.8)');
    arc(ctx, x, y, R * 0.2 * pulse, 0, TAU, 1.5 * dpr, 'rgba(160,200,255,0.6)');
  }

  // ---------- backgrounds ----------
  const dataRows = Array.from({ length: 46 }, () => ({
    y: Math.random(), v: (Math.random() - 0.5) * 0.00003,
    segs: Array.from({ length: 4 + ((Math.random() * 6) | 0) }, () => [Math.random(), 0.004 + Math.random() * 0.05]),
  }));
  function drawBgSentinel(t) {
    const { w, h, dpr } = fit(bg);
    bgx.clearRect(0, 0, w, h);
    for (const r of dataRows) {
      for (const [sx, sl] of r.segs) {
        const xx = ((sx + t * r.v) % 1 + 1) % 1;
        bgx.fillStyle = rgba([79, 180, 255], 0.05 + sl * 1.6);
        bgx.fillRect(xx * w, r.y * h, sl * w, 1.5 * dpr);
      }
    }
    for (const p of particles) {
      p.y -= p.v * 0.5;
      if (p.y < 0) { p.y = 1; p.x = Math.random(); }
      bgx.fillStyle = rgba([79, 180, 255], 0.1 + p.z * 0.35);
      bgx.fillRect(p.x * w, p.y * h, (0.6 + p.z) * dpr, (0.6 + p.z) * dpr);
    }
    bgx.strokeStyle = rgba([79, 180, 255], 0.06);
    bgx.lineWidth = dpr;
    for (let r = 1; r <= 3; r++) { bgx.beginPath(); bgx.arc(w / 2, h * 0.46, Math.min(w, h) * (0.3 + r * 0.1), 0, TAU); bgx.stroke(); }
  }

  const streaks = Array.from({ length: 18 }, () => ({ x: Math.random(), y: Math.random(), l: 0.1 + Math.random() * 0.25, v: 0.00004 + Math.random() * 0.0001, a: 0.08 + Math.random() * 0.25 }));
  function drawBgReactor(t) {
    const { w, h, dpr } = fit(bg);
    bgx.clearRect(0, 0, w, h);
    // dot matrix with a travelling wave
    const sp = 26 * dpr;
    for (let gx = sp / 2; gx < w; gx += sp) {
      for (let gy = sp / 2; gy < h; gy += sp) {
        const v = Math.sin(gx * 0.004 + gy * 0.002 - t * 0.0012) * 0.5 + 0.5;
        if (v < 0.55) continue;
        bgx.fillStyle = `rgba(150,215,255,${(v - 0.55) * 0.6})`;
        bgx.fillRect(gx, gy, 2.2 * dpr, 2.2 * dpr);
      }
    }
    // diagonal light streaks
    bgx.lineWidth = 2 * dpr;
    for (const s of streaks) {
      s.x += s.v; s.y -= s.v * 0.35;
      if (s.x > 1.2) { s.x = -0.3; s.y = Math.random() * 1.2; }
      const x0 = s.x * w, y0 = s.y * h, x1 = x0 + s.l * w, y1 = y0 - s.l * w * 0.35;
      const g = bgx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(140,230,255,0)');
      g.addColorStop(0.7, `rgba(160,235,255,${s.a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      bgx.strokeStyle = g;
      bgx.setLineDash([10 * dpr, 6 * dpr]);
      bgx.beginPath(); bgx.moveTo(x0, y0); bgx.lineTo(x1, y1); bgx.stroke();
    }
    bgx.setLineDash([]);
    // big frame arcs in the lower corners
    bgx.strokeStyle = 'rgba(150,225,255,0.35)';
    bgx.lineWidth = 3 * dpr;
    bgx.beginPath(); bgx.arc(-w * 0.05, h * 1.25, h * 0.75, -1.2, -0.25); bgx.stroke();
    bgx.beginPath(); bgx.arc(w * 1.05, h * 1.25, h * 0.75, Math.PI + 0.25, Math.PI + 1.2); bgx.stroke();
  }

  // circuit traces generated once
  const traces = Array.from({ length: 42 }, () => {
    const pts = [[Math.random(), Math.random()]];
    for (let k = 0; k < 3; k++) {
      const [px, py] = pts[pts.length - 1];
      const len = 0.04 + Math.random() * 0.12;
      const dir = (Math.random() * 4) | 0;
      if (dir === 0) pts.push([px + len, py]);
      else if (dir === 1) pts.push([px, py + len]);
      else if (dir === 2) pts.push([px + len * 0.7, py + len * 0.7]);
      else pts.push([px + len * 0.7, py - len * 0.7]);
    }
    return { pts, v: 0.00008 + Math.random() * 0.0002, o: Math.random() };
  });
  function drawBgCircuit(t) {
    const { w, h, dpr } = fit(bg);
    bgx.clearRect(0, 0, w, h);
    bgx.lineWidth = 1.2 * dpr;
    for (const tr of traces) {
      bgx.strokeStyle = 'rgba(40,110,255,0.16)';
      bgx.beginPath();
      tr.pts.forEach(([px, py], i) => (i ? bgx.lineTo(px * w, py * h) : bgx.moveTo(px * w, py * h)));
      bgx.stroke();
      const [ex, ey] = tr.pts[tr.pts.length - 1];
      bgx.fillStyle = 'rgba(40,110,255,0.35)';
      bgx.beginPath(); bgx.arc(ex * w, ey * h, 2.5 * dpr, 0, TAU); bgx.fill();
      // travelling pulse
      const f = (tr.o + t * tr.v) % 1;
      const seg = Math.min(tr.pts.length - 2, Math.floor(f * (tr.pts.length - 1)));
      const lf = f * (tr.pts.length - 1) - seg;
      const [ax, ay] = tr.pts[seg], [bx2, by2] = tr.pts[seg + 1];
      bgx.fillStyle = 'rgba(120,180,255,0.8)';
      bgx.shadowBlur = 10 * dpr; bgx.shadowColor = '#2f80ff';
      bgx.beginPath(); bgx.arc((ax + (bx2 - ax) * lf) * w, (ay + (by2 - ay) * lf) * h, 1.8 * dpr, 0, TAU); bgx.fill();
      bgx.shadowBlur = 0;
    }
  }

  // ---------- world map (SENTINEL side panel) ----------
  const LAND = [
    [0.19, 0.33, 0.11, 0.14], [0.27, 0.2, 0.08, 0.07], [0.37, 0.12, 0.04, 0.05], [0.25, 0.48, 0.04, 0.06],
    [0.31, 0.68, 0.06, 0.16], [0.5, 0.27, 0.05, 0.07], [0.53, 0.56, 0.075, 0.15], [0.6, 0.42, 0.04, 0.05],
    [0.69, 0.29, 0.15, 0.13], [0.67, 0.47, 0.03, 0.07], [0.77, 0.46, 0.05, 0.06], [0.84, 0.73, 0.06, 0.06], [0.83, 0.33, 0.03, 0.06],
  ];
  const CITIES = [[0.22, 0.36], [0.5, 0.26], [0.67, 0.47], [0.79, 0.35], [0.32, 0.7], [0.84, 0.72], [0.54, 0.5]];
  const worldCanvas = document.getElementById('worldmap');
  const wmx = worldCanvas ? worldCanvas.getContext('2d') : null;
  function drawWorld(t) {
    if (!wmx) return;
    const { w, h, dpr } = fit(worldCanvas);
    if (w < 20) return;
    wmx.clearRect(0, 0, w, h);
    const step = 5 * dpr;
    wmx.fillStyle = 'rgba(79,180,255,0.45)';
    for (let gx = 0; gx < w; gx += step) {
      for (let gy = 0; gy < h; gy += step) {
        const nx = gx / w, ny = gy / h;
        if (LAND.some(([cx, cy, rx, ry]) => ((nx - cx) / rx) ** 2 + ((ny - cy) / ry) ** 2 < 1)) wmx.fillRect(gx, gy, 1.6 * dpr, 1.6 * dpr);
      }
    }
    // uplink arcs between nodes
    const hub = CITIES[2];
    CITIES.forEach(([cx, cy], i) => {
      if (i === 2) return;
      const ph = ((t * 0.0004 + i * 0.17) % 1);
      wmx.strokeStyle = `rgba(120,200,255,${0.15 + 0.35 * (1 - ph)})`;
      wmx.lineWidth = dpr;
      wmx.beginPath();
      wmx.moveTo(hub[0] * w, hub[1] * h);
      wmx.quadraticCurveTo(((hub[0] + cx) / 2) * w, Math.min(hub[1], cy) * h - h * 0.25, cx * w, cy * h);
      wmx.stroke();
    });
    CITIES.forEach(([cx, cy], i) => {
      const p = (Math.sin(t * 0.004 + i) + 1) / 2;
      wmx.fillStyle = '#cfeaff';
      wmx.shadowBlur = 12 * dpr; wmx.shadowColor = '#4fb4ff';
      wmx.beginPath(); wmx.arc(cx * w, cy * h, (1.8 + p * 1.6) * dpr, 0, TAU); wmx.fill();
      wmx.shadowBlur = 0;
    });
  }


  // ---------- WORKSHOP: holographic 3D globe ----------
  const AMBER = [255, 176, 64];
  const hotspots = Array.from({ length: 26 }, () => ({ lat: (Math.random() - 0.5) * 2.6, lon: Math.random() * TAU, p: Math.random() * TAU }));
  const orbits = [
    { r: 1.32, inc: 1.15, node: 0.4, speed: 0.55, sat: 0 },
    { r: 1.5, inc: -0.75, node: 2.1, speed: -0.35, sat: 2 },
    { r: 1.18, inc: 0.25, node: 4.0, speed: 0.9, sat: 4 },
  ];
  let mouse = { x: -1, y: -1, tx: -1, ty: -1, seen: 0 };
  const live = { cpu: 0, ram: 0, bat: 100, charging: false };
  const gv = { cpu: 0, ram: 0, bat: 0 }; // eased display values
  let assembleT0 = performance.now();
  // drag-to-spin
  const drag = { on: false, moved: 0, lx: 0, ly: 0, vx: 0, tiltU: 0, spin: 0, justDragged: false };
  core.addEventListener('pointerdown', (e) => {
    if (theme !== 'workshop') return;
    drag.on = true; drag.moved = 0; drag.lx = e.clientX; drag.ly = e.clientY; drag.vx = 0;
    core.setPointerCapture(e.pointerId);
  });
  core.addEventListener('pointermove', (e) => {
    if (!drag.on) return;
    const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
    drag.lx = e.clientX; drag.ly = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.spin += dx * 0.01; drag.vx = dx * 0.01;
    drag.tiltU = Math.max(-0.9, Math.min(0.9, drag.tiltU + dy * 0.006));
  });
  const endDrag = () => { if (!drag.on) return; drag.on = false; drag.justDragged = drag.moved > 6; };
  core.addEventListener('pointerup', endDrag);
  core.addEventListener('pointercancel', endDrag);
  window.addEventListener('mousemove', (e) => { mouse.tx = e.clientX; mouse.ty = e.clientY; mouse.seen = performance.now(); });

  // rotate (x,y,z) about Y by a, then tilt about X by tilt → [sx, sy, depth]
  function proj(x, y, z, a, tilt) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    return [x1, y * ct - z1 * st, y * st + z1 * ct];
  }

  function polyline3d(ctx, pts, cx, cy, R, color, width, front = 1, back = 0.18) {
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1], p1 = pts[i];
      const d = (p0[2] + p1[2]) / 2;
      ctx.strokeStyle = rgba(color, d > 0 ? front * (0.45 + d * 0.55) : back);
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(cx + p0[0] * R, cy + p0[1] * R); ctx.lineTo(cx + p1[0] * R, cy + p1[1] * R); ctx.stroke();
    }
  }

  function drawCoreWorkshop(t, dt) {
    const { w, h, dpr } = fit(core);
    const ctx = cx2;
    ctx.clearRect(0, 0, w, h);
    const x = w / 2, y = h / 2;
    const R = Math.min(w, h) / 2 * 0.46 * (1 + smooth * 0.08);
    const sp = dt * 0.001;
    rot.a += sp * 0.25 * (0.4 + energy);
    rot.b += sp * 0.6 * (0.4 + energy);
    rot.sweep += sp * 1.4;
    const C = colorNow, A = state === 'error' ? [255, 77, 109] : AMBER;
    if (!drag.on) { drag.spin += drag.vx; drag.vx *= 0.95; drag.tiltU *= 0.985; }
    const spinA = rot.a + drag.spin;
    const tilt = 0.38 + Math.sin(t * 0.0003) * 0.06 + drag.tiltU;
    const flicker = 0.85 + Math.random() * 0.15;
    const build = Math.min(1, (t - assembleT0) / 1800);
    const ease = (v) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);
    const part = (from, to) => ease((build - from) / (to - from));
    const cut = (pts, f) => pts.slice(0, Math.max(0, Math.ceil(pts.length * f)));

    // inner glow
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * 1.25);
    g.addColorStop(0, rgba(C, 0.28 * glow)); g.addColorStop(0.6, rgba(C, 0.08 * glow)); g.addColorStop(1, rgba(C, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.25, 0, TAU); ctx.fill();

    // globe wireframe
    ctx.save();
    ctx.shadowBlur = 6 * dpr; ctx.shadowColor = rgba(C, 0.8);
    for (let lat = -75, i = 0; lat <= 75; lat += 15, i++) {
      const phi = lat * Math.PI / 180, pts = [];
      for (let k = 0; k <= 64; k++) { const th = (k / 64) * TAU; pts.push(proj(Math.cos(phi) * Math.cos(th), -Math.sin(phi), Math.cos(phi) * Math.sin(th), spinA, tilt)); }
      polyline3d(ctx, cut(pts, part(i * 0.03, 0.35 + i * 0.03)), x, y, R, C, (lat === 0 ? 1.6 : 0.9) * dpr, 0.75 * flicker);
    }
    for (let lon = 0, i = 0; lon < 180; lon += 15, i++) {
      const th = lon * Math.PI / 180, pts = [];
      for (let k = 0; k <= 64; k++) { const phi = (k / 64) * TAU; pts.push(proj(Math.cos(phi) * Math.cos(th), Math.sin(phi), Math.cos(phi) * Math.sin(th), spinA, tilt)); }
      polyline3d(ctx, cut(pts, part(0.25 + i * 0.03, 0.6 + i * 0.03)), x, y, R, C, 0.9 * dpr, 0.6 * flicker);
    }
    ctx.restore();

    // hotspots on the front face
    if (build > 0.6) for (const hs of hotspots) {
      const p = proj(Math.cos(hs.lat) * Math.cos(hs.lon), -Math.sin(hs.lat), Math.cos(hs.lat) * Math.sin(hs.lon), spinA, tilt);
      if (p[2] <= 0.05) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.004 + hs.p);
      ctx.fillStyle = rgba(A, 0.5 + pulse * 0.5);
      ctx.shadowBlur = 10 * dpr; ctx.shadowColor = rgba(A, 1);
      ctx.beginPath(); ctx.arc(x + p[0] * R, y + p[1] * R, (1.4 + pulse * 1.6) * dpr * p[2], 0, TAU); ctx.fill();
      if (pulse > 0.92) { ctx.strokeStyle = rgba(A, 0.6); ctx.lineWidth = dpr; ctx.beginPath(); ctx.arc(x + p[0] * R, y + p[1] * R, 7 * dpr * pulse, 0, TAU); ctx.stroke(); }
    }
    ctx.shadowBlur = 0;

    // orbit rings + satellites (3D)
    for (const o of orbits) {
      const pts = [];
      const ci = Math.cos(o.inc), si = Math.sin(o.inc);
      const pt = (th) => { const px = Math.cos(th) * o.r, pz = Math.sin(th) * o.r; return proj(px, pz * si, pz * ci, spinA * 0.3 + o.node, tilt); };
      const of = part(0.5, 0.9);
      if (of <= 0) continue;
      for (let k = 0; k <= 96 * of; k++) pts.push(pt((k / 96) * TAU));
      ctx.setLineDash([4 * dpr, 5 * dpr]);
      polyline3d(ctx, pts, x, y, R, C, 1 * dpr, 0.55, 0.12);
      ctx.setLineDash([]);
      const sp3 = pt(o.sat + t * 0.0006 * o.speed * (0.6 + energy));
      ctx.fillStyle = rgba(sp3[2] > 0 ? [255, 255, 255] : C, sp3[2] > 0 ? 0.95 : 0.35);
      ctx.shadowBlur = 14 * dpr; ctx.shadowColor = rgba(C, 1);
      ctx.beginPath(); ctx.arc(x + sp3[0] * R, y + sp3[1] * R, 3 * dpr, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
    }

    // audio-reactive radial spectrum
    const freq = getFreq ? getFreq() : null;
    const bars = 120;
    for (let i = 0; i < bars; i++) {
      const ang = (i / bars) * TAU - Math.PI / 2;
      let v = freq ? freq[Math.floor((i < bars / 2 ? i : bars - i) / (bars / 2) * freq.length * 0.6)] / 255 : 0;
      v = Math.max(v * (0.4 + smooth), 0.04 + 0.03 * Math.sin(t * 0.003 + i * 0.5) * energy);
      const r0 = R * 1.72, r1 = r0 + v * R * 0.35;
      ctx.strokeStyle = rgba(i % 10 === 0 ? A : C, 0.35 + v);
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0); ctx.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1); ctx.stroke();
    }

    // outer HUD rings
    arc(ctx, x, y, R * 1.66, 0, TAU, 1 * dpr, rgba(C, 0.35));
    // live system gauges hugging the hologram
    gv.cpu = lerp(gv.cpu, live.cpu, 0.05); gv.ram = lerp(gv.ram, live.ram, 0.05); gv.bat = lerp(gv.bat, live.bat, 0.05);
    const gIn = part(0.7, 1);
    const gauge = (mid, span, val, label, col) => {
      const a0 = mid - span / 2, a1 = mid + span / 2;
      arc(ctx, x, y, R * 1.62, a0, a1, 6 * dpr, rgba(C, 0.12 * gIn));
      arc(ctx, x, y, R * 1.62, a0, a0 + (a1 - a0) * Math.min(1, val / 100) * gIn, 6 * dpr, rgba(col, 0.95), 12 * dpr);
      for (let k = 0; k <= 10; k++) {
        const an = a0 + (a1 - a0) * k / 10;
        ctx.strokeStyle = rgba(C, 0.5 * gIn); ctx.lineWidth = dpr;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * R * 1.57, y + Math.sin(an) * R * 1.57); ctx.lineTo(x + Math.cos(an) * R * (k % 5 ? 1.55 : 1.53), y + Math.sin(an) * R * (k % 5 ? 1.55 : 1.53)); ctx.stroke();
      }
      const lx = x + Math.cos(mid) * R * 1.42, ly = y + Math.sin(mid) * R * 1.42;
      ctx.textAlign = 'center';
      ctx.font = `600 ${13 * dpr}px "SF Mono", Menlo, monospace`;
      ctx.fillStyle = rgba(col, gIn);
      ctx.fillText(`${Math.round(val)}%`, lx, ly);
      ctx.font = `${8 * dpr}px "SF Mono", Menlo, monospace`;
      ctx.fillStyle = rgba(C, 0.75 * gIn);
      ctx.fillText(label, lx, ly + 12 * dpr);
      ctx.textAlign = 'left';
    };
    const hot = (v) => (v >= 85 ? [255, 77, 109] : v >= 65 ? A : C);
    gauge(Math.PI, 0.9, gv.cpu, 'CPU', hot(gv.cpu));
    gauge(0, 0.9, gv.ram, 'MEMORY', hot(gv.ram));
    gauge(Math.PI / 2, 0.7, gv.bat, live.charging ? 'POWER · CHG' : 'POWER', live.bat <= 15 && !live.charging ? [255, 77, 109] : [61, 255, 168]);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot.b);
    arc(ctx, 0, 0, R * 1.78, 4.3, 5.1, 2 * dpr, rgba(A, 0.8), 10 * dpr);
    ctx.rotate(-rot.b * 2.2);
    for (let i = 0; i < 72; i++) {
      const a0 = (i / 72) * TAU;
      ctx.strokeStyle = rgba(C, i % 6 ? 0.25 : 0.7); ctx.lineWidth = dpr;
      ctx.beginPath(); ctx.moveTo(Math.cos(a0) * R * 1.95, Math.sin(a0) * R * 1.95); ctx.lineTo(Math.cos(a0) * R * (i % 6 ? 1.99 : 2.04), Math.sin(a0) * R * (i % 6 ? 1.99 : 2.04)); ctx.stroke();
    }
    ctx.restore();

    // scanning sweep across the globe
    const sy = y + Math.sin(rot.sweep * 0.7) * R;
    const half = Math.sqrt(Math.max(0, R * R - (sy - y) ** 2));
    const lg = ctx.createLinearGradient(x - half, sy, x + half, sy);
    lg.addColorStop(0, rgba(A, 0)); lg.addColorStop(0.5, rgba(A, 0.55)); lg.addColorStop(1, rgba(A, 0));
    ctx.strokeStyle = lg; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.moveTo(x - half, sy); ctx.lineTo(x + half, sy); ctx.stroke();

    // target-lock brackets (squeeze in when busy)
    if (build < 0.8) return;
    const busy = state === 'thinking' || state === 'recording' ? 1 : 0;
    const bs = R * (2.15 - busy * 0.12 + Math.sin(t * 0.006) * 0.02 * (1 + busy * 3));
    const bl = R * 0.28;
    ctx.strokeStyle = rgba(A, 0.9); ctx.lineWidth = 2 * dpr;
    for (const [sx, sy2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const cx0 = x + sx * bs * 0.72, cy0 = y + sy2 * bs * 0.72;
      ctx.beginPath(); ctx.moveTo(cx0, cy0 - sy2 * bl); ctx.lineTo(cx0, cy0); ctx.lineTo(cx0 - sx * bl, cy0); ctx.stroke();
    }
    ctx.font = `${10 * dpr}px "SF Mono", Menlo, monospace`;
    ctx.fillStyle = rgba(A, 0.9);
    ctx.textAlign = 'left';
    ctx.fillText(`TGT ${(rot.a * 57.3 % 360).toFixed(1).padStart(5, '0')}°`, x + bs * 0.72 - bl * 2.6, y - bs * 0.72 - 8 * dpr);
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(C, 0.85);
    ctx.fillText(`PWR ${(82 + energy * 10 + smooth * 8).toFixed(1)}%`, x - bs * 0.72 + bl * 2.6, y + bs * 0.72 + 16 * dpr);
    ctx.textAlign = 'left';
  }

  const hexes = [];
  function drawBgWorkshop(t) {
    const { w, h, dpr } = fit(bg);
    bgx.clearRect(0, 0, w, h);
    // hex grid that breathes in waves
    const s = 34 * dpr, hh = s * Math.sqrt(3) / 2;
    bgx.lineWidth = dpr;
    for (let row = 0, yy = 0; yy < h + hh; row++, yy += hh) {
      for (let xx = (row % 2) * s * 0.75; xx < w + s; xx += s * 1.5) {
        const v = Math.sin(xx * 0.003 - yy * 0.004 + t * 0.0008) * 0.5 + 0.5;
        const a = 0.025 + Math.pow(v, 6) * 0.12;
        bgx.strokeStyle = `rgba(90,200,255,${a})`;
        bgx.beginPath();
        for (let k = 0; k < 6; k++) { const an = k * Math.PI / 3; const px = xx + Math.cos(an) * s / 2, py = yy + Math.sin(an) * s / 2; k ? bgx.lineTo(px, py) : bgx.moveTo(px, py); }
        bgx.closePath(); bgx.stroke();
      }
    }
    // holo projector table under the core
    const cx = w / 2, ty = h * 0.86;
    for (let i = 0; i < 5; i++) {
      bgx.strokeStyle = `rgba(90,200,255,${0.35 - i * 0.05})`;
      bgx.lineWidth = (2 - i * 0.3) * dpr;
      bgx.setLineDash(i % 2 ? [8 * dpr, 6 * dpr] : []);
      bgx.lineDashOffset = -t * 0.02 * (i + 1);
      bgx.beginPath(); bgx.ellipse(cx, ty, w * (0.12 + i * 0.045), h * (0.025 + i * 0.01), 0, 0, TAU); bgx.stroke();
    }
    bgx.setLineDash([]);
    // projection beam
    const beam = bgx.createLinearGradient(0, ty, 0, h * 0.2);
    beam.addColorStop(0, `rgba(90,200,255,${0.13 + smooth * 0.15})`); beam.addColorStop(1, 'rgba(90,200,255,0)');
    bgx.fillStyle = beam;
    bgx.beginPath(); bgx.moveTo(cx - w * 0.11, ty); bgx.lineTo(cx - w * 0.2, h * 0.2); bgx.lineTo(cx + w * 0.2, h * 0.2); bgx.lineTo(cx + w * 0.11, ty); bgx.closePath(); bgx.fill();
    // rising dust
    for (const p of particles) {
      p.y -= p.v * 1.6; if (p.y < 0.15) { p.y = 0.88; p.x = 0.38 + Math.random() * 0.24; }
      const a = (p.y - 0.15) / 0.7 * 0.6 * p.z;
      bgx.fillStyle = `rgba(150,225,255,${a})`;
      bgx.fillRect(p.x * w, p.y * h, 1.6 * dpr, 1.6 * dpr);
    }
    // cursor-tracking reticle
    if (mouse.tx >= 0 && performance.now() - mouse.seen < 4000) {
      if (mouse.x < 0) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
      mouse.x = lerp(mouse.x, mouse.tx, 0.18); mouse.y = lerp(mouse.y, mouse.ty, 0.18);
      const mx = mouse.x * dpr, my = mouse.y * dpr, r = 22 * dpr;
      const fade = Math.min(1, (4000 - (performance.now() - mouse.seen)) / 800);
      bgx.strokeStyle = `rgba(255,176,64,${0.55 * fade})`; bgx.lineWidth = 1.2 * dpr;
      bgx.beginPath(); bgx.arc(mx, my, r, t * 0.003, t * 0.003 + 4.4); bgx.stroke();
      bgx.beginPath(); bgx.arc(mx, my, r * 0.45, 0, TAU); bgx.stroke();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { bgx.beginPath(); bgx.moveTo(mx + dx * r * 0.7, my + dy * r * 0.7); bgx.lineTo(mx + dx * r * 1.4, my + dy * r * 1.4); bgx.stroke(); }
      bgx.fillStyle = `rgba(255,176,64,${0.7 * fade})`;
      bgx.font = `${9 * dpr}px "SF Mono", Menlo, monospace`;
      bgx.fillText(`X${String(mouse.x | 0).padStart(4, '0')} Y${String(mouse.y | 0).padStart(4, '0')}`, mx + r * 1.2, my - r * 0.9);
    }
  }

  // expanding ring used on activation / successful actions
  const shocks = [];
  function drawShocks(t) {
    if (!shocks.length) return;
    const { w, h, dpr } = fit(core);
    const R = Math.min(w, h) / 2;
    for (let i = shocks.length - 1; i >= 0; i--) {
      const p = (t - shocks[i].t0) / 800;
      if (p >= 1) { shocks.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - p, 3);
      arc(cx2, w / 2, h / 2, R * (0.3 + e * 0.7), 0, TAU, (6 - p * 5) * dpr, rgba(shocks[i].c, (1 - p) * 0.9), 24 * dpr);
    }
  }

  const CORE_DRAW = { sentinel: drawCoreRadar, reactor: drawCoreReactor, circuit: drawCoreArc, workshop: drawCoreWorkshop };
  const BG_DRAW = { sentinel: drawBgSentinel, reactor: drawBgReactor, circuit: drawBgCircuit, workshop: drawBgWorkshop };

  // ---------- loop ----------
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(64, t - last);
    last = t;
    const p = PALETTE[state] || PALETTE.standby;
    const base = THEME_BASE[theme] && ['standby', 'listening', 'speaking'].includes(state) ? THEME_BASE[theme] : p.main;
    for (let i = 0; i < 3; i++) { colorNow[i] = lerp(colorNow[i], base[i], 0.06); accentNow[i] = lerp(accentNow[i], p.accent[i], 0.06); }
    energy = lerp(energy, p.energy, 0.04);
    glow = lerp(glow, p.glow, 0.05);
    smooth = lerp(smooth, level, level > smooth ? 0.35 : 0.08);
    (BG_DRAW[theme] || drawBackground)(t);
    (CORE_DRAW[theme] || drawCore)(t, dt);
    drawShocks(t);
    drawWave();
    if (theme === 'sentinel') drawWorld(t); else drawRadar(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    setState(s) { state = PALETTE[s] ? s : 'standby'; },
    shock(color) { shocks.push({ t0: performance.now(), c: color || colorNow.slice() }); },
    setTheme(id) { const next = CORE_DRAW[id] ? id : 'nexus'; if (next === 'workshop' && theme !== 'workshop') assembleT0 = performance.now(); theme = next; },
    setStats(st) { Object.assign(live, st); },
    consumeDrag() { const d = drag.justDragged; drag.justDragged = false; return d; },
    setLevel(v) { level = Math.max(0, Math.min(1, v)); },
    setFrequencySource(fn) { getFreq = fn; },
  };
})();
