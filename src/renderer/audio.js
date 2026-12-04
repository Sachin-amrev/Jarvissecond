'use strict';
// Microphone capture with voice-activity detection, WAV encoding, and the
// speech output queue (system voices or neural voice from the main process).

// ======================= MICROPHONE =======================
window.Mic = (() => {
  const CHUNK = 2048;
  const PRE_ROLL_CHUNKS = 12; // ~0.5 s kept from before speech starts
  const START_CHUNKS = 3; // consecutive loud chunks to start (~130 ms)
  const HANGOVER_MS = 900; // silence that ends an utterance
  const MAX_MS = 15000;
  const MIN_VOICED_MS = 300;

  let ctx, stream, source, proc, analyser, sink;
  let running = false;
  let muted = false;
  let sensitivity = 0.5;
  let noiseFloor = 0.01;
  let loudRun = 0;
  let inSpeech = false;
  let speechChunks = [];
  let preRoll = [];
  let lastLoudAt = 0;
  let startedAt = 0;
  let voicedMs = 0;
  let sampleRate = 48000;
  let freqBuf = null;
  const handlers = { utterance: () => {}, level: () => {}, speechStart: () => {} };

  function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function threshold() {
    const factor = 4.5 - 3 * sensitivity;
    const minAbs = 0.02 - 0.015 * sensitivity;
    return Math.max(minAbs, noiseFloor * factor);
  }

  function reset() {
    inSpeech = false;
    loudRun = 0;
    speechChunks = [];
    voicedMs = 0;
  }

  function finish() {
    const chunks = speechChunks;
    const voiced = voicedMs;
    reset();
    if (voiced < MIN_VOICED_MS) return;
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const pcm = new Float32Array(total);
    let o = 0;
    for (const c of chunks) { pcm.set(c, o); o += c.length; }
    handlers.utterance(encodeWav(pcm, sampleRate), Math.round((total / sampleRate) * 1000));
  }

  function onAudio(e) {
    const input = e.inputBuffer.getChannelData(0);
    const chunk = new Float32Array(input);
    const level = rms(chunk);
    const chunkMs = (chunk.length / sampleRate) * 1000;
    handlers.level(muted ? 0 : Math.min(1, level * 9));

    if (muted) { if (inSpeech) reset(); preRoll = []; return; }

    const thr = threshold();
    const now = performance.now();

    if (!inSpeech) {
      preRoll.push(chunk);
      if (preRoll.length > PRE_ROLL_CHUNKS) preRoll.shift();
      if (level > thr) {
        loudRun++;
        if (loudRun >= START_CHUNKS) {
          inSpeech = true;
          speechChunks = preRoll.slice();
          preRoll = [];
          startedAt = now;
          lastLoudAt = now;
          voicedMs = loudRun * chunkMs;
          handlers.speechStart();
        }
      } else {
        loudRun = 0;
        noiseFloor = noiseFloor * 0.96 + level * 0.04; // adapt to room noise
      }
      return;
    }

    speechChunks.push(chunk);
    if (level > thr * 0.7) { lastLoudAt = now; voicedMs += chunkMs; }
    if (now - lastLoudAt > HANGOVER_MS || now - startedAt > MAX_MS) finish();
  }

  async function start() {
    if (running) return;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    ctx = new AudioContext();
    sampleRate = ctx.sampleRate;
    source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    freqBuf = new Uint8Array(analyser.frequencyBinCount);
    proc = ctx.createScriptProcessor(CHUNK, 1, 1);
    sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(analyser);
    source.connect(proc);
    proc.connect(sink).connect(ctx.destination);
    proc.onaudioprocess = onAudio;
    running = true;
  }

  function stop() {
    if (!running) return;
    proc.onaudioprocess = null;
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
    running = false;
    reset();
    handlers.level(0);
  }

  // 16 kHz mono 16-bit PCM WAV — small and ideal for Whisper.
  function encodeWav(pcm, rate) {
    const target = 16000;
    const ratio = rate / target;
    const len = Math.floor(pcm.length / ratio);
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(pcm.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += pcm[j];
      const v = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + out.length * 2);
    const dv = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + out.length * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, target, true); dv.setUint32(28, target * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, out.length * 2, true);
    new Int16Array(buf, 44).set(out);
    return new Uint8Array(buf);
  }

  return {
    start,
    stop,
    get running() { return running; },
    get capturing() { return inSpeech; },
    setMuted(v) { muted = Boolean(v); },
    setSensitivity(v) { sensitivity = Math.max(0, Math.min(1, Number(v) || 0.5)); },
    frequencies() { if (!analyser || muted) return null; analyser.getByteFrequencyData(freqBuf); return freqBuf; },
    on(evt, fn) { handlers[evt] = fn; },
  };
})();

// ======================= SPEECH OUTPUT =======================
window.Speaker = (() => {
  const isHindi = (t) => /[ऀ-ॿ]/.test(t);
  let mode = 'system';
  let enabled = true;
  let preferredVoice = '';
  let voices = [];
  let queue = []; // { text, audio?: Promise<Uint8Array> }
  let playing = false;
  let streamOpen = false;
  let generation = 0;
  let current = null; // HTMLAudioElement or utterance
  let levelTimer = null;
  let actx = null;
  let analyser = null;
  let freqBuf = null;
  const handlers = { start: () => {}, end: () => {}, idle: () => {}, level: () => {} };

  function loadVoices() { voices = speechSynthesis.getVoices(); }
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;

  function pickVoice(text) {
    if (isHindi(text)) {
      return voices.find((v) => /^hi(-|_|$)/i.test(v.lang)) || null;
    }
    if (preferredVoice) {
      const v = voices.find((x) => x.name === preferredVoice);
      if (v) return v;
    }
    const prefs = ['Daniel', 'Google UK English Male', 'Microsoft Ryan Online (Natural) - English (United Kingdom)', 'Microsoft George - English (United Kingdom)', 'Arthur', 'Oliver', 'Alex'];
    for (const p of prefs) { const v = voices.find((x) => x.name.startsWith(p)); if (v) return v; }
    return voices.find((v) => /en-GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
  }

  function simulateLevel(on) {
    clearInterval(levelTimer);
    if (on) levelTimer = setInterval(() => handlers.level(0.25 + Math.random() * 0.55), 90);
    else handlers.level(0);
  }

  function ensureAnalyser() {
    if (actx) return;
    actx = new AudioContext();
    analyser = actx.createAnalyser();
    analyser.fftSize = 256;
    freqBuf = new Uint8Array(analyser.frequencyBinCount);
    analyser.connect(actx.destination);
  }

  function done() {
    playing = false;
    current = null;
    simulateLevel(false);
    if (queue.length === 0) handlers.idle();
    if (!streamOpen && queue.length === 0) handlers.end();
    else pump();
  }

  function speakSystem(text, gen) {
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(text);
      if (v) { u.voice = v; u.lang = v.lang; } else if (isHindi(text)) u.lang = 'hi-IN';
      u.rate = isHindi(text) ? 1.0 : 1.03;
      u.pitch = 0.92;
      let settled = false;
      const end = () => { if (!settled) { settled = true; clearTimeout(guard); resolve(); } };
      // Chromium occasionally drops `end`; never hang the queue.
      const guard = setTimeout(end, 4000 + text.length * 110);
      u.onend = end;
      u.onerror = end;
      u.onboundary = () => handlers.level(0.5 + Math.random() * 0.5);
      current = u;
      if (gen === generation) speechSynthesis.speak(u); else end();
    });
  }

  async function speakNeural(item, gen) {
    let bytes;
    try { bytes = await item.audio; } catch (e) {
      console.warn('Neural voice failed, falling back to system voice', e);
      return speakSystem(item.text, gen);
    }
    if (gen !== generation) return;
    ensureAnalyser();
    if (actx.state === 'suspended') await actx.resume();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
    const el = new Audio(url);
    current = el;
    const src = actx.createMediaElementSource(el);
    src.connect(analyser);
    await new Promise((resolve) => {
      el.onended = resolve;
      el.onerror = resolve;
      el.play().catch(resolve);
    });
    src.disconnect();
    URL.revokeObjectURL(url);
  }

  async function pump() {
    if (playing || queue.length === 0) return;
    playing = true;
    const gen = generation;
    const item = queue.shift();
    if (mode === 'neural') simulateLevel(false); else simulateLevel(true);
    handlers.start();
    if (mode === 'neural') await speakNeural(item, gen); else await speakSystem(item.text, gen);
    if (gen !== generation) return;
    done();
  }

  function enqueue(text) {
    const t = String(text || '').replace(/[*_#`>|]/g, '').trim();
    if (!t) return;
    if (!enabled) return;
    const item = { text: t };
    // Fetch neural audio right away so the next sentence is ready when needed.
    if (mode === 'neural') item.audio = window.sahil.synthesize(t);
    queue.push(item);
    pump();
  }

  return {
    configure({ ttsMode, voiceName }) {
      mode = ttsMode === 'openai' ? 'neural' : 'system';
      preferredVoice = voiceName || '';
    },
    setEnabled(v) { enabled = Boolean(v); if (!enabled) this.stop(); },
    get enabled() { return enabled; },
    get speaking() { return playing || queue.length > 0; },
    voices() { return voices.slice(); },
    // A streamed reply is "open" until close() — end fires only after that.
    open() { streamOpen = true; },
    close() { streamOpen = false; if (!playing && queue.length === 0) handlers.end(); },
    say(text) { streamOpen = false; enqueue(text); if (!enabled || !String(text || '').trim()) handlers.end(); },
    enqueue,
    stop() {
      generation++;
      queue = [];
      streamOpen = false;
      speechSynthesis.cancel();
      if (current && current.pause) { try { current.pause(); } catch { /* ignore */ } }
      current = null;
      playing = false;
      simulateLevel(false);
      handlers.idle();
    },
    frequencies() {
      if (mode !== 'neural' || !analyser || !playing) return null;
      analyser.getByteFrequencyData(freqBuf);
      return freqBuf;
    },
    on(evt, fn) { handlers[evt] = fn; },
  };
})();

// Splits streamed text into speakable sentences.
window.SentenceChunker = class {
  constructor(onSentence) { this.buf = ''; this.onSentence = onSentence; }
  push(delta) {
    this.buf += delta;
    // sentence end followed by whitespace (avoids splitting "3.5" or "e.g.")
    const re = /^([\s\S]*?[.!?।]+["')\]]*)\s+/;
    let m;
    while ((m = this.buf.match(re))) {
      const s = m[1].trim();
      this.buf = this.buf.slice(m[0].length);
      if (s.length > 1) this.onSentence(s);
    }
    if (this.buf.includes('\n')) {
      const parts = this.buf.split('\n');
      this.buf = parts.pop();
      parts.forEach((p) => p.trim() && this.onSentence(p.trim()));
    }
  }
  flush() { const s = this.buf.trim(); this.buf = ''; if (s) this.onSentence(s); }
};
