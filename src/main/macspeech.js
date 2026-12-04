'use strict';
// Free on-device speech recognition on macOS via the SAHILSpeech helper app
// (src/native/SAHILSpeech.swift). The helper is compiled once with swiftc,
// launched with `open` so macOS gives it its own Speech Recognition
// permission, and spoken to over two named pipes.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app } = require('electron');

const SOURCE = path.join(__dirname, '..', 'native', 'SAHILSpeech.swift').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>ai.sahil.speech</string>
  <key>CFBundleName</key><string>SAHIL Speech</string>
  <key>CFBundleDisplayName</key><string>SAHIL Speech</string>
  <key>CFBundleExecutable</key><string>SAHILSpeech</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>SAHIL understands your voice commands on this Mac — free and offline.</string>
</dict></plist>`;

let state = process.platform === 'darwin' ? 'idle' : 'unsupported';
let detail = '';
let writer = null;
let seq = 0;
const pending = new Map();
let starting = null;

const dir = () => path.join(app.getPath('userData'), 'speech');
const bundle = () => path.join(dir(), 'SAHILSpeech.app');
const binary = () => path.join(bundle(), 'Contents', 'MacOS', 'SAHILSpeech');

function run(cmd, args, timeout = 180000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout }, (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout)));
  });
}

async function build() {
  const srcStat = fs.statSync(SOURCE);
  if (fs.existsSync(binary()) && fs.statSync(binary()).mtimeMs >= srcStat.mtimeMs) return;
  state = 'building';
  fs.mkdirSync(path.dirname(binary()), { recursive: true });
  fs.writeFileSync(path.join(bundle(), 'Contents', 'Info.plist'), PLIST);
  await run('xcrun', ['swiftc', '-O', '-swift-version', '5', '-framework', 'Speech', '-o', binary(), SOURCE]);
  await run('codesign', ['--force', '--sign', '-', bundle()]).catch(() => {});
}

function fail(msg) {
  state = 'error';
  detail = msg;
  for (const [, p] of pending) p.reject(new Error(msg));
  pending.clear();
  writer = null;
  starting = null;
}

function start() {
  if (state === 'unsupported') return Promise.reject(new Error('On-device speech needs macOS.'));
  if (state === 'ready' && writer) return Promise.resolve();
  if (starting) return starting;
  starting = (async () => {
    await build();
    state = 'starting';
    const tmp = path.join(dir(), 'run');
    fs.mkdirSync(tmp, { recursive: true });
    const reqFifo = path.join(tmp, `req-${process.pid}`);
    const resFifo = path.join(tmp, `res-${process.pid}`);
    for (const f of [reqFifo, resFifo]) { try { fs.unlinkSync(f); } catch { /* none */ } await run('mkfifo', [f]); }

    // Launched via LaunchServices so the permission belongs to the helper.
    run('open', ['-n', '-g', bundle(), '--args', reqFifo, resFifo]).catch((e) => fail(`Could not launch speech helper: ${e.message}`));

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Speech helper did not start. If macOS asked for Speech Recognition permission, please click Allow.')), 120000);
      const rs = fs.createReadStream(resFifo, { encoding: 'utf8' });
      let buf = '';
      rs.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (msg.type === 'ready') {
            clearTimeout(timer);
            if (msg.auth !== 'authorized') {
              state = 'denied';
              detail = 'Speech Recognition permission is off. Enable "SAHIL Speech" in System Settings → Privacy & Security → Speech Recognition.';
              reject(new Error(detail));
              return;
            }
            detail = (msg.locales || []).map((l) => `${l.id}${l.onDevice ? ' (on-device)' : ''}`).join(', ');
            state = 'ready';
            resolve();
          } else if (msg.type === 'result') {
            const p = pending.get(msg.id);
            if (p) { pending.delete(msg.id); p.resolve(msg); }
          }
        }
      });
      rs.on('close', () => { if (state === 'ready' || state === 'starting') fail('Speech helper stopped.'); });
      rs.on('error', (e) => fail(e.message));
      writer = fs.createWriteStream(reqFifo);
      writer.on('error', (e) => fail(e.message));
    });
  })().catch((e) => { if (state !== 'denied') fail(e.message); starting = null; throw e; });
  return starting;
}

async function transcribe(wavBytes, mode = 'auto') {
  await start();
  const id = String(++seq);
  const file = path.join(dir(), 'run', `utt-${process.pid}-${id}.wav`);
  fs.writeFileSync(file, Buffer.from(wavBytes));
  try {
    const result = await new Promise((resolve, reject) => {
      const t = setTimeout(() => { pending.delete(id); reject(new Error('On-device speech recognition timed out.')); }, 25000);
      pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      writer.write(`${JSON.stringify({ id, path: file, mode })}\n`);
    });
    return result;
  } finally {
    fs.unlink(file, () => {});
  }
}

function stop() {
  if (writer) { try { writer.end(); } catch { /* ignore */ } }
  writer = null;
}

module.exports = {
  start, transcribe, stop,
  status: () => ({ state, detail }),
  supported: () => process.platform === 'darwin',
};
