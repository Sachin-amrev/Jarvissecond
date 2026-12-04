'use strict';
// Cinematic, interactive shows: "Alien contact" and a movie-style "hacking"
// console. They stay open until the user exits (✕, Esc or typing "exit").
// Pure visuals + sound — nothing here touches the network or the system.
window.FX = (() => {
  const $ = (id) => document.getElementById(id);
  const root = $('fx');
  const cv = $('fx-canvas');
  const cx = cv.getContext('2d');
  const lockCv = $('fx-lock');
  const lx = lockCv.getContext('2d');
  const top = $('fx-top');
  const msg = $('fx-msg');
  const sub = $('fx-sub');
  const term = $('fx-term');
  const bars = $('fx-bars');
  const dossier = $('fx-dossier');
  const input = $('fx-input');
  const prompt = $('fx-prompt');
  const TAU = Math.PI * 2;
  let running = null; // { kind, timers, raf, ... }

  // ---------- sound ----------
  let ac = null;
  let soundOn = () => true;
  const audio = () => (ac ||= new AudioContext());
  function beep(f, dur = 0.08, type = 'square', vol = 0.03, delay = 0) {
    if (!soundOn()) return;
    const c = audio(); const t = c.currentTime + delay;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  let drone = null;
  function startDrone(base = 55) {
    if (!soundOn()) return;
    const c = audio();
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.035, c.currentTime + 2);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    g.connect(lp).connect(c.destination);
    const lfo = c.createOscillator(); const lg = c.createGain(); lfo.frequency.value = 0.15; lg.gain.value = 6; lfo.connect(lg);
    const oscs = [base, base * 1.5, base * 2.01].map((f, i) => { const o = c.createOscillator(); o.type = i ? 'sine' : 'sawtooth'; o.frequency.value = f; lg.connect(o.frequency); o.connect(g); o.start(); return o; });
    lfo.start();
    drone = { g, oscs: [...oscs, lfo] };
  }
  function stopDrone() {
    if (!drone) return;
    const c = audio(); const d = drone; drone = null;
    d.g.gain.cancelScheduledValues(c.currentTime);
    d.g.gain.setValueAtTime(Math.max(d.g.gain.value, 0.0002), c.currentTime);
    d.g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 1);
    setTimeout(() => d.oscs.forEach((o) => { try { o.stop(); } catch { /* stopped */ } }), 1200);
  }

  // ---------- helpers ----------
  function fit(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w, h, dpr };
  }
  const later = (ms, fn) => { const id = setTimeout(fn, ms); if (running) running.timers.push(id); return id; };
  const wait = (ms) => new Promise((r) => later(ms, r));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const hex = (n) => Array.from({ length: n }, () => '0123456789ABCDEF'[rnd(0, 15)]).join('');
  const isHindi = (t) => /[ऀ-ॿ]/.test(t) || /\b(kya|kaun|kaha|kahan|kyun|kaise|tum|aap|hai|ho|mera|meri|batao|bolo)\b/i.test(t);
  const say = (text) => { try { Speaker.stop(); Speaker.say(text); } catch { /* no voice */ } };

  const GLYPHS = '⟟⟒⏁⏃⌇⟊⋔⍜⌰⟒⌿⏚⍀⟟⏃⋏⌖⟊⍙⌇⏁⍜⌿⟒⏚';
  function decode(el, text, ms = 1800) {
    const start = performance.now();
    const token = (el._tok = (el._tok || 0) + 1);
    const step = () => {
      if (!running || el._tok !== token) return;
      const p = Math.min(1, (performance.now() - start) / ms);
      const n = Math.floor(text.length * p);
      el.textContent = text.slice(0, n) + Array.from(text.slice(n), (ch) => (ch === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
      if (p < 1) requestAnimationFrame(step);
    };
    step();
  }

  // Terminal output: a queue so sequences never interleave.
  let outQ = Promise.resolve();
  function out(lines) {
    const list = (Array.isArray(lines) ? lines : [lines]).map((l) => (typeof l === 'string' ? { text: l } : l));
    const mine = running;
    outQ = outQ.then(async () => {
      for (const line of list) {
        if (running !== mine) return;
        const row = document.createElement('div');
        row.className = line.cls || '';
        term.append(row);
        for (let k = 0; k <= line.text.length; k += 3) {
          if (running !== mine) return;
          row.textContent = line.text.slice(0, k);
          term.scrollTop = term.scrollHeight;
          await new Promise((r) => setTimeout(r, line.fast ? 4 : 12));
        }
        row.textContent = line.text;
        term.scrollTop = term.scrollHeight;
        if (!line.silent) beep(1700 + Math.random() * 900, 0.025, 'square', 0.015);
        await new Promise((r) => setTimeout(r, line.wait ?? 90));
      }
    });
    return outQ;
  }

  function progress(names, ms = 3500) {
    bars.innerHTML = '';
    const fills = names.map((n) => {
      const row = document.createElement('div'); row.className = 'fx-bar';
      const label = document.createElement('span'); label.textContent = n;
      const track = document.createElement('b'); const fill = document.createElement('i'); track.append(fill);
      const pct = document.createElement('em'); pct.textContent = '0%';
      row.append(label, track, pct); bars.append(row);
      return { fill, pct, v: 0 };
    });
    const per = ms / names.length / 120;
    return new Promise((resolve) => {
      const tick = setInterval(() => {
        if (!running) { clearInterval(tick); resolve(); return; }
        const cur = fills.find((f) => f.v < 100);
        if (!cur) { clearInterval(tick); resolve(); return; }
        cur.v = Math.min(100, cur.v + (100 / per) * (0.5 + Math.random()));
        cur.fill.style.width = `${cur.v}%`; cur.pct.textContent = `${cur.v | 0}%`;
        if (Math.random() < 0.25) beep(400 + Math.random() * 2000, 0.02, 'square', 0.01);
      }, 120);
      running.timers.push(tick);
    });
  }

  function bigText(text, cls = '', ms = 2600) {
    msg.className = `fx-msg ${cls}`;
    msg.textContent = text;
    root.classList.add('banner');
    later(ms, () => { root.classList.remove('banner'); msg.textContent = ''; });
  }

  // ======================= HACKING CONSOLE (simulation) =======================
  const hs = { target: null, locked: null, profile: null, fwDown: false, owned: false, trace: 0, mode: null, crack: null, challenge: null, history: [], hi: 0, packets: [], activity: 0, burned: 0, alarm: false, sent: 0 };
  const netCv = $('fx-net');
  const nx = netCv.getContext('2d');
  const traceFill = $('fx-trace-fill');
  const tracePct = $('fx-trace-pct');
  const sideStats = $('fx-side-stats');
  const COMMANDS = ['help', 'target ', 'target lock', 'scan', 'breach', 'hack', 'crack', 'decrypt', 'trace', 'download', 'firewall', 'vpn', 'cover tracks', 'status', 'unlock', 'self destruct', 'clear', 'exit'];

  function makeProfile(name) {
    let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const r = (n) => { h = (h * 1103515245 + 12345) >>> 0; return h % n; };
    return {
      id: `TGT-${hex(4)}`,
      ip: `10.${r(255)}.${r(255)}.${r(255)}`,
      node: pick(['ORION-7', 'NEBULA-3', 'VORTEX-9', 'PHANTOM-2', 'TITAN-5']),
      os: pick(['QuantumOS 12', 'NeoLinux 9.2', 'HoloWin 3000', 'CyberBSD 7']),
      threat: pick(['LOW', 'MODERATE', 'HIGH', 'EXTREME']),
      firewall: pick(['ICE-WALL v9', 'AEGIS-X', 'BLACKWALL', 'CERBERUS 4']),
      grid: `${r(90)}°${r(60)}'N · ${r(180)}°${r(60)}'E`,
    };
  }

  function renderDossier() {
    if (!hs.target) { dossier.classList.remove('on'); return; }
    const p = hs.profile;
    const status = hs.owned ? 'OWNED' : hs.locked ? 'LOCKED' : 'TRACKING';
    const rows = [
      ['TARGET', hs.target.toUpperCase()], ['ID', p.id], ['NODE', p.node], ['ADDRESS', p.ip],
      ['SYSTEM', p.os], ['DEFENCE', hs.fwDown ? `${p.firewall} ✕` : p.firewall], ['THREAT', p.threat], ['GRID', p.grid],
      ['STATUS', status],
    ];
    dossier.innerHTML = '';
    const h = document.createElement('div'); h.className = 'dz-head'; h.textContent = 'TARGET DOSSIER'; dossier.append(h);
    for (const [k, v] of rows) {
      const row = document.createElement('div'); row.className = 'dz-row';
      const a = document.createElement('span'); a.textContent = k;
      const b = document.createElement('b'); b.textContent = v;
      if (k === 'STATUS' && status !== 'TRACKING') b.className = status === 'OWNED' ? 'grn' : 'red';
      if (k === 'DEFENCE' && hs.fwDown) b.className = 'grn';
      row.append(a, b); dossier.append(row);
    }
    const f = document.createElement('div'); f.className = 'dz-foot'; f.textContent = 'SIMULATED DATA'; dossier.append(f);
    dossier.classList.add('on');
  }

  // ---- trace-back: aggressive moves raise it; hit 100% and you're burned ----
  function addTrace(n) {
    if (!hs.target || hs.alarm) return;
    hs.trace = Math.max(0, Math.min(100, hs.trace + n));
    renderTrace();
    if (hs.trace >= 100) burned();
  }
  function renderTrace() {
    traceFill.style.width = `${hs.trace}%`;
    tracePct.textContent = `${hs.trace | 0}%`;
    root.classList.toggle('trace-hot', hs.trace >= 70);
  }
  async function burned() {
    hs.alarm = true;
    hs.mode = null; clearChallenge();
    root.classList.add('alarm');
    for (let i = 0; i < 6; i++) { beep(880, 0.25, 'sawtooth', 0.06, i * 0.5); beep(587, 0.25, 'sawtooth', 0.06, i * 0.5 + 0.25); }
    bigText('YOU\'VE BEEN TRACED', 'red', 3200);
    say('Warning, Sir. We have been traced. Burning the connection now.');
    out([{ text: '[!!!] TRACE COMPLETE — counter-intrusion detected', cls: 'red' }, { text: '[*] Burning connection · wiping session…', cls: 'warn', wait: 400 }]);
    await wait(3400);
    if (!running) return;
    root.classList.remove('alarm');
    hs.burned++;
    Object.assign(hs, { target: null, locked: null, profile: null, fwDown: false, owned: false, trace: 0, alarm: false });
    renderDossier(); renderTrace();
    sub.textContent = 'CONNECTION BURNED · PICK A NEW TARGET';
    out({ text: '[✓] Escaped. Set a new target to try again — and use "vpn" when the trace runs hot.', cls: 'ok' });
  }

  function setTarget(name) {
    name = name.replace(/^["'“]|["'”]$/g, '').trim().slice(0, 40);
    if (!name) return out({ text: '[!] usage: target <name>', cls: 'warn' });
    Object.assign(hs, { target: name, locked: null, profile: makeProfile(name.toLowerCase()), fwDown: false, owned: false, trace: 5 });
    sub.textContent = `TARGET · ${name.toUpperCase()} · SIMULATION`;
    renderDossier(); renderTrace();
    burst(10);
    say(`Target set: ${name}.`);
    return out([
      { text: `[*] Acquiring target "${name}"…` },
      { text: `[*] Resolving node ${hs.profile.node} → ${hs.profile.ip}`, wait: 200 },
      { text: `[*] Fingerprint: ${hs.profile.os} · defence ${hs.profile.firewall}` },
      { text: `[✓] Target acquired: ${name.toUpperCase()}  → next: "target lock", "scan", "firewall", "breach"`, cls: 'ok' },
      { text: '[i] Watch the TRACE-BACK meter. At 100% you get caught. "vpn" lowers it.', cls: 'dim' },
    ]);
  }

  async function needTarget() {
    if (hs.target) return true;
    await out({ text: '[!] No target. Type: target <name>   (e.g. target Skynet)', cls: 'warn' });
    return false;
  }

  async function lockTarget() {
    if (!(await needTarget())) return;
    hs.locked = { t0: performance.now(), name: hs.target.toUpperCase() };
    renderDossier();
    root.classList.add('locking');
    out([{ text: `[*] Engaging targeting array on ${hs.target.toUpperCase()}…` }, { text: '[*] Triangulating · 3 satellites · error ±0.2 m', wait: 400 }]);
    [0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.35, 2.6].forEach((d, i) => beep(600 + i * 120, 0.08, 'square', 0.04, d));
    addTrace(8);
    await wait(2900);
    if (!running) return;
    root.classList.remove('locking');
    beep(220, 0.5, 'sawtooth', 0.06);
    bigText('TARGET LOCKED', 'red');
    say(`Target locked, Sir. ${hs.target} is in our sights.`);
    out({ text: `[✓] TARGET LOCKED: ${hs.target.toUpperCase()}`, cls: 'red' });
  }

  // ---- firewall typing challenge ----
  function clearChallenge() {
    if (hs.challenge) { clearInterval(hs.challenge.tick); $('fx-challenge').classList.remove('on'); }
    hs.challenge = null;
    if (hs.mode === 'challenge') hs.mode = null;
  }
  function startChallenge(onWin, onLose) {
    const key = `${hex(3)}-${hex(3)}-${hex(2)}`;
    const secs = 9;
    const box = $('fx-challenge');
    const deadline = performance.now() + secs * 1000;
    box.querySelector('b').textContent = key;
    box.classList.add('on');
    hs.mode = 'challenge';
    prompt.textContent = 'BYPASS KEY ›';
    say('Type the bypass key. Quickly, Sir.');
    const tick = setInterval(() => {
      const left = Math.max(0, deadline - performance.now());
      box.querySelector('em').textContent = `${(left / 1000).toFixed(1)}s`;
      box.querySelector('i').style.width = `${(left / (secs * 1000)) * 100}%`;
      if (left <= 0) { const lose = hs.challenge.onLose; clearChallenge(); prompt.textContent = 'root@sahil:~#'; lose(); }
    }, 50);
    running.timers.push(tick);
    hs.challenge = { key, tick, onWin, onLose };
  }
  function answerChallenge(text) {
    const c = hs.challenge;
    const ok = text.toUpperCase().replace(/\s+/g, '') === c.key;
    clearChallenge();
    prompt.textContent = 'root@sahil:~#';
    if (ok) c.onWin(); else c.onLose(text);
  }

  async function firewall(thenBreach = false) {
    if (!(await needTarget())) return;
    if (hs.fwDown) { if (!thenBreach) out({ text: '[i] Firewall is already down.', cls: 'dim' }); return true; }
    await out({ text: `[*] ${hs.profile.firewall} is guarding the gate. Manual bypass required!`, cls: 'warn' });
    return new Promise((resolve) => {
      startChallenge(async () => {
        hs.fwDown = true; renderDossier(); burst(16);
        beep(1046, 0.2, 'square', 0.05);
        await out({ text: '[✓] Bypass key accepted — firewall DOWN.', cls: 'ok' });
        resolve(true);
      }, async (wrong) => {
        addTrace(22);
        beep(160, 0.5, 'sawtooth', 0.06);
        bigText('ACCESS DENIED', 'red', 1800);
        await out({ text: wrong === undefined ? '[✕] Too slow — firewall alerted the admins. Trace +22%' : '[✕] Wrong key — intrusion logged. Trace +22%', cls: 'red' });
        resolve(false);
      });
    });
  }

  async function breach() {
    if (!(await needTarget())) return;
    if (hs.owned) return out({ text: `[i] ${hs.target.toUpperCase()} is already owned. Try "download" or "decrypt".`, cls: 'dim' });
    if (!hs.fwDown) { const ok = await firewall(true); if (!ok || !running) return; }
    const t = hs.target.toUpperCase();
    out([
      { text: `[*] Breaching ${t}…` },
      { text: `[*] Routing through proxies 10.${rnd(0, 255)}.${rnd(0, 255)}.${rnd(1, 254)} → 10.${rnd(0, 255)}.${rnd(0, 255)}.${rnd(1, 254)}` },
      { text: '[*] Deploying polymorphic decoys ▓▓▓▓▓▓▓▓▓▓ 100%', cls: 'ok' },
    ]);
    burst(30);
    addTrace(12);
    await progress(['RSA-4096 DECRYPT', 'PRIVILEGE ESCALATION', 'ROOT ACCESS'], 4200);
    if (!running || !hs.target) return;
    await outQ;
    hs.owned = true; renderDossier();
    beep(523, 0.15, 'square', 0.05); beep(659, 0.15, 'square', 0.05, 0.15); beep(1046, 0.4, 'square', 0.05, 0.3);
    bigText('ACCESS GRANTED');
    say(`We're in, Sir. ${hs.target} is wide open.`);
    out({ text: `[✓] ACCESS GRANTED · root@${t.toLowerCase().replace(/\s+/g, '-')}`, cls: 'ok' });
  }

  // ---- PIN crack minigame (code-breaker) ----
  function startCrack() {
    const code = Array.from({ length: 4 }, () => rnd(0, 9)).join('');
    hs.crack = { code, tries: 0, max: 8 };
    hs.mode = 'crack';
    prompt.textContent = 'PIN ›';
    say('Vault found. Crack the four digit PIN, Sir.');
    return out([
      { text: '[*] Encrypted vault found · 4-digit PIN · 8 attempts before lockout', cls: 'warn' },
      { text: '    Type 4 digits. ● = right digit, right place   ○ = right digit, wrong place', cls: 'dim' },
      { text: '    Type "abort" to give up.', cls: 'dim' },
    ]);
  }
  function crackGuess(text) {
    const c = hs.crack;
    if (/^(abort|quit|stop|exit)$/i.test(text)) { hs.mode = null; hs.crack = null; prompt.textContent = 'root@sahil:~#'; return out({ text: `[*] Aborted. The PIN was ${c.code}.`, cls: 'warn' }); }
    const g = text.replace(/\D/g, '');
    if (g.length !== 4) return out({ text: '[!] Enter exactly 4 digits.', cls: 'warn' });
    c.tries++;
    let exact = 0; const restC = []; const restG = [];
    for (let i = 0; i < 4; i++) { if (g[i] === c.code[i]) exact++; else { restC.push(c.code[i]); restG.push(g[i]); } }
    let near = 0; for (const d of restG) { const k = restC.indexOf(d); if (k >= 0) { near++; restC.splice(k, 1); } }
    const pegs = `${'●'.repeat(exact)}${'○'.repeat(near)}${'·'.repeat(4 - exact - near)}`;
    beep(exact === 4 ? 1320 : 700 + exact * 150, 0.08, 'square', 0.04);
    if (exact === 4) {
      hs.mode = null; hs.crack = null; prompt.textContent = 'root@sahil:~#';
      burst(20);
      bigText('VAULT CRACKED');
      say(`Brilliant, Sir. Cracked in ${c.tries} ${c.tries === 1 ? 'try' : 'tries'}.`);
      return out([{ text: `    ${g}   ${pegs}`, cls: 'ok' }, { text: `[✓] VAULT OPEN in ${c.tries} tries · contents: launch_codes_for_the_coffee_machine.txt`, cls: 'ok' }]);
    }
    if (c.tries >= c.max) {
      hs.mode = null; hs.crack = null; prompt.textContent = 'root@sahil:~#';
      addTrace(30);
      bigText('LOCKED OUT', 'red', 2000);
      return out([{ text: `    ${g}   ${pegs}`, cls: 'red' }, { text: `[✕] Lockout! The PIN was ${c.code}. Trace +30%`, cls: 'red' }]);
    }
    const hint = c.tries === 5 ? `   (hint: first digit is ${c.code[0]})` : '';
    return out({ text: `    ${g}   ${pegs}   ${c.max - c.tries} left${hint}`, cls: exact ? 'ok' : '' });
  }

  const HELP = [
    { text: 'COMMANDS ─────────────────────────────────────────', cls: 'dim', fast: true, silent: true },
    { text: '  target <name>    set a target            (e.g. target Skynet)', fast: true, silent: true },
    { text: '  target lock      lock on with the targeting array', fast: true, silent: true },
    { text: '  scan             scan the target for open ports', fast: true, silent: true },
    { text: '  firewall         beat the firewall — type the bypass key in time!', fast: true, silent: true },
    { text: '  breach / hack    break in → ACCESS GRANTED', fast: true, silent: true },
    { text: '  crack            PIN-cracking mini-game', fast: true, silent: true },
    { text: '  decrypt · trace · download', fast: true, silent: true },
    { text: '  vpn / cover tracks   cool down the TRACE-BACK meter', fast: true, silent: true },
    { text: '  status · unlock · self destruct · clear · exit', fast: true, silent: true },
    { text: '  ↑/↓ history · Tab completes · or type anything — it runs.', cls: 'dim', fast: true, silent: true },
  ];

  async function hackInput(raw) {
    const text = raw.trim();
    if (!text) return;
    hs.history.push(text); hs.hi = hs.history.length;
    const row = document.createElement('div'); row.className = 'cmd'; row.textContent = `${prompt.textContent} ${text}`; term.append(row); term.scrollTop = term.scrollHeight;
    burst(3);
    if (hs.alarm) return;
    if (hs.mode === 'challenge') return answerChallenge(text);
    if (hs.mode === 'crack' && (/\d/.test(text) || /^(abort|quit|stop|exit)$/i.test(text))) return crackGuess(text);
    const t = text.toLowerCase().replace(/\s+/g, ' ');
    let m;
    if (/^(exit|quit|band karo|close|logout)$/.test(t)) return close();
    if (/^(help|\?|commands)$/.test(t)) return out(HELP);
    if (t === 'clear' || t === 'cls') { term.textContent = ''; return; }
    if (/^(target lock|lock( target)?|lock on|target lock karo|lock karo)$/.test(t)) return lockTarget();
    if ((m = text.match(/^(?:name\s+target|set\s+target|target\s*name|target)\s*[:=-]?\s+(.+)$/i)) && !/^lock$/i.test(m[1])) return setTarget(m[1]);
    if (/^(unlock|release|unlock target)$/.test(t)) { hs.locked = null; renderDossier(); say('Target released.'); return out({ text: '[*] Target released.', cls: 'warn' }); }
    if (/^(breach|hack|hack it|hack karo|attack|run exploit)$/.test(t)) return breach();
    if (/^firewall/.test(t)) return firewall();
    if (/^(crack|crack pin|pin|vault)$/.test(t)) return startCrack();
    if (/^(vpn|cover( tracks)?|hide|proxy|ghost)$/.test(t)) {
      if (!hs.target) return out({ text: '[i] Nothing is tracing you right now.', cls: 'dim' });
      out([{ text: '[*] Spinning up VPN chain · rotating 12 proxies…' }, { text: '[*] Scrubbing logs · spoofing MAC address', wait: 300 }]);
      await progress(['VPN TUNNEL'], 1800);
      const before = hs.trace | 0;
      addTrace(-40);
      return out({ text: `[✓] Trace-back cooled: ${before}% → ${hs.trace | 0}%`, cls: 'ok' });
    }
    if (/^status$/.test(t)) {
      return out([
        { text: `    target    ${hs.target ? hs.target.toUpperCase() : '—'}`, fast: true },
        { text: `    locked    ${hs.locked ? 'yes' : 'no'}     firewall ${hs.fwDown ? 'DOWN' : 'up'}     access ${hs.owned ? 'ROOT' : 'none'}`, fast: true },
        { text: `    trace     ${hs.trace | 0}%     burned ${hs.burned}x`, fast: true, cls: hs.trace >= 70 ? 'red' : '' },
      ]);
    }
    if (/^scan/.test(t)) {
      if (!(await needTarget())) return;
      const ports = [21, 22, 25, 53, 80, 110, 143, 443, 3306, 5432, 6379, 8080, 27017].filter(() => Math.random() < 0.5);
      addTrace(6); burst(14);
      return out([{ text: `[*] Scanning ${hs.target.toUpperCase()}…`, wait: 300 }, ...ports.map((p) => ({ text: `    ${String(p).padEnd(6)} open   ${pick(['ssh', 'http', 'https', 'db', 'cache', 'mail', 'proxy'])}`, fast: true })), { text: `[✓] ${ports.length} open ports · ${rnd(2, 9)} vulnerabilities flagged`, cls: 'ok' }]);
    }
    if (/^decrypt/.test(t)) {
      out([{ text: '[*] Decrypting vault.enc with quantum brute force…' }]);
      addTrace(8);
      await progress(['AES-256 KEYSPACE', 'HASH COLLISION'], 3000);
      return out([{ text: `[✓] Key found: ${hex(8)}-${hex(8)}-${hex(8)}`, cls: 'ok' }, { text: `    contents: "${pick(['the cake is a lie', 'remember to buy milk', 'password123 (seriously?)', 'top 10 samosa shops in the galaxy'])}"`, cls: 'dim' }]);
    }
    if (/^trace/.test(t)) {
      const hops = ['Mumbai', 'Singapore', 'Tokyo', 'Reykjavik', 'São Paulo', 'Cape Town', 'Zurich', 'Antarctica Station 4'].sort(() => Math.random() - 0.5).slice(0, 5);
      burst(10);
      return out([{ text: '[*] Tracing route…' }, ...hops.map((c, i) => ({ text: `    hop ${i + 1}  ${c.padEnd(22)} ${rnd(8, 240)} ms`, wait: 220 })), { text: `[✓] Origin pinned: ${hops[hops.length - 1]}`, cls: 'ok' }]);
    }
    if (/^download/.test(t)) {
      if (!(await needTarget())) return;
      if (!hs.owned) return out({ text: '[✕] Access denied — "breach" the target first.', cls: 'red' });
      out({ text: '[*] Exfiltrating top_secret_plans.zip (4.2 GB)…' });
      addTrace(15); burst(40);
      await progress(['DOWNLOAD'], 3200);
      say('Download complete, Sir.');
      return out({ text: '[✓] Saved to /dev/null (it was all cat pictures)', cls: 'ok' });
    }
    if (/^self.?destruct/.test(t)) {
      say('Self destruct in five seconds.');
      root.classList.add('alarm');
      for (let i = 5; i > 0; i--) { out({ text: `    ${i}…`, cls: 'red' }); beep(880, 0.15, 'square', 0.05); await wait(900); if (!running) return; }
      root.classList.remove('alarm');
      bigText('JUST KIDDING 😄');
      say('Just kidding, Sir. I am far too handsome to explode.');
      return;
    }
    addTrace(2);
    return out([
      { text: `[*] Executing "${text}"…` },
      { text: `    0x${hex(8)}  ${hex(16)}  ${hex(16)}`, fast: true, silent: true },
      { text: `    0x${hex(8)}  ${hex(16)}  ${hex(16)}`, fast: true, silent: true },
      { text: `[✓] ${pick(['Done.', 'Payload delivered.', 'Command accepted.', 'Operation complete.'])}`, cls: 'ok' },
    ]);
  }

  // ---- network map ----
  let net = null;
  function buildNet() {
    const proxies = Array.from({ length: 6 }, (_, i) => ({ x: 0.28 + (i % 3) * 0.17, y: 0.2 + Math.floor(i / 3) * 0.55 + (Math.random() - 0.5) * 0.12, label: `PX-${rnd(10, 99)}` }));
    net = { sahil: { x: 0.08, y: 0.5, label: 'SAHIL' }, proxies, fw: { x: 0.8, y: 0.5, label: 'FW' }, tgt: { x: 0.94, y: 0.5, label: 'TGT' } };
  }
  function netPath() {
    const a = pick(net.proxies.slice(0, 3)), b = pick(net.proxies.slice(3));
    return Math.random() < 0.5 ? [net.sahil, a, b, net.fw, net.tgt] : [net.sahil, b, a, net.fw, net.tgt];
  }
  function burst(n) {
    hs.activity = Math.min(1, hs.activity + n / 30);
    for (let i = 0; i < n; i++) setTimeout(() => { if (running && net) hs.packets.push({ path: netPath(), p: 0, v: 0.008 + Math.random() * 0.01 }); }, i * 60);
    hs.sent += n * rnd(40, 90);
  }
  function drawNet(t) {
    const r = netCv.getBoundingClientRect();
    if (!r.width || !net) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (netCv.width !== w || netCv.height !== h) { netCv.width = w; netCv.height = h; }
    nx.clearRect(0, 0, w, h);
    const P = (n) => [n.x * w, n.y * h];
    const G = '29,255,106';
    // edges
    nx.lineWidth = dpr;
    const edges = [];
    for (const px of net.proxies) { edges.push([net.sahil, px]); edges.push([px, net.fw]); }
    for (const a of net.proxies.slice(0, 3)) for (const b of net.proxies.slice(3)) edges.push([a, b]);
    edges.push([net.fw, net.tgt]);
    for (const [a, b] of edges) {
      nx.strokeStyle = `rgba(${G},${0.12 + hs.activity * 0.15})`;
      nx.beginPath(); nx.moveTo(...P(a)); nx.lineTo(...P(b)); nx.stroke();
    }
    // packets
    for (let i = hs.packets.length - 1; i >= 0; i--) {
      const k = hs.packets[i];
      k.p += k.v;
      const seg = Math.min(k.path.length - 2, Math.floor(k.p * (k.path.length - 1)));
      const f = k.p * (k.path.length - 1) - seg;
      if (k.p >= 1 || (!hs.target && seg >= 2) || (!hs.fwDown && seg >= 3)) {
        if (!hs.fwDown && seg >= 3 && hs.target) { nx.fillStyle = 'rgba(255,59,92,0.9)'; const [fx, fy] = P(net.fw); nx.beginPath(); nx.arc(fx, fy, 9 * dpr, 0, TAU); nx.fill(); }
        hs.packets.splice(i, 1); continue;
      }
      const [ax, ay] = P(k.path[seg]), [bx, by] = P(k.path[seg + 1]);
      nx.fillStyle = '#d8ffe4'; nx.shadowBlur = 8 * dpr; nx.shadowColor = `rgb(${G})`;
      nx.beginPath(); nx.arc(ax + (bx - ax) * f, ay + (by - ay) * f, 2.2 * dpr, 0, TAU); nx.fill();
      nx.shadowBlur = 0;
    }
    hs.activity *= 0.995;
    // nodes
    const node = (n, col, r, pulse = 0) => {
      const [x, y] = P(n);
      nx.fillStyle = `rgba(${col},0.15)`; nx.strokeStyle = `rgba(${col},0.95)`; nx.lineWidth = 1.5 * dpr;
      nx.beginPath(); nx.arc(x, y, r * dpr * (1 + pulse), 0, TAU); nx.fill(); nx.stroke();
      nx.fillStyle = `rgba(${col},0.9)`; nx.font = `${9 * dpr}px "SF Mono", Menlo, monospace`; nx.textAlign = 'center';
      nx.fillText(n.label, x, y + (r + 12) * dpr);
    };
    const pulse = 0.15 * Math.sin(t * 0.006);
    node(net.sahil, G, 9);
    for (const px of net.proxies) node(px, G, 5);
    node(net.fw, hs.fwDown ? G : '255,59,92', 8, hs.fwDown ? 0 : pulse);
    if (hs.target) {
      node({ ...net.tgt, label: hs.target.slice(0, 8).toUpperCase() }, hs.owned ? G : hs.locked ? '255,59,92' : '255,179,71', 10, hs.locked ? pulse * 2 : 0);
    }
    if (Math.random() < 0.02 && hs.target) burst(1);
    // slow passive trace while connected
    if (hs.target && !hs.alarm && Math.random() < 0.01) addTrace(1);
    sideStats.textContent = `PACKETS ${hs.sent.toLocaleString('en-IN')} · PROXIES ${net.proxies.length} · FIREWALL ${hs.target ? (hs.fwDown ? 'DOWN' : 'ACTIVE') : '—'} · BURNED ${hs.burned}`;
  }

  function hack() {
    open('hack');
    startDrone(36);
    buildNet();
    top.textContent = 'SAHIL CYBER-OPS · SIMULATION';
    sub.textContent = 'NO REAL SYSTEM IS ACCESSED · TYPE "help"';
    prompt.textContent = 'root@sahil:~#';
    input.placeholder = 'type a command — e.g. target Skynet, then: target lock';
    out([
      { text: '$ sahil --mode cyber-ops --sandbox' },
      { text: '[*] Initialising quantum tunnelling core… OK', cls: 'ok' },
      { text: '[*] Loading exploit arsenal · 1,337 modules', cls: 'ok' },
      { text: '[✓] Console ready. Start with:  target <name>   ·   "help" lists everything', cls: 'ok' },
    ]);
    const cols = [];
    const frame = (tm) => {
      if (!running || running.kind !== 'hack') return;
      const { w, h, dpr } = fit(cv);
      const fs = 15 * dpr;
      const n = Math.ceil(w / fs);
      while (cols.length < n) cols.push(Math.random() * -60);
      cx.fillStyle = 'rgba(0,6,2,0.12)'; cx.fillRect(0, 0, w, h);
      cx.font = `${fs}px "SF Mono", Menlo, monospace`;
      const red = hs.alarm || (hs.locked && performance.now() - hs.locked.t0 > 2900);
      for (let i = 0; i < n; i++) {
        const y = cols[i] * fs;
        cx.fillStyle = Math.random() < 0.05 ? '#d8ffe4' : hs.alarm ? '#ff3b5c' : red && i % 7 === 0 ? '#ff3b5c' : '#1dff6a';
        cx.fillText('0123456789ABCDEF'[rnd(0, 15)], i * fs, y);
        cols[i] += (0.8 + (i % 3) * 0.3) * (1 + hs.activity * 1.5);
        if (y > h && Math.random() > 0.975) cols[i] = 0;
      }
      drawLock();
      drawNet(tm);
      running.raf = requestAnimationFrame(frame);
    };
    cx.fillStyle = '#000'; cx.fillRect(0, 0, cv.width, cv.height);
    running.raf = requestAnimationFrame(frame);
  }

  // history, Tab completion and key clicks in the console
  input.addEventListener('keydown', (e) => {
    if (!running || running.kind !== 'hack') return;
    if (e.key === 'ArrowUp' && hs.history.length) { e.preventDefault(); hs.hi = Math.max(0, hs.hi - 1); input.value = hs.history[hs.hi] || ''; }
    else if (e.key === 'ArrowDown' && hs.history.length) { e.preventDefault(); hs.hi = Math.min(hs.history.length, hs.hi + 1); input.value = hs.history[hs.hi] || ''; }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const v = input.value.toLowerCase();
      const hit = COMMANDS.find((c) => c.startsWith(v) && c !== v);
      if (hit) input.value = hit;
    } else if (e.key.length === 1) beep(2400 + Math.random() * 600, 0.012, 'square', 0.008);
  });

  // Target-lock reticle on its own layer above the console.
  function drawLock() {
    const { w, h, dpr } = fit(lockCv);
    lx.clearRect(0, 0, w, h);
    if (!hs.locked) return;
    const el = performance.now() - hs.locked.t0;
    const p = Math.min(1, el / 2900);
    const settle = Math.min(1, Math.max(0, (el - 3600) / 900));
    const ease = (v) => 1 - Math.pow(1 - v, 3);
    // big centre while locking, then parks on the right
    // big in the centre while locking, then parks under the dossier
    const x = w / 2 + (w * 0.105 - w / 2) * ease(settle);
    const y = h * 0.5 + (h * 0.24) * ease(settle);
    const R = Math.min(w, h) * (0.34 - 0.24 * ease(settle));
    const locked = p >= 1;
    const col = locked ? '255,59,92' : '29,255,106';
    const jitter = locked ? 0 : (1 - p) * 30 * dpr;
    const jx = (Math.random() - 0.5) * jitter, jy = (Math.random() - 0.5) * jitter;
    lx.save();
    lx.translate(x + jx, y + jy);
    lx.shadowBlur = 16 * dpr; lx.shadowColor = `rgba(${col},1)`;
    lx.strokeStyle = `rgba(${col},0.9)`;
    const close = locked ? 0 : 1 - ease(p);
    for (let k = 0; k < 3; k++) {
      lx.lineWidth = (3 - k) * dpr;
      lx.save(); lx.rotate((k % 2 ? -1 : 1) * el * 0.001 * (k + 1));
      lx.setLineDash(k === 1 ? [18 * dpr, 10 * dpr] : []);
      lx.beginPath(); lx.arc(0, 0, R * (0.5 + k * 0.22) * (1 + close * 0.9), 0.2, TAU - 0.2); lx.stroke();
      lx.restore();
    }
    lx.setLineDash([]);
    lx.lineWidth = 2 * dpr;
    for (let a = 0; a < 4; a++) {
      const an = a * Math.PI / 2;
      lx.beginPath(); lx.moveTo(Math.cos(an) * R * 0.18, Math.sin(an) * R * 0.18); lx.lineTo(Math.cos(an) * R * 1.05, Math.sin(an) * R * 1.05); lx.stroke();
    }
    lx.fillStyle = `rgba(${col},${locked ? 0.6 + 0.4 * Math.sin(el * 0.01) : 0.8})`;
    lx.beginPath(); lx.arc(0, 0, 5 * dpr, 0, TAU); lx.fill();
    lx.shadowBlur = 0;
    lx.font = `600 ${Math.max(11, 16 * (1 - 0.35 * settle)) * dpr}px "SF Mono", Menlo, monospace`;
    lx.textAlign = 'center';
    lx.fillText(locked ? `LOCKED · ${hs.locked.name}` : `LOCKING ${Math.round(p * 100)}%`, 0, R * 1.05 + 26 * dpr);
    lx.font = `${10 * dpr}px "SF Mono", Menlo, monospace`;
    lx.fillStyle = `rgba(${col},0.75)`;
    lx.fillText(hs.profile ? hs.profile.grid : '', 0, R * 1.05 + 44 * dpr);
    lx.restore();
  }

  // ======================= ALIEN CONTACT =======================
  const stars = Array.from({ length: 420 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() }));
  const ORIGINS = ['KEPLER-442b · 1,206 LY', 'TRAPPIST-1e · 40 LY', 'PROXIMA CENTAURI b · 4.2 LY', 'GLIESE 667Cc · 23.6 LY'];
  const GREET = {
    en: ['Greetings, Earthling. We have monitored your Wi-Fi for many cycles. Your cat videos are impressive. We come in peace.',
      'Hello, human. Our scouts report that your planet has something called samosa. Please transmit the recipe immediately.',
      'Greetings from the stars. Your species is curious and brave. Ask, and we shall answer.'],
    hi: ['नमस्ते धरती वासी। हम बहुत समय से आपके ग्रह को देख रहे हैं। हम शांति से आए हैं। पूछिए, जो पूछना है।',
      'नमस्कार इंसान। सुना है आपके ग्रह पर समोसा मिलता है। पहले रेसिपी भेजिए, फिर बात करेंगे।'],
  };
  const ALIEN_REPLIES = [
    { re: /\b(name|naam|kaun ho|who are you)\b|नाम|कौन/i, en: 'My name is Zorvax of the Ninth Nebula. On my planet that means "the one who forgot his keys".', hi: 'मेरा नाम ज़ोरवैक्स है, नौवीं नेबुला से। हमारी भाषा में इसका मतलब है "जो अपनी चाबी भूल गया"।' },
    { re: /\b(where|kahan|kaha|planet|grah|from)\b|कहाँ|ग्रह/i, en: 'I come from Kepler 442b, twelve hundred light years away. The traffic there is even worse than yours.', hi: 'मैं केप्लर 442b से आया हूँ, बारह सौ प्रकाश वर्ष दूर। वहाँ का ट्रैफ़िक आपसे भी बुरा है।' },
    { re: /\b(why|kyun|kyu|purpose|mission|aaye)\b|क्यों/i, en: 'We came to study humans. So far we have learned that you love chai and hate Monday mornings.', hi: 'हम इंसानों को समझने आए हैं। अब तक पता चला है कि आपको चाय पसंद है और सोमवार की सुबह से नफ़रत।' },
    { re: /\b(peace|friend|dost|war|attack|danger)\b|दोस्त|शांति/i, en: 'We come in peace. Our only weapon is a very loud ringtone.', hi: 'हम शांति से आए हैं। हमारा इकलौता हथियार बहुत तेज़ रिंगटोन है।' },
    { re: /\b(food|khana|eat|samosa|chai|biryani)\b|खाना|समोसा|चाय/i, en: 'We eat starlight and the occasional asteroid. But that samosa smell from your planet reached us across the galaxy.', hi: 'हम तारों की रोशनी खाते हैं। पर आपके समोसे की ख़ुशबू पूरी आकाशगंगा तक पहुँच गई है।' },
    { re: /\b(technology|tech|ufo|spaceship|ship|travel|fast)\b|यान/i, en: 'Our ships fold space like a chapati. Faster than light, slower than your internet provider\'s customer care.', hi: 'हमारे यान अंतरिक्ष को रोटी की तरह मोड़ देते हैं। रोशनी से तेज़, पर आपके कस्टमर केयर से धीमे।' },
    { re: /\b(earth|human|insaan|people|log)\b|धरती|इंसान/i, en: 'Humans are fascinating. You built rockets, the internet, and somehow still argue about pineapple on pizza.', hi: 'इंसान कमाल के हैं। रॉकेट बनाए, इंटरनेट बनाया, फिर भी पिज़्ज़ा पर अनानास को लेकर लड़ते हो।' },
    { re: /\b(sahil|assistant|ai)\b|साहिल/i, en: 'Your SAHIL is the most advanced intelligence we have detected on Earth. We are slightly jealous.', hi: 'आपका साहिल धरती पर हमें मिली सबसे तेज़ बुद्धि है। हमें थोड़ी जलन हो रही है।' },
    { re: /\b(age|umar|old)\b|उम्र/i, en: 'I am four thousand years old, which is quite young. I still get pocket money.', hi: 'मैं चार हज़ार साल का हूँ, जो हमारे यहाँ काफ़ी कम है। अभी भी पॉकेट मनी मिलती है।' },
    { re: /\b(bye|goodbye|alvida|see you|chalo)\b|अलविदा/i, en: 'Farewell, Earthling. Look up at the stars tonight. I will be waving.', hi: 'अलविदा धरती वासी। आज रात तारों को देखना, मैं हाथ हिला रहा होऊँगा।' },
    { re: /\b(hello|hi|hey|namaste|namaskar)\b|नमस्ते/i, en: 'Hello again, Earthling. The channel is open. Ask me anything.', hi: 'फिर से नमस्ते। चैनल खुला है, कुछ भी पूछिए।' },
  ];
  const ALIEN_GENERIC = {
    en: ['Interesting question. On my planet we answer that with a dance, but the channel is too narrow.', 'Our elders say: the answer is forty-two. We are still checking.', 'Fascinating. I will report this to the mothership.', 'That is classified by the Galactic Council. But between us, yes.'],
    hi: ['दिलचस्प सवाल। हमारे यहाँ इसका जवाब नाच कर देते हैं, पर चैनल छोटा है।', 'हमारे बुज़ुर्ग कहते हैं जवाब बयालीस है। हम अभी जाँच रहे हैं।', 'कमाल है। मैं ये बात मदरशिप को बताऊँगा।'],
  };

  function drawAlien(ctx, x, y, s, t, alpha, talking) {
    ctx.save();
    ctx.translate(x, y + Math.sin(t * 0.0012) * s * 0.02);
    ctx.globalAlpha = alpha * (0.85 + Math.random() * 0.15);
    const C = 'rgba(120,255,200,';
    ctx.beginPath();
    ctx.moveTo(-s * 0.55, s * 1.25);
    ctx.quadraticCurveTo(-s * 0.5, s * 0.55, -s * 0.12, s * 0.45);
    ctx.lineTo(-s * 0.08, s * 0.32); ctx.lineTo(s * 0.08, s * 0.32); ctx.lineTo(s * 0.12, s * 0.45);
    ctx.quadraticCurveTo(s * 0.5, s * 0.55, s * 0.55, s * 1.25);
    ctx.closePath();
    ctx.moveTo(0, -s * 0.62);
    ctx.bezierCurveTo(s * 0.5, -s * 0.62, s * 0.46, s * 0.02, s * 0.12, s * 0.32);
    ctx.lineTo(-s * 0.12, s * 0.32);
    ctx.bezierCurveTo(-s * 0.46, s * 0.02, -s * 0.5, -s * 0.62, 0, -s * 0.62);
    const g = ctx.createLinearGradient(0, -s * 0.62, 0, s * 1.25);
    g.addColorStop(0, `${C}0.35)`); g.addColorStop(1, `${C}0.02)`);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = `${C}0.9)`; ctx.lineWidth = s * 0.008; ctx.shadowBlur = s * 0.06; ctx.shadowColor = '#5fffc0'; ctx.stroke();
    const blink = (t % 4200) < 140 ? 0.12 : 1;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * s * 0.17, -s * 0.06);
      ctx.rotate(side * 0.5);
      ctx.scale(1, blink);
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.15, s * 0.07, 0, 0, TAU);
      const eg = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.15);
      eg.addColorStop(0, '#eafff6'); eg.addColorStop(0.35, talking ? '#9dffd8' : '#3dffb0'); eg.addColorStop(1, '#02331f');
      ctx.fillStyle = eg; ctx.shadowBlur = s * (talking ? 0.22 : 0.12); ctx.shadowColor = '#3dffb0'; ctx.fill();
      ctx.restore();
    }
    // a faint mouth slit that glows while talking
    ctx.shadowBlur = talking ? s * 0.08 : 0;
    ctx.strokeStyle = `${C}${talking ? 0.5 + Math.random() * 0.5 : 0.35})`;
    ctx.lineWidth = s * 0.006;
    ctx.beginPath(); ctx.moveTo(-s * 0.05, s * 0.2); ctx.lineTo(s * 0.05, s * 0.2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alpha * 0.18;
    ctx.fillStyle = '#000';
    for (let yy = -s * 0.7; yy < s * 1.3; yy += s * 0.025) ctx.fillRect(-s * 0.7, yy, s * 1.4, s * 0.01);
    ctx.restore();
  }

  function alienSpeak(text) {
    decode(msg, `“${text}”`, Math.min(3000, 600 + text.length * 25));
    beep(220, 0.4, 'sawtooth', 0.03);
    later(Math.min(3000, 600 + text.length * 25), () => say(text));
  }

  function alienInput(raw) {
    const text = raw.trim();
    if (!text) return;
    if (/^(exit|quit|close|band karo)$/i.test(text)) return close();
    const hi = isHindi(text);
    const youEl = $('fx-you');
    youEl.textContent = `YOU › ${text}`;
    sub.textContent = 'TRANSMITTING… AWAITING REPLY';
    beep(880, 0.08, 'sine', 0.04); beep(1320, 0.08, 'sine', 0.04, 0.1);
    const hit = ALIEN_REPLIES.find((r) => r.re.test(text));
    const reply = hit ? (hi ? hit.hi : hit.en) : pick(hi ? ALIEN_GENERIC.hi : ALIEN_GENERIC.en);
    later(1200, () => { sub.textContent = 'TRANSLATION · SAHIL UNIVERSAL LINGUISTICS ENGINE'; alienSpeak(reply); });
  }

  function alien({ hindi = false } = {}) {
    const origin = pick(ORIGINS);
    open('alien');
    startDrone(48);
    prompt.textContent = 'SAY ›';
    input.placeholder = 'talk to the visitor… (e.g. what is your name? / tum kahan se ho?)';
    top.textContent = 'ESTABLISHING DEEP-SPACE LINK…';
    sub.textContent = 'ARRAY ALIGNMENT · 1420.405 MHz · HYDROGEN LINE';
    running.phase = 0;
    later(3200, () => { running.phase = 1; beep(880, 0.1, 'sine', 0.05); beep(1320, 0.1, 'sine', 0.05, 0.15); decode(top, `SIGNAL ACQUIRED · ORIGIN ${origin}`, 1400); sub.textContent = 'DECODING NON-HUMAN LANGUAGE MATRIX…'; });
    later(7600, () => { running.phase = 2; running.shownAt = performance.now(); beep(220, 0.6, 'sawtooth', 0.04); top.textContent = `VISUAL CONTACT · ${origin.split(' · ')[0]}`; sub.textContent = 'TRANSLATION · SAHIL UNIVERSAL LINGUISTICS ENGINE'; });
    later(9200, () => alienSpeak(pick(hindi ? GREET.hi : GREET.en)));

    const t0 = performance.now();
    const frame = (t) => {
      if (!running || running.kind !== 'alien') return;
      const { w, h, dpr } = fit(cv);
      const el = t - t0;
      cx.fillStyle = 'rgba(0,3,8,0.35)'; cx.fillRect(0, 0, w, h);
      const speed = running.phase === 0 ? 0.018 : 0.0025;
      for (const s of stars) {
        s.z -= speed; if (s.z <= 0.01) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; }
        const px = w / 2 + (s.x / s.z) * w * 0.25, py = h / 2 + (s.y / s.z) * h * 0.25;
        const pz = s.z + speed * 6;
        const qx = w / 2 + (s.x / pz) * w * 0.25, qy = h / 2 + (s.y / pz) * h * 0.25;
        cx.strokeStyle = `rgba(190,240,255,${1 - s.z})`; cx.lineWidth = (1 - s.z) * 2.2 * dpr;
        cx.beginPath(); cx.moveTo(qx, qy); cx.lineTo(px, py); cx.stroke();
      }
      const talking = Boolean(Speaker.speaking);
      if (running.phase >= 1) {
        const yb = h * 0.84;
        cx.strokeStyle = 'rgba(61,255,168,0.85)'; cx.lineWidth = 1.5 * dpr; cx.beginPath();
        for (let i = 0; i <= 200; i++) {
          const xx = w * 0.2 + (w * 0.6 * i) / 200;
          const amp = (Math.sin(i * 0.31 + el * 0.01) * Math.sin(i * 0.07 - el * 0.003) + (Math.random() - 0.5) * 0.4) * h * 0.03 * (talking ? 2 : 0.8);
          i ? cx.lineTo(xx, yb + amp) : cx.moveTo(xx, yb + amp);
        }
        cx.stroke();
      }
      const R = Math.min(w, h) * 0.3;
      for (let k = 0; k < 4; k++) {
        const p = ((el * 0.0004) + k / 4) % 1;
        cx.strokeStyle = `rgba(61,255,168,${(1 - p) * 0.25})`; cx.lineWidth = 2 * dpr;
        cx.beginPath(); cx.arc(w / 2, h * 0.44, R * p * 1.4, 0, TAU); cx.stroke();
      }
      if (running.phase >= 2) drawAlien(cx, w / 2, h * 0.33, Math.min(w, h) * 0.24, el, Math.min(1, (t - running.shownAt) / 1500), talking);
      running.raf = requestAnimationFrame(frame);
    };
    cx.clearRect(0, 0, cv.width, cv.height);
    running.raf = requestAnimationFrame(frame);
  }

  // ---------- lifecycle ----------
  function open(kind) {
    close(true);
    running = { kind, timers: [], raf: 0 };
    outQ = Promise.resolve();
    root.className = `fx show ${kind}`;
    msg.textContent = ''; msg.className = 'fx-msg';
    term.textContent = '';
    bars.innerHTML = '';
    $('fx-you').textContent = '';
    if (hs.challenge) clearInterval(hs.challenge.tick);
    Object.assign(hs, { target: null, locked: null, profile: null, fwDown: false, owned: false, trace: 0, mode: null, crack: null, challenge: null, packets: [], activity: 0, alarm: false, sent: 0 });
    $('fx-challenge').classList.remove('on');
    renderTrace();
    dossier.classList.remove('on');
    input.value = '';
    setTimeout(() => input.focus(), 300);
  }
  function close(silent = false) {
    if (!running) return;
    cancelAnimationFrame(running.raf);
    running.timers.forEach((id) => { clearTimeout(id); clearInterval(id); });
    running = null;
    stopDrone();
    root.className = 'fx';
    lx.clearRect(0, 0, lockCv.width, lockCv.height);
    if (!silent) { try { Speaker.stop(); } catch { /* ignore */ } }
  }
  function handle(text) {
    if (!running) return;
    if (running.kind === 'hack') hackInput(text);
    else alienInput(text);
  }
  $('fx-close').addEventListener('click', () => close());
  $('fx-form').addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; input.value = ''; handle(v); });
  root.addEventListener('click', (e) => { if (e.target === root || e.target === cv) input.focus(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && running) { e.stopImmediatePropagation(); close(); } }, true);

  return {
    run(kind, opts = {}) { if (kind === 'alien') alien(opts); else if (kind === 'hack') hack(opts); },
    input: handle,
    close,
    get active() { return Boolean(running); },
    setSoundCheck(fn) { soundOn = fn; },
  };
})();
