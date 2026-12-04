'use strict';
// Synthesized HUD sound effects (Web Audio — no audio files needed).
window.SFX = (() => {
  let ctx = null;
  let enabled = true;
  const ac = () => (ctx ||= new AudioContext());

  function tone({ f = 880, f2 = null, dur = 0.12, type = 'sine', vol = 0.08, delay = 0 }) {
    if (!enabled) return;
    const c = ac();
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur = 0.3, vol = 0.04, delay = 0) {
    if (!enabled) return;
    const c = ac();
    const t = c.currentTime + delay;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource();
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
    const g = c.createGain(); g.gain.value = vol;
    src.buffer = buf;
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
  }

  return {
    setEnabled(v) { enabled = Boolean(v); },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
    boot() {
      tone({ f: 110, f2: 880, dur: 1.2, type: 'sawtooth', vol: 0.03 });
      noise(1.0, 0.02, 0.1);
      [0, 0.15, 0.3].forEach((d, i) => tone({ f: 660 + i * 220, dur: 0.12, vol: 0.05, delay: 1.2 + d }));
    },
    activate() {
      tone({ f: 520, f2: 1040, dur: 0.18, type: 'triangle', vol: 0.09 });
      tone({ f: 1040, f2: 1560, dur: 0.22, type: 'sine', vol: 0.07, delay: 0.12 });
    },
    deactivate() {
      tone({ f: 980, f2: 420, dur: 0.3, type: 'triangle', vol: 0.07 });
    },
    listen() { tone({ f: 1320, dur: 0.07, vol: 0.05 }); },
    captured() { tone({ f: 880, dur: 0.05, vol: 0.04 }); tone({ f: 1180, dur: 0.05, vol: 0.04, delay: 0.06 }); },
    process() { noise(0.18, 0.03); tone({ f: 300, f2: 900, dur: 0.25, type: 'square', vol: 0.015 }); },
    exec() { tone({ f: 740, dur: 0.06, type: 'square', vol: 0.03 }); tone({ f: 1480, dur: 0.1, vol: 0.05, delay: 0.07 }); },
    alert() { [0, 0.18].forEach((d) => tone({ f: 660, dur: 0.12, type: 'square', vol: 0.05, delay: d })); },
    error() { tone({ f: 220, f2: 110, dur: 0.35, type: 'sawtooth', vol: 0.06 }); },
    click() { tone({ f: 2000, dur: 0.02, type: 'square', vol: 0.015 }); },
  };
})();
