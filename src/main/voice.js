'use strict';
// Speech services that need API keys run here in the main process.
//  - Speech-to-text: any OpenAI-compatible /audio/transcriptions endpoint
//    (OpenAI Whisper or Groq Whisper). Handles Hindi and English.
//  - Text-to-speech (optional): OpenAI neural voices. Without it the renderer
//    uses the operating system's built-in voices.
const settings = require('./settings');
const macspeech = require('./macspeech');

// Biases Whisper toward the assistant's name and Hindi/English mix.
const STT_PROMPT = 'Hello Sahil. Sahil, open Chrome. नमस्ते साहिल। साहिल, यूट्यूब खोलो।';

// Whisper sometimes invents these on near-silent audio.
const HALLUCINATIONS = [
  /^(thank you|thanks)( for watching| so much)?[.!]*$/i,
  /^(you|bye|okay|so|uh|um|hmm)[.!]*$/i,
  /^[.\s…]*$/,
  /subtitles? by|amara\.org|please subscribe|like and subscribe/i,
  /^(धन्यवाद|शुक्रिया)[।.!]*$/,
];

// Which engine to use: the chosen cloud provider when it has a key, otherwise
// the free on-device engine on macOS.
function sttProvider() {
  const s = settings.load();
  if (s.sttProvider === 'mac') return macspeech.supported() ? 'mac' : (settings.sttConfig().key ? 'cloud' : 'none');
  if (settings.sttConfig().key) return 'cloud';
  return macspeech.supported() ? 'mac' : 'none';
}

function sttReady() {
  const p = sttProvider();
  return p === 'cloud' || (p === 'mac' && macspeech.status().state !== 'denied');
}

function sttLabel() {
  const p = sttProvider();
  if (p === 'none') return 'NO API KEY';
  if (p === 'mac') {
    const st = macspeech.status().state;
    return { denied: 'MAC · PERMISSION OFF', building: 'MAC · PREPARING', starting: 'MAC · STARTING', error: 'MAC · ERROR' }[st] || 'MAC ON-DEVICE · FREE';
  }
  return `${settings.load().sttProvider.toUpperCase()} WHISPER`;
}

const clean = (text) => {
  const t = String(text || '').trim();
  return t === STT_PROMPT || HALLUCINATIONS.some((r) => r.test(t)) ? '' : t;
};

async function transcribe(wavBytes) {
  if (sttProvider() === 'mac') {
    if (!wavBytes || wavBytes.byteLength < 2000) return '';
    const r = await macspeech.transcribe(wavBytes, settings.load().sttLanguage || 'auto');
    return clean(r.text);
  }
  const { baseUrl, model, key } = settings.sttConfig();
  if (!key) throw new Error('Speech recognition needs an API key (OpenAI or Groq) in Settings.');
  if (!wavBytes || wavBytes.byteLength < 2000) return '';

  const form = new FormData();
  form.append('file', new Blob([wavBytes], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', model);
  form.append('prompt', STT_PROMPT);
  form.append('response_format', 'json');
  form.append('temperature', '0');

  const res = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 401) throw new Error('Speech recognition key was rejected. Check it in Settings.');
    throw new Error(`Speech recognition failed (${res.status}): ${body.slice(0, 160)}`);
  }
  const json = await res.json();
  const text = String(json.text || '').trim();
  if (text === STT_PROMPT || HALLUCINATIONS.some((r) => r.test(text))) return '';
  return text;
}

function ttsMode() {
  const s = settings.load();
  return s.ttsProvider === 'openai' && settings.getSecret('ttsKey') ? 'openai' : 'system';
}

// Returns MP3 bytes for one sentence.
async function synthesize(text) {
  const s = settings.load();
  const key = settings.getSecret('ttsKey');
  if (!key) throw new Error('No TTS key configured.');
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini-tts',
      voice: s.ttsVoice || 'onyx',
      input: String(text).slice(0, 4000),
      instructions: 'You are SAHIL, a refined AI assistant. Speak calmly and confidently with crisp diction, slightly brisk pace, warm but composed. If the text is Hindi, speak natural Hindi.',
      response_format: 'mp3',
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Voice synthesis failed (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

module.exports = { transcribe, synthesize, sttReady, sttLabel, sttProvider, ttsMode, macspeech };
