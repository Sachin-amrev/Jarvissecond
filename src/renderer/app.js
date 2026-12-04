'use strict';
// SAHIL HUD controller: voice state machine, command flow, dashboard.
(() => {
  const api = window.sahil;
  const $ = (id) => document.getElementById(id);

  const S = {
    settings: null,
    status: null,
    active: false, // in a voice conversation (no wake word needed)
    busy: false, // a command is being processed
    micOn: false,
    confirm: null, // { id } while a permission prompt is open
    convTimer: null,
    pendingSleep: false,
    suppressSpeech: false,
    onDelta: null,
    mode: 'standby',
    miniOpen: false,
  };

  const LATIN_WAKE = /\b(sahil|saahil|sahel|sahill|saheel)\b/i;
  const HINDI_WAKE = /साहिल|साहील|साहेल/;
  const hasWake = (t) => LATIN_WAKE.test(t) || HINDI_WAKE.test(t);
  const afterWake = (t) => t.replace(/^.*?(sahil|saahil|sahel|sahill|saheel|साहिल|साहील|साहेल)[\s,.!?:।-]*/i, '').trim();
  const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
  const isHindi = (t) => /[ऀ-ॿ]/.test(t);
  const title = () => (S.settings && S.settings.userTitle) || 'Sir';

  // ---------------- UI helpers ----------------
  const MODES = {
    standby: { hud: 'standby', core: 'STANDBY' },
    listening: { hud: 'listening', core: 'LISTENING', label: 'I’M LISTENING…' },
    recording: { hud: 'recording', core: 'RECEIVING', label: 'VOICE DETECTED' },
    transcribing: { hud: 'recording', core: 'DECODING', label: 'DECODING SPEECH…' },
    thinking: { hud: 'thinking', core: 'PROCESSING', label: 'PROCESSING REQUEST…' },
    speaking: { hud: 'speaking', core: 'RESPONDING', label: 'RESPONDING' },
    error: { hud: 'error', core: 'ERROR', label: 'SYSTEM ALERT' },
    offline: { hud: 'offline', core: 'MIC OFFLINE', label: 'MICROPHONE OFFLINE — TYPE A COMMAND' },
  };

  const BUBBLE = {
    standby: 'Standby', listening: 'Listening', recording: 'Hearing you', transcribing: 'Decoding',
    thinking: 'Thinking', speaking: 'Speaking', error: 'Alert', offline: 'Mic offline',
  };

  // ---------------- themes ----------------
  const THEMES = [
    { id: 'nexus', name: 'NEXUS' },
    { id: 'sentinel', name: 'SENTINEL' },
    { id: 'reactor', name: 'REACTOR' },
    { id: 'circuit', name: 'CIRCUIT' },
    { id: 'workshop', name: 'WORKSHOP' },
  ];
  const COMMANDS = [
    { label: 'Chrome', short: 'CHRM', cmd: 'open chrome' },
    { label: 'YouTube', short: 'YTUB', cmd: 'open youtube' },
    { label: 'Google', short: 'GOOG', cmd: 'open google' },
    { label: 'VS Code', short: 'CODE', cmd: 'open vs code' },
    { label: 'Notepad', short: 'NOTE', cmd: 'open notepad' },
    { label: 'Gmail', short: 'MAIL', cmd: 'open gmail' },
    { label: 'What time is it', short: 'TIME', cmd: 'what time is it' },
    { label: 'Screenshot', short: 'SHOT', cmd: 'take a screenshot' },
    { label: 'System report', short: 'STAT', cmd: 'system status report' },
    { label: 'Close Chrome', short: 'X·CHRM', cmd: 'close chrome' },
    { label: 'Clear memory', short: 'RESET', cmd: 'new conversation' },
    { label: 'Next theme', short: 'THEME', cmd: '__theme__' },
  ];

  function runShortcut(c) {
    SFX.click();
    if (c.cmd === '__theme__') cycleTheme(); else runCommand(c.cmd);
  }

  function buildRing() {
    const el = $('ring-cmds');
    el.innerHTML = '';
    COMMANDS.forEach((c, i) => {
      const a = -Math.PI / 2 + ((i + 0.5) / COMMANDS.length) * Math.PI * 2;
      const b = document.createElement('button');
      b.textContent = c.short;
      b.title = c.label;
      b.style.left = `${50 + Math.cos(a) * 41.5}%`;
      b.style.top = `${50 + Math.sin(a) * 41.5}%`;
      b.addEventListener('click', (e) => { e.stopPropagation(); runShortcut(c); });
      el.appendChild(b);
    });
  }

  // Circuit lines from the core out to clickable command nodes.
  function layoutCircuit() {
    if (document.body.dataset.theme !== 'circuit') return;
    const layer = $('circuit-layer');
    const svg = $('circuit-svg');
    const cr = document.querySelector('.center').getBoundingClientRect();
    const wr = $('core-wrap').getBoundingClientRect();
    if (!cr.width || !wr.width) return;
    layer.querySelectorAll('.circuit-node').forEach((n) => n.remove());
    const cx = wr.left - cr.left + wr.width / 2;
    const cy = wr.top - cr.top + wr.height / 2;
    const r = wr.width * 0.47;
    const half = Math.ceil(COMMANDS.length / 2);
    const span = Math.min(cr.height * 0.78, wr.height * 1.25);
    const NS = 'http://www.w3.org/2000/svg';
    svg.innerHTML = '';
    const add = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); svg.appendChild(n); };
    [[COMMANDS.slice(0, half), -1], [COMMANDS.slice(half), 1]].forEach(([list, side]) => {
      const nodeX = side < 0 ? Math.min(cx - r - 60, 150) : Math.max(cx + r + 60, cr.width - 150);
      list.forEach((c, i) => {
        const ny = cy - span / 2 + ((i + 0.5) * span) / list.length;
        const ang = Math.asin(Math.max(-0.85, Math.min(0.85, (ny - cy) / (span * 0.75))));
        const sx = cx + side * Math.cos(ang) * r;
        const sy = cy + Math.sin(ang) * r;
        const p1x = sx + side * 22;
        let p2x = p1x + side * Math.abs(ny - sy);
        if ((side < 0 && p2x < nodeX + 20) || (side > 0 && p2x > nodeX - 20)) p2x = nodeX - side * 20;
        add('path', { d: `M${sx},${sy} L${p1x},${sy} L${p2x},${ny} L${nodeX},${ny}` });
        svg.lastChild.style.animationDelay = `${-i * 0.2}s`;
        add('circle', { cx: sx, cy: sy, r: 3 });
        add('circle', { cx: nodeX, cy: ny, r: 5, class: 'hollow' });
        const b = document.createElement('button');
        b.className = `circuit-node ${side < 0 ? 'left' : 'right'}`;
        b.textContent = c.label;
        b.style.left = `${nodeX + side * 10}px`;
        b.style.top = `${ny}px`;
        b.addEventListener('click', () => runShortcut(c));
        layer.appendChild(b);
      });
    });
  }

  function buildFingerprint() {
    // whorl: nested loops that open towards the bottom, with ridge breaks
    let html = '<defs><clipPath id="fpclip"><ellipse cx="50" cy="60" rx="40" ry="54"/></clipPath></defs><g clip-path="url(#fpclip)">';
    for (let i = 0; i < 13; i++) {
      const rx = 3 + i * 3.4, ry = 4.5 + i * 4.3, cx = 50 + Math.sin(i * 0.9) * 1.2, cy = 54 + i * 0.9;
      const open = 0.35 - i * 0.012;
      const a0 = Math.PI / 2 + open, a1 = Math.PI / 2 - open + Math.PI * 2;
      const pt = (a) => `${(cx + Math.cos(a) * rx).toFixed(1)},${(cy + Math.sin(a) * ry).toFixed(1)}`;
      html += `<path d="M${pt(a0)} A${rx},${ry} 0 1 1 ${pt(a1)}" stroke-dasharray="${14 + (i * 7) % 23} ${2 + (i % 4)}"/>`;
    }
    for (let k = 0; k < 6; k++) {
      const y0 = 92 + k * 4.5;
      html += `<path d="M${14 + k * 2},${y0} Q50,${y0 - 10 + k} ${86 - k * 2},${y0}" stroke-dasharray="${20 + k * 5} 3"/>`;
    }
    html += '</g>';
    html += '<rect class="scanbar" x="0" y="2" width="100" height="3"/>';
    $('fingerprint').innerHTML = html;
  }

  function themeTransition(id) {
    const t = THEMES.find((x) => x.id === id) || THEMES[0];
    const el = $('transition');
    $('transition-name').textContent = t.name;
    el.classList.remove('run'); void el.offsetWidth; el.classList.add('run');
    SFX.process();
    setTimeout(() => {
      applyTheme(id);
      const lay = document.querySelector('.layout');
      lay.classList.remove('glitch'); void lay.offsetWidth; lay.classList.add('glitch');
      HUD.shock();
      SFX.activate();
    }, 380);
  }

  function applyTheme(id) {
    const t = THEMES.find((x) => x.id === id) || THEMES[0];
    document.body.dataset.theme = t.id;
    HUD.setTheme(t.id);
    $('theme-name').textContent = t.name;
    requestAnimationFrame(() => requestAnimationFrame(layoutCircuit));
    return t;
  }

  async function cycleTheme() {
    const i = THEMES.findIndex((t) => t.id === S.settings.theme);
    const next = THEMES[(i + 1) % THEMES.length];
    const { settings } = await api.saveSettings({ theme: next.id });
    S.settings = settings;
    themeTransition(next.id);
  }

  function standbyLabel() {
    if (!S.micOn) return MODES.offline.label;
    return S.settings && S.settings.wakeWordEnabled ? 'SAY “HELLO SAHIL”' : 'PRESS TALK OR ⌘/CTRL + SHIFT + SPACE';
  }

  function setMode(mode) {
    if (mode === 'standby' && !S.micOn) mode = 'offline';
    S.mode = mode;
    const m = MODES[mode];
    HUD.setState(m.hud);
    $('core-mode').textContent = m.core;
    $('state-label').textContent = m.label || standbyLabel();
    document.body.dataset.state = mode;
    api.sendUiState({ mode, label: m.core });
    $('bubble-text').textContent = BUBBLE[mode] || 'Standby';
    $('fp-status').textContent = m.core;
    $('btn-talk').classList.toggle('live', S.active);
    $('btn-talk').textContent = S.active ? 'END' : 'TALK';
    renderStatus();
  }

  function restMode() {
    if (S.confirm) return setMode('listening');
    if (S.busy) return setMode('thinking');
    setMode(S.active ? 'listening' : 'standby');
  }

  function flashError() {
    setMode('error');
    setTimeout(() => { if (S.mode === 'error') restMode(); }, 1800);
  }

  let toastTimer;
  function toast(text, { error = false, linkText, onLink, ms = 4000 } = {}) {
    const el = $('toast');
    el.textContent = text;
    el.classList.toggle('error', error);
    if (linkText) {
      const a = document.createElement('a');
      a.textContent = ` ${linkText}`;
      a.addEventListener('click', onLink);
      el.appendChild(a);
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  const term = $('terminal');
  function termLog(level, message, at = Date.now()) {
    const row = document.createElement('div');
    const time = document.createElement('span');
    time.className = 't-time';
    time.textContent = new Date(at).toLocaleTimeString('en-GB');
    const msg = document.createElement('span');
    msg.className = `lv-${level}`;
    const prefix = { user: '> ', sahil: '◆ ', exec: '⚡ ', warn: '! ', error: '✖ ', sys: '· ' }[level] || '';
    msg.textContent = prefix + message;
    row.append(time, msg);
    term.appendChild(row);
    while (term.children.length > 250) term.firstChild.remove();
    term.scrollTop = term.scrollHeight;
  }

  function addHistory(who, text) {
    if (!text) return;
    const h = $('history');
    const d = document.createElement('div');
    d.className = `msg ${who}`;
    const small = document.createElement('small');
    small.textContent = `${who === 'u' ? 'YOU' : 'SAHIL'} · ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    d.append(small, document.createTextNode(text));
    h.appendChild(d);
    while (h.children.length > 100) h.firstChild.remove();
    h.scrollTop = h.scrollHeight;
  }

  const transcriptEl = $('transcript').querySelector('.txt');
  const responseEl = $('response').querySelector('.txt');
  function showTranscript(t) { transcriptEl.textContent = t; }
  function showResponse(t, typing = false) {
    responseEl.textContent = t;
    if (S.miniOpen && !typing) api.sendUiState({ text: t.length > 140 ? `${t.slice(0, 140)}…` : t });
    responseEl.classList.toggle('typing', typing);
    responseEl.scrollTop = responseEl.scrollHeight;
  }

  // ---------------- conversation timing ----------------
  function armTimeout() {
    clearTimeout(S.convTimer);
    if (!S.active || S.busy || Speaker.speaking || S.confirm) return;
    const sec = (S.settings && S.settings.conversationTimeoutSec) || 25;
    S.convTimer = setTimeout(() => deactivate(true), sec * 1000);
  }

  function activate({ greet = false, sourceText = '' } = {}) {
    S.active = true;
    SFX.activate();
    HUD.shock();
    if (greet) {
      const msg = isHindi(sourceText) ? `नमस्ते ${title()}, मैं आपकी क्या मदद कर सकता हूँ?` : `Hello ${title()}, how can I help you?`;
      showResponse(msg);
      addHistory('a', msg);
      termLog('sahil', msg);
      speak(msg);
    } else {
      setMode('listening');
      armTimeout();
    }
  }

  function deactivate(timedOut = false) {
    clearTimeout(S.convTimer);
    if (!S.active) return;
    S.active = false;
    SFX.deactivate();
    if (timedOut) termLog('sys', 'Conversation idle — returning to standby.');
    setMode('standby');
  }

  function speak(text) {
    if (S.suppressSpeech) return;
    Speaker.say(text); // fires `end` when done (immediately if voice output is muted)
  }

  function afterSpeech() {
    if (S.pendingSleep) { S.pendingSleep = false; deactivate(); return; }
    restMode();
    armTimeout();
  }

  // ---------------- commands ----------------
  const intentStrip = (t) => t.replace(/^\s*(?:(?:hello|hi|hey|ok|okay)[\s,]+)?(?:sahil|saahil|sahel|साहिल)[\s,.!:-]*/i, '').trim() || t;
  async function runCommand(text, { fromVoice = false } = {}) {
    text = String(text || '').trim();
    if (!text) return;
    // While a show is open, everything said or typed goes to it.
    if (FX.active) { FX.input(intentStrip(text)); return; }
    if (S.busy) { toast('Still working on the previous request…'); return; }
    S.busy = true;
    S.suppressSpeech = false;
    clearTimeout(S.convTimer);
    Speaker.stop();
    showTranscript(text);
    addHistory('u', text);
    showResponse('', true);
    setMode('thinking');
    SFX.process();

    let live = '';
    const chunker = new SentenceChunker((s) => { if (!S.suppressSpeech) Speaker.enqueue(s); });
    Speaker.open();
    S.onDelta = (d) => {
      live += d;
      showResponse(live, true);
      chunker.push(d);
    };

    let res;
    try {
      res = await api.process(text);
    } catch (err) {
      res = { reply: `Internal error: ${err.message}`, error: true };
    }
    S.onDelta = null;

    let finalText = live;
    if (res.streamed) {
      chunker.flush();
      if (!live.trim() && res.reply) { finalText = res.reply; if (!S.suppressSpeech) Speaker.enqueue(res.reply); }
    } else {
      finalText = res.reply || '';
      if (!S.suppressSpeech) Speaker.enqueue(finalText);
    }
    showResponse(finalText || '—', false);
    responseEl.classList.remove('flash'); void responseEl.offsetWidth; responseEl.classList.add('flash');
    addHistory('a', finalText);

    if (res.error) {
      SFX.error();
      flashError();
      if (/Settings/.test(res.reply)) toast(res.reply, { error: true, linkText: 'Open Settings', onLink: openSettings, ms: 7000 });
    } else if (res.kind === 'action' && res.result) {
      if (res.result.ok) { SFX.exec(); HUD.shock([61, 255, 168]); } else SFX.error();
      holoCard(CARD_TITLES[res.action] || 'COMMAND', finalText, res.result.ok);
      if (res.result.file) screenshotToast(res.result.file);
    }
    if (!res.error && (res.kind === 'offline' || res.kind === 'briefing' || res.streamed) && finalText.length > 3) holoCard(res.kind === 'briefing' ? 'DAILY BRIEFING' : /^(That comes to|जवाब है)/.test(finalText) ? 'COMPUTATION' : 'ANALYSIS', finalText);
    if (res.kind === 'fx') setTimeout(() => FX.run(res.fx, { hindi: res.hindi }), 1800);
    if (res.kind === 'sleep') S.pendingSleep = true;
    if (res.kind === 'reset') { $('history').innerHTML = ''; }
    if (res.kind === 'theme' && res.theme) { S.settings.theme = res.theme; themeTransition(res.theme); }

    S.busy = false;
    if (fromVoice && !S.active && res.kind !== 'sleep') S.active = true;
    S.suppressSpeech = false;
    Speaker.close(); // fires `end` (→ afterSpeech) once everything queued has been spoken
  }

  function screenshotToast(file) {
    toast('Screenshot saved.', { linkText: 'Show in folder', onLink: () => api.reveal(file), ms: 6000 });
  }

  // Stop talking / cancel the current AI request.
  function interrupt() {
    if (S.busy) { S.suppressSpeech = true; api.abort(); }
    Speaker.stop();
  }

  // ---------------- voice input ----------------
  const YES = /\b(yes|yeah|yep|yup|sure|confirm|confirmed|do it|go ahead|proceed|allow|authori[sz]e|haan|han|ha|ji|theek hai|ok|okay)\b|हाँ|हां|जी|ठीक है|कर दो/i;
  const NO = /\b(no|nope|cancel|stop|don'?t|deny|nahi|nahin|mat|ruko)\b|नहीं|नही|मत|रुको/i;

  async function handleUtterance(wav) {
    const wakeListening = S.settings.wakeWordEnabled && !S.active;
    if (!S.active && !wakeListening && !S.confirm) return;
    if (S.busy && !S.confirm) return;
    if (!S.status.sttReady) {
      if (S.active || S.confirm) toast('Speech recognition needs an API key.', { error: true, linkText: 'Open Settings', onLink: openSettings, ms: 6000 });
      restMode();
      return;
    }

    setMode('transcribing');
    let text = '';
    try {
      text = await api.transcribe(wav);
    } catch (err) {
      termLog('error', err.message);
      if (S.active || S.confirm) toast(err.message, { error: true });
      flashError();
      return;
    }
    if (!text) { restMode(); armTimeout(); return; }

    if (S.confirm) {
      showTranscript(text);
      if (NO.test(text)) answerConfirm(false);
      else if (YES.test(text)) answerConfirm(true);
      else { Speaker.say('Please say yes or no.'); restMode(); }
      return;
    }

    if (!S.active) {
      if (!hasWake(text)) { setMode('standby'); return; }
      const rest = afterWake(text);
      termLog('sys', 'Wake phrase detected.');
      if (words(rest) >= 2) { S.active = true; SFX.activate(); return runCommand(rest, { fromVoice: true }); }
      return activate({ greet: true, sourceText: text });
    }

    SFX.captured();
    runCommand(text, { fromVoice: true });
  }

  function onSpeechStart() {
    if (S.mode === 'speaking' || S.busy && !S.confirm) return;
    if (S.active || S.confirm || S.settings.wakeWordEnabled) {
      clearTimeout(S.convTimer);
      if (S.active || S.confirm) setMode('recording');
    }
  }

  async function setMic(on) {
    if (on) {
      try {
        await Mic.start();
        S.micOn = true;
        termLog('sys', 'Microphone online. Voice activity detection armed.');
      } catch (err) {
        S.micOn = false;
        termLog('error', `Microphone unavailable: ${err.message}`);
        toast('Microphone access was blocked. Allow it in System Settings → Privacy & Security → Microphone.', { error: true, ms: 8000 });
      }
    } else {
      Mic.stop();
      S.micOn = false;
      S.active = false;
      termLog('warn', 'Microphone disabled.');
    }
    $('btn-mic').classList.toggle('off', !S.micOn);
    restMode();
  }

  function talk() {
    SFX.resume();
    if (Speaker.speaking || S.busy) { interrupt(); S.active = true; SFX.listen(); restMode(); armTimeout(); return; }
    if (!S.micOn) { toast('Microphone is off. Turn it on with the 🎙 button.'); return; }
    if (S.active) { deactivate(); return; }
    activate();
  }

  // ---------------- permission prompts ----------------
  function answerConfirm(allow) {
    if (!S.confirm) return;
    Speaker.stop(); // cut off the spoken "Shall I proceed?" prompt
    api.respondConfirm(S.confirm.id, allow);
    termLog(allow ? 'exec' : 'warn', allow ? 'Action authorized.' : 'Action denied.');
    S.confirm = null;
    $('confirm').classList.add('hidden');
    restMode();
  }

  api.onConfirm(({ id, message }) => {
    S.confirm = { id };
    $('confirm-msg').textContent = message;
    $('confirm').classList.remove('hidden');
    SFX.alert();
    termLog('warn', `Authorization required: ${message}`);
    if (!S.suppressSpeech) Speaker.enqueue(`${title()}, ${message} Shall I proceed?`);
    setMode('listening');
  });
  api.onConfirmCancel(() => { S.confirm = null; $('confirm').classList.add('hidden'); restMode(); });
  $('confirm-allow').addEventListener('click', () => answerConfirm(true));
  $('confirm-deny').addEventListener('click', () => answerConfirm(false));

  // ---------------- hologram cards (WORKSHOP) ----------------
  const CARD_TITLES = {
    open_application: 'APP LAUNCH', open_installed_app: 'APP LAUNCH', close_application: 'APP TERMINATED', close_installed_app: 'APP TERMINATED',
    open_known_site: 'NET LINK', open_website: 'NET LINK', web_search: 'SEARCH QUERY', take_screenshot: 'VISUAL CAPTURE',
    get_weather: 'ATMOSPHERICS', set_reminder: 'TIMER ARMED', list_reminders: 'SCHEDULE', set_volume: 'AUDIO LEVEL', adjust_volume: 'AUDIO LEVEL',
    media_control: 'MEDIA', open_folder: 'FILE SYSTEM', lock_screen: 'SECURITY', get_system_status: 'DIAGNOSTICS', get_current_time: 'CHRONO',
    remember_fact: 'MEMORY WRITE', list_memories: 'MEMORY READ', forget_fact: 'MEMORY PURGE',
  };
  let cardSide = 0;
  function holoCard(title, body, ok = true) {
    if (document.body.dataset.theme !== 'workshop' || !body) return;
    const box = $('holo-cards');
    while (box.children.length >= 2) box.firstElementChild.remove();
    const card = document.createElement('div');
    card.className = `holo-card ${cardSide++ % 2 ? 'right' : 'left'}${ok ? '' : ' bad'}`;
    const head = document.createElement('div');
    head.className = 'hc-head';
    head.textContent = title;
    const stamp = document.createElement('span');
    stamp.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    head.append(stamp);
    const txt = document.createElement('div');
    txt.className = 'hc-body';
    card.append(head, txt);
    box.append(card);
    const full = body.length > 160 ? `${body.slice(0, 157)}…` : body;
    let i = 0;
    const tick = setInterval(() => { i += 3; txt.textContent = full.slice(0, i); if (i >= full.length) clearInterval(tick); }, 16);
    setTimeout(() => { card.classList.add('out'); setTimeout(() => card.remove(), 600); }, 9000);
  }

  // ---------------- streaming + logs from main ----------------
  api.onDelta((d) => { if (S.onDelta) S.onDelta(d); });
  api.onTool(({ name, ok, file, text }) => {
    if (ok) { SFX.exec(); HUD.shock([61, 255, 168]); } else SFX.error();
    if (CARD_TITLES[name]) holoCard(CARD_TITLES[name], String(text || '').replace(/^\{.*\}$/s, 'Done.'), ok);
    if (file) screenshotToast(file);
  });
  api.onLog(({ level, message, at }) => {
    if (level === 'user' || level === 'sahil') termLog(level, message.length > 220 ? `${message.slice(0, 220)}…` : message, at);
    else termLog(level, message, at);
  });
  api.onHotkey(() => talk());

  // ---------------- dashboard ----------------
  const C = 2 * Math.PI * 50;
  function gauge(id, pct) {
    const el = $(id);
    el.querySelector('.g-fill').style.strokeDashoffset = String(C * (1 - Math.max(0, Math.min(100, pct)) / 100));
    el.querySelector('.g-val b').textContent = String(Math.round(pct));
    el.classList.toggle('hot', pct >= 70 && pct < 90);
    el.classList.toggle('crit', pct >= 90);
  }

  function fmtUptime(sec) {
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return `${d ? `${d}d ` : ''}${h}h ${m}m`;
  }

  function renderStats(s) {
    if (!s) return;
    gauge('g-cpu', s.cpu);
    HUD.setStats({ cpu: s.cpu, ram: s.ram.usedPct, bat: s.battery.hasBattery ? s.battery.percent : 100, charging: Boolean(s.battery.charging) });
    gauge('g-ram', s.ram.usedPct);
    $('ram-detail').textContent = `${s.ram.usedGB} / ${s.ram.totalGB} GB`;
    const bt = $('bat-text'), bb = $('bat-bar');
    if (s.battery.hasBattery) {
      bt.textContent = `${s.battery.percent}% · ${s.battery.charging ? 'CHARGING' : 'ON BATTERY'}`;
      bt.className = s.battery.percent <= 15 && !s.battery.charging ? 'bad' : s.battery.charging ? 'ok' : '';
      bb.style.width = `${s.battery.percent}%`;
      bb.classList.toggle('low', s.battery.percent <= 15);
    } else {
      bt.textContent = 'AC LINE · 100%';
      bt.className = 'ok';
      bb.style.width = '100%';
    }
    const nt = $('net-text');
    nt.textContent = s.online ? `ONLINE · ${s.latencyMs} ms` : 'OFFLINE';
    nt.className = s.online ? 'ok' : 'bad';
    $('uptime').textContent = fmtUptime(s.uptimeSec);
    $('host').textContent = `${s.host} · ${s.cores} cores`;
  }
  api.onStats(renderStats);

  // CPU + network history graph
  const cpuHist = new Array(90).fill(0);
  const netHist = new Array(90).fill(0);
  const fmtRate = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : b >= 1e3 ? `${Math.round(b / 1e3)} KB/s` : `${b} B/s`);
  function drawSpark() {
    const c = $('spark');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = c.getBoundingClientRect();
    if (!r.width) return;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const x = c.getContext('2d');
    const w = c.width, h = c.height;
    const css = getComputedStyle(document.body);
    const cyan = css.getPropertyValue('--cyan').trim() || '#00e5ff';
    const green = css.getPropertyValue('--green').trim() || '#3dffa8';
    x.strokeStyle = 'rgba(127,200,255,0.08)';
    x.lineWidth = dpr;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(0, (h * i) / 4); x.lineTo(w, (h * i) / 4); x.stroke(); }
    const plot = (arr, max, color, fill) => {
      x.beginPath();
      arr.forEach((v, i) => { const px = (i / (arr.length - 1)) * w, py = h - (Math.min(v, max) / max) * (h - 4) - 2; i ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.strokeStyle = color; x.lineWidth = 1.6 * dpr; x.shadowBlur = 6 * dpr; x.shadowColor = color; x.stroke(); x.shadowBlur = 0;
      if (fill) { x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.globalAlpha = 0.15; x.fillStyle = color; x.fill(); x.globalAlpha = 1; }
    };
    plot(cpuHist, 100, cyan, true);
    plot(netHist, Math.max(50e3, ...netHist) * 1.15, green, false);
  }
  api.onStats((s) => {
    cpuHist.push(s.cpu); cpuHist.shift();
    netHist.push(s.net ? s.net.down : 0); netHist.shift();
    $('cpu-now').textContent = `${s.cpu}%`;
    if (s.net) { $('net-down').textContent = fmtRate(s.net.down); $('net-up').textContent = fmtRate(s.net.up); }
    drawSpark();
    renderProcs(s.procs);
  });

  function renderProcs(list) {
    if (!list || !list.length) return;
    const el = $('procs');
    el.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'p-row head';
    head.append(Object.assign(document.createElement('span'), { textContent: 'PROCESS' }), Object.assign(document.createElement('span'), { textContent: 'CPU %', className: 'p-num' }), Object.assign(document.createElement('span'), { textContent: 'MEM %', className: 'p-num' }));
    el.appendChild(head);
    for (const p of list) {
      const row = document.createElement('div');
      row.className = 'p-row';
      const name = document.createElement('div');
      name.className = 'p-name';
      name.textContent = p.name;
      const bar = document.createElement('div');
      bar.className = 'p-bar';
      const fill = document.createElement('span');
      fill.style.width = `${Math.min(100, p.cpu)}%`;
      bar.appendChild(fill);
      name.appendChild(bar);
      row.append(name, Object.assign(document.createElement('span'), { className: 'p-num', textContent: p.cpu.toFixed(1) }), Object.assign(document.createElement('span'), { className: 'p-num', textContent: p.mem.toFixed(1) }));
      el.appendChild(row);
    }
  }

  // tabs
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.tab-body').forEach((b) => b.classList.toggle('hidden-field', b.id !== t.dataset.tab));
    SFX.click();
    if (t.dataset.tab === 'memory') api.getMemory().then(renderMemory);
  }));

  // weather
  function renderWeather(w) {
    if (!w) return;
    const days = $('wx-days');
    days.innerHTML = '';
    if (!w.configured) {
      $('wx-icon').textContent = '🌡️'; $('wx-temp').textContent = '--°';
      $('wx-label').textContent = 'Set your city in ⚙ Settings'; $('wx-meta').innerHTML = '';
      return;
    }
    if (w.error) { $('wx-label').textContent = w.error; return; }
    $('wx-icon').textContent = w.icon;
    $('wx-temp').textContent = `${w.temp}${w.unit}`;
    $('wx-label').textContent = `${w.label.toUpperCase()} · ${w.city.toUpperCase()}`;
    const meta = $('wx-meta');
    meta.innerHTML = '';
    [['FEELS', `${w.feels}°`], ['HUMIDITY', `${w.humidity}%`], ['WIND', `${w.wind} km/h`]].forEach(([k, v]) => {
      const d = document.createElement('div');
      d.append(`${k} `, Object.assign(document.createElement('b'), { textContent: v }));
      meta.appendChild(d);
    });
    for (const d of w.daily) {
      const cell = document.createElement('div');
      cell.className = 'wx-day';
      cell.title = `${d.label}${d.rain != null ? ` · rain ${d.rain}%` : ''}`;
      cell.append(
        Object.assign(document.createElement('small'), { textContent: d.day.toUpperCase() }),
        Object.assign(document.createElement('span'), { textContent: d.icon }),
        Object.assign(document.createElement('b'), { textContent: `${d.max}°` }),
        Object.assign(document.createElement('em'), { textContent: ` ${d.min}°` }),
      );
      days.appendChild(cell);
    }
  }
  api.onWeather(renderWeather);

  // timers & reminders
  let reminderList = [];
  function renderTimers() {
    const el = $('timers');
    if (el.childElementCount !== reminderList.length) {
      el.innerHTML = '';
      for (const r of reminderList) {
        const row = document.createElement('div');
        row.className = 'timer-row';
        row.dataset.id = r.id;
        const x = document.createElement('button');
        x.textContent = '✕';
        x.title = 'Cancel';
        x.addEventListener('click', () => api.cancelReminder(r.id));
        const bar = document.createElement('div');
        bar.className = 'timer-bar';
        bar.appendChild(document.createElement('span'));
        row.append(Object.assign(document.createElement('span'), { textContent: r.kind === 'timer' ? '⏱' : '⏰' }),
          Object.assign(document.createElement('span'), { className: 't-msg', textContent: r.message }),
          Object.assign(document.createElement('span'), { className: 't-left' }), x, bar);
        el.appendChild(row);
      }
    }
    [...el.children].forEach((row, i) => {
      const r = reminderList[i];
      if (!r) return;
      const left = Math.max(0, r.dueAt - Date.now());
      const s = Math.ceil(left / 1000);
      const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
      row.querySelector('.t-left').textContent = hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
      row.querySelector('.timer-bar span').style.width = `${100 - (left / (r.dueAt - r.createdAt)) * 100}%`;
    });
  }
  api.onReminders((l) => { reminderList = l; $('timers').innerHTML = ''; renderTimers(); });
  api.onReminderFire((r) => {
    SFX.alert();
    setTimeout(() => SFX.alert(), 500);
    HUD.shock([255, 179, 71]);
    const hi = isHindi(r.message);
    const msg = r.kind === 'timer'
      ? (hi ? `${title()}, ${r.message}` : `${title()}, ${/timer/i.test(r.message) ? r.message.charAt(0).toLowerCase() + r.message.slice(1) : `your timer is done: ${r.message}`}`)
      : (hi ? `${title()}, याद दिलाना था: ${r.message}` : `${title()}, a reminder${r.missed ? ' you missed while I was offline' : ''}: ${r.message}`);
    showResponse(msg);
    addHistory('a', msg);
    toast(`⏰ ${r.message}`, { ms: 8000 });
    if (!S.busy) { Speaker.stop(); Speaker.say(msg); } else Speaker.enqueue(msg);
  });

  // long-term memory tab
  function renderMemory(m) {
    const el = $('memory-list');
    el.innerHTML = '';
    if (!m.enabled) { el.appendChild(Object.assign(document.createElement('div'), { className: 'mem-empty', textContent: 'Long-term memory is turned off in Settings.' })); return; }
    if (!m.facts.length) {
      el.appendChild(Object.assign(document.createElement('div'), { className: 'mem-empty', textContent: 'Nothing remembered yet. Try: “Sahil, my name is …” or “Sahil, remember that …”. Everything is stored only on this computer.' }));
      return;
    }
    for (const f of m.facts.slice().reverse()) {
      const row = document.createElement('div');
      row.className = 'mem-row';
      const del = document.createElement('button');
      del.textContent = '✕';
      del.title = 'Forget this';
      del.addEventListener('click', () => api.deleteMemory(f.id).then(renderMemory));
      row.append(Object.assign(document.createElement('span'), { textContent: f.text }), del);
      el.appendChild(row);
    }
  }
  api.onMemory(renderMemory);
  $('btn-mem-clear').addEventListener('click', () => api.clearMemory().then(renderMemory));

  // proactive alerts from the system watcher
  api.onStatus((st) => { S.status = st; renderStatus(); });

  api.onAlert(({ message, level }) => {
    if (level === 'warn') { SFX.alert(); HUD.shock([255, 179, 71]); } else { SFX.listen(); HUD.shock(); }
    toast(message, { error: level === 'warn', ms: 6000 });
    addHistory('a', message);
    if (!S.busy && !S.confirm && !Speaker.speaking) Speaker.say(message);
  });

  // mini mode + tray
  api.onMiniState((open) => {
    S.miniOpen = Boolean(open);
    if (S.miniOpen) api.sendUiState({ mode: S.mode, label: MODES[S.mode].core, text: responseEl.textContent });
  });
  api.onTrayMic(() => setMic(!S.micOn));
  api.onTrayTheme(() => cycleTheme());
  api.onTrayCommand((cmd) => runCommand(String(cmd)));
  $('btn-mini').addEventListener('click', () => { SFX.deactivate(); api.openMini(); });

  function setStatus(id, text, dot) {
    $(id).textContent = text;
    $(`${id}-dot`).className = `dot ${dot}`;
  }

  function renderStatus() {
    if (!S.status || !S.settings) return;
    const voice = !S.micOn ? ['MIC OFFLINE', 'off']
      : S.mode === 'speaking' ? ['SPEAKING', 'live']
      : S.mode === 'recording' || S.mode === 'transcribing' ? ['CAPTURING', 'live']
      : S.active ? ['LISTENING', 'live']
      : S.settings.wakeWordEnabled ? ['WAKE-WORD STANDBY', 'on'] : ['PUSH-TO-TALK', 'on'];
    setStatus('st-voice', ...voice);
    setStatus('st-ai', S.status.aiReady ? `ONLINE · ${S.status.aiLabel || S.settings.model.replace('claude-', '').toUpperCase()}` : (S.settings.aiProvider === 'groq' ? 'ADD FREE GROQ KEY' : 'NO API KEY'), S.status.aiReady ? (S.mode === 'thinking' ? 'live' : 'on') : 'warn');
    setStatus('st-stt', S.status.sttLabel || (S.status.sttReady ? 'READY' : 'NO API KEY'), S.status.sttReady && !/ERROR|OFF|NO API/.test(S.status.sttLabel || '') ? 'on' : 'warn');
    setStatus('st-tts', !Speaker.enabled ? 'MUTED' : S.status.ttsMode === 'openai' ? 'NEURAL · ' + S.settings.ttsVoice.toUpperCase() : 'SYSTEM VOICE', Speaker.enabled ? 'on' : 'warn');
    setStatus('st-wake', S.settings.wakeWordEnabled ? '“HELLO SAHIL”' : 'DISABLED', S.settings.wakeWordEnabled ? 'on' : 'warn');
  }

  function tickClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    $('clock').innerHTML = '';
    $('clock').append(`${hh}:${mm}`, Object.assign(document.createElement('small'), { textContent: ss }));
    renderTimers();
    const big = $('big-clock');
    big.innerHTML = '';
    big.append(`${hh}:${mm}`, Object.assign(document.createElement('small'), { textContent: ss }));
    $('date-day').textContent = now.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
    $('date-full').textContent = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
  }

  // Ambient diagnostics chatter for the terminal.
  const AMBIENT = [
    () => `Neural lattice sync ${(97 + Math.random() * 3).toFixed(2)}%`,
    () => `Packet integrity check · ${Math.floor(Math.random() * 900 + 100)} frames OK`,
    () => `Thermal envelope nominal · core ${Math.floor(38 + Math.random() * 20)}°C`,
    () => `Perimeter scan complete · 0 anomalies`,
    () => `Memory defrag pass ${Math.floor(Math.random() * 99)} · OK`,
    () => `Encryption handshake 0x${Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase()} verified`,
    () => `Voice matrix calibrated · noise floor stable`,
  ];
  function ambient() {
    if (!S.busy && document.visibilityState === 'visible') termLog('sys', AMBIENT[Math.floor(Math.random() * AMBIENT.length)]());
    setTimeout(ambient, 7000 + Math.random() * 9000);
  }

  // ---------------- settings ----------------
  const form = $('settings-form');
  const SECRET_FIELDS = ['anthropicKey', 'groqKey', 'sttKey', 'ttsKey'];

  function syncSettingsVisibility() {
    const ai = form.aiProvider.value;
    for (const p of ['claude', 'groq', 'ollama']) form.querySelectorAll(`.ai-${p}`).forEach((el) => el.classList.toggle('hidden-field', ai !== p));
    const custom = form.sttProvider.value === 'custom';
    const mac = form.sttProvider.value === 'mac';
    form.querySelectorAll('.mac-only').forEach((el) => el.classList.toggle('hidden-field', !mac));
    form.querySelectorAll('.cloud-only').forEach((el) => el.classList.toggle('hidden-field', mac));
    form.querySelectorAll('.custom-only').forEach((el) => el.classList.toggle('hidden-field', !custom));
    const neural = form.ttsProvider.value === 'openai';
    form.querySelectorAll('.tts-openai').forEach((el) => el.classList.toggle('hidden-field', !neural));
    form.querySelectorAll('.tts-system').forEach((el) => el.classList.toggle('hidden-field', neural));
  }

  function openSettings() {
    const s = S.settings;
    const sel = form.systemVoiceName;
    sel.innerHTML = '';
    sel.append(new Option('Auto (best available)', ''));
    for (const v of Speaker.voices()) sel.append(new Option(`${v.name} — ${v.lang}`, v.name));
    for (const el of form.elements) {
      if (!el.name) continue;
      if (SECRET_FIELDS.includes(el.name)) {
        el.value = '';
        el.placeholder = s[`${el.name}Set`] ? '•••••••• saved — leave blank to keep' : 'not set';
        continue;
      }
      if (el.type === 'checkbox') el.checked = Boolean(s[el.name]);
      else if (s[el.name] !== undefined) el.value = s[el.name];
    }
    syncSettingsVisibility();
    $('settings').classList.remove('hidden');
  }

  function readForm() {
    const patch = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (SECRET_FIELDS.includes(el.name)) { if (el.value.trim()) patch[el.name] = el.value.trim(); continue; }
      if (el.type === 'checkbox') patch[el.name] = el.checked;
      else if (el.type === 'number' || el.type === 'range') patch[el.name] = Number(el.value);
      else patch[el.name] = el.value;
    }
    return patch;
  }

  async function saveSettings() {
    const { settings, status } = await api.saveSettings(readForm());
    S.settings = settings;
    S.status = status;
    applySettings();
    termLog('exec', 'Configuration saved.');
  }

  function applySettings() {
    SFX.setEnabled(S.settings.soundEffects);
    Mic.setSensitivity(S.settings.micSensitivity);
    Speaker.configure({ ttsMode: S.status.ttsMode, voiceName: S.settings.systemVoiceName });
    $('fp-user').textContent = title().toUpperCase();
    applyTheme(S.settings.theme);
    restMode();
  }

  form.addEventListener('change', syncSettingsVisibility);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveSettings();
    $('settings').classList.add('hidden');
    toast('Configuration saved.');
  });
  $('settings-cancel').addEventListener('click', () => $('settings').classList.add('hidden'));
  $('btn-test-voice').addEventListener('click', async () => {
    await saveSettings();
    Speaker.stop();
    Speaker.say(`Hello ${title()}, all systems are operational. नमस्ते, मैं साहिल हूँ।`);
  });

  // ---------------- wiring ----------------
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-theme').addEventListener('click', () => cycleTheme());
  window.addEventListener('resize', () => layoutCircuit());
  buildRing();
  buildFingerprint();
  $('btn-fullscreen').addEventListener('click', () => api.toggleFullscreen());
  $('btn-min').addEventListener('click', () => api.minimize());
  $('btn-quit').addEventListener('click', () => { Speaker.stop(); Speaker.say('Shutting down.'); setTimeout(() => api.quit(), 900); });
  $('btn-mic').addEventListener('click', () => setMic(!S.micOn));
  $('btn-talk').addEventListener('click', talk);
  $('core-wrap').addEventListener('click', () => { if (!HUD.consumeDrag()) talk(); });
  FX.setSoundCheck(() => S.settings ? S.settings.soundEffects !== false : true);

  // A mysterious signal shows up now and then — click it to make contact.
  const signal = $('signal');
  function showSignal() {
    if (FX.active || S.busy || document.hidden) return;
    signal.style.left = `${8 + Math.random() * 70}%`;
    signal.style.top = `${10 + Math.random() * 45}%`;
    signal.classList.add('on');
    SFX.alert();
    setTimeout(() => signal.classList.remove('on'), 25000);
  }
  signal.addEventListener('click', (e) => { e.stopPropagation(); signal.classList.remove('on'); SFX.activate(); runCommand('contact aliens'); });
  setTimeout(showSignal, 20000);
  setInterval(showSignal, 150000);
  $('btn-voice-out').addEventListener('click', () => {
    Speaker.setEnabled(!Speaker.enabled);
    $('btn-voice-out').classList.toggle('off', !Speaker.enabled);
    $('btn-voice-out').textContent = Speaker.enabled ? '🔊' : '🔇';
    renderStatus();
  });

  const input = $('cmd');
  const submit = () => { const t = input.value; input.value = ''; SFX.click(); runCommand(t); };
  $('btn-send').addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

  document.querySelectorAll('.quick button').forEach((b) => b.addEventListener('click', () => { SFX.click(); runCommand(b.dataset.cmd); }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
    if (e.key === 'Escape') {
      if (!$('settings').classList.contains('hidden')) { $('settings').classList.add('hidden'); return; }
      if (S.confirm) { answerConfirm(false); return; }
      interrupt();
      restMode();
    }
  });
  document.addEventListener('pointerdown', () => SFX.resume(), { once: true });

  // Audio → visuals
  let lastLevelSent = 0;
  const pushLevel = (v) => {
    if (!S.miniOpen) return;
    const now = performance.now();
    if (now - lastLevelSent > 90) { lastLevelSent = now; api.sendUiState({ level: v }); }
  };
  Mic.on('level', (v) => { if (!Speaker.speaking) { HUD.setLevel(v); pushLevel(v); } });
  Mic.on('speechStart', onSpeechStart);
  Mic.on('utterance', (wav) => { handleUtterance(wav); });
  Speaker.on('level', (v) => { HUD.setLevel(v); pushLevel(v); });
  Speaker.on('start', () => { Mic.setMuted(true); if (!S.confirm) setMode('speaking'); });
  Speaker.on('idle', () => { setTimeout(() => { if (!Speaker.speaking) Mic.setMuted(false); }, 300); if (S.confirm) setMode('listening'); });
  Speaker.on('end', () => { if (!S.busy) afterSpeech(); });
  HUD.setFrequencySource(() => Speaker.frequencies() || Mic.frequencies());

  // ---------------- boot ----------------
  const BOOT_LINES = [
    'BIOS handshake ................. OK',
    'Loading SAHIL kernel v1.0 ...... OK',
    'Mounting neural core ........... OK',
    'Calibrating voice matrix ....... OK',
    'Linking system telemetry ....... OK',
    'Establishing secure channel .... OK',
    'Arming wake-word detector ...... OK',
    'All systems nominal. Welcome back.',
  ];

  async function boot() {
    const log = $('boot-log');
    const bar = $('boot-progress');
    SFX.boot();
    for (let i = 0; i < BOOT_LINES.length; i++) {
      log.textContent += `[${String(i).padStart(2, '0')}] ${BOOT_LINES[i]}\n`;
      bar.style.width = `${((i + 1) / BOOT_LINES.length) * 100}%`;
      $('boot-pct').textContent = `${Math.round(((i + 1) / BOOT_LINES.length) * 100)}%`;
      await new Promise((r) => setTimeout(r, 190 + Math.random() * 120));
    }
    await new Promise((r) => setTimeout(r, 350));
    $('boot').classList.add('done');
    document.body.classList.remove('booting');
  }

  async function init() {
    tickClock();
    setInterval(tickClock, 1000);
    [S.settings, S.status] = await Promise.all([api.getSettings(), api.getStatus()]);
    applySettings();
    renderStats(await api.getStats());
    api.getWeather().then(renderWeather);
    api.listReminders().then((l) => { reminderList = l; renderTimers(); });
    api.getMemory().then(renderMemory);
    await boot();

    termLog('sys', 'SAHIL AI SYSTEM online.');
    if (!S.status.aiReady) termLog('warn', 'AI brain offline — pick a FREE engine (Groq or Ollama) or add a Claude key in Settings (⚙). Built-in commands still work.');
    if (!S.status.sttReady) termLog('warn', 'Speech recognition offline — add an OpenAI or Groq key in Settings (⚙). You can still type commands.');
    else if (/MAC/.test(S.status.sttLabel || '')) termLog('sys', 'Voice recognition: free on-device engine (English + Hindi). No API key needed.');
    await setMic(true);

    const hour = new Date().getHours();
    const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    let hello = `${part}, ${title()}. SAHIL is online.`;
    const alreadyUsed = $('history').childElementCount > 0; // a command ran during boot
    if (S.settings.startupBriefing && !alreadyUsed) {
      try { hello = await api.getBriefing(false); } catch { /* fall back to the short greeting */ }
      addHistory('a', hello);
    }
    if (!alreadyUsed && !S.busy) {
      showResponse(hello);
      speak(hello);
    }
    setTimeout(ambient, 5000);
  }

  init().catch((err) => {
    termLog('error', `Startup failed: ${err.message}`);
    $('boot').classList.add('done');
  });
})();
