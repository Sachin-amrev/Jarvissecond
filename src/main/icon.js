'use strict';
// Draws SAHIL's ring icon in code (no image files needed).
const { nativeImage } = require('electron');

function draw(size, { template = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const c = size / 2;
  const edge = 1.4 / c;
  const band = (r, r0, r1) => Math.max(0, Math.min(1, (r - r0) / edge + 0.5, (r1 - r) / edge + 0.5));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - c) / c, dy = (y + 0.5 - c) / c;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      let ring = band(r, 0.8, 0.95);
      if (Math.abs(Math.sin(ang * 3)) < 0.13) ring = 0; // segmented outer ring
      ring = Math.max(ring, band(r, 0.52, 0.62) * 0.9);
      const core = Math.max(0, Math.min(1, (0.3 - r) / edge + 0.5));
      const a = Math.max(ring, core);
      const i = (y * size + x) * 4;
      if (template) {
        buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = Math.round(a * 255);
        continue;
      }
      // navy disc + cyan rings + white-hot core, with a soft glow
      const inside = Math.max(0, Math.min(1, (1 - r) / edge + 0.5));
      const glow = Math.max(0, 1 - Math.abs(r - 0.88) / 0.2) * 0.35 + Math.max(0, 1 - r / 0.55) * 0.45;
      let R = 2, G = 12, B = 30;
      const mix = (cr, cg, cb, t) => { R += (cr - R) * t; G += (cg - G) * t; B += (cb - B) * t; };
      mix(0, 160, 220, Math.min(1, glow));
      mix(0, 229, 255, ring);
      mix(235, 255, 255, core);
      const A = inside;
      // premultiplied BGRA
      buf[i] = Math.round(B * A); buf[i + 1] = Math.round(G * A); buf[i + 2] = Math.round(R * A); buf[i + 3] = Math.round(A * 255);
    }
  }
  return buf;
}

const appIcon = (size = 512) => nativeImage.createFromBitmap(draw(size), { width: size, height: size });

function trayIcon() {
  const img = nativeImage.createFromBitmap(draw(36, { template: true }), { width: 36, height: 36, scaleFactor: 2 });
  if (process.platform === 'darwin') img.setTemplateImage(true);
  return img;
}

module.exports = { appIcon, trayIcon };
