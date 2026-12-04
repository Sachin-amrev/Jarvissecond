'use strict';
// Settings store. Secrets (API keys) are encrypted with the OS keychain via
// Electron's safeStorage and NEVER sent to the renderer — the UI only learns
// whether a key is configured.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const SECRET_KEYS = ['anthropicKey', 'groqKey', 'sttKey', 'ttsKey'];

const DEFAULTS = {
  userTitle: 'Sir',
  aiProvider: 'groq', // 'claude' (paid) | 'groq' (free key) | 'ollama' (free, runs on this computer)
  groqModel: '', // blank = pick the best available automatically
  ollamaModel: '',
  ollamaUrl: 'http://127.0.0.1:11434',
  model: 'claude-opus-5-5',
  effort: 'low', // voice replies should be quick; raise for harder reasoning
  sttProvider: process.platform === 'darwin' ? 'mac' : 'openai', // 'mac' (free, on-device) | 'openai' | 'groq' | 'custom'
  sttLanguage: 'auto', // 'auto' (English + Hindi) | 'en' | 'hi' — on-device engine only
  sttBaseUrl: '',
  sttModel: '',
  ttsProvider: 'system', // 'system' (free, OS voices) | 'openai' (realistic neural voice)
  ttsVoice: 'onyx',
  systemVoiceName: '',
  wakeWordEnabled: true,
  conversationTimeoutSec: 25,
  micSensitivity: 0.5, // 0..1, higher = picks up quieter speech
  soundEffects: true,
  startFullscreen: false,
  theme: 'nexus',
  weatherCity: '',
  tempUnit: 'celsius', // 'celsius' | 'fahrenheit'
  memoryEnabled: true,
  proactiveAlerts: true,
  startupBriefing: false,
  launchAtLogin: false, // 'nexus' | 'sentinel' | 'reactor' | 'circuit' | 'workshop'
};

const STT_PRESETS = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
};

let cache = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

// Optional .env next to the app (dev convenience). Values there are used only
// when no key was saved from the Settings panel.
function readDotEnv() {
  const out = {};
  for (const p of [path.join(app.getAppPath(), '.env'), path.join(process.cwd(), '.env')]) {
    try {
      for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/);
        if (m && !(m[1] in out)) out[m[1]] = m[2];
      }
    } catch { /* no .env */ }
  }
  return out;
}

function load() {
  if (cache) return cache;
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first run */ }
  cache = { ...DEFAULTS, ...raw };
  return cache;
}

function persist() {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2), { mode: 0o600 });
}

function encrypt(value) {
  if (safeStorage.isEncryptionAvailable()) {
    return { enc: true, data: safeStorage.encryptString(value).toString('base64') };
  }
  return { enc: false, data: Buffer.from(value, 'utf8').toString('base64') };
}

function decrypt(entry) {
  if (!entry || !entry.data) return '';
  try {
    const buf = Buffer.from(entry.data, 'base64');
    return entry.enc ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch { return ''; }
}

function getSecret(name) {
  const s = load();
  const saved = decrypt(s[`secret_${name}`]);
  if (saved) return saved;
  const env = { ...readDotEnv(), ...process.env };
  if (name === 'anthropicKey') return env.ANTHROPIC_API_KEY || '';
  if (name === 'groqKey') return env.GROQ_API_KEY || (s.sttProvider === 'groq' ? decrypt(s.secret_sttKey) : '') || '';
  if (name === 'sttKey') {
    if (s.sttProvider === 'groq') return env.GROQ_API_KEY || env.STT_API_KEY || '';
    return env.STT_API_KEY || env.OPENAI_API_KEY || '';
  }
  if (name === 'ttsKey') return env.TTS_API_KEY || env.OPENAI_API_KEY || (s.sttProvider === 'openai' ? decrypt(s.secret_sttKey) : '') || '';
  return '';
}

// Public (renderer-safe) view: no secret values.
function publicSettings() {
  const s = load();
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = s[k];
  for (const k of SECRET_KEYS) out[`${k}Set`] = Boolean(getSecret(k));
  return out;
}

function save(patch) {
  const s = load();
  for (const [k, v] of Object.entries(patch || {})) {
    if (SECRET_KEYS.includes(k)) {
      if (typeof v === 'string' && v.trim()) s[`secret_${k}`] = encrypt(v.trim());
      else if (v === null) delete s[`secret_${k}`]; // explicit clear
      continue;
    }
    if (!(k in DEFAULTS)) continue; // ignore unknown fields
    if (typeof v !== typeof DEFAULTS[k]) continue;
    s[k] = v;
  }
  persist();
  return publicSettings();
}

function sttConfig() {
  const s = load();
  const preset = STT_PRESETS[s.sttProvider] || {};
  return {
    baseUrl: (s.sttBaseUrl || preset.baseUrl || STT_PRESETS.openai.baseUrl).replace(/\/+$/, ''),
    model: s.sttModel || preset.model || 'whisper-1',
    key: getSecret('sttKey'),
  };
}

module.exports = { load, save, publicSettings, getSecret, sttConfig };
