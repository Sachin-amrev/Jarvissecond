'use strict';
// Computer control. Everything here is allow-listed: apps come from a fixed
// table, processes are launched with execFile (no shell string building), and
// URLs must be http(s). Nothing the AI or the user says is ever run as a raw
// shell command.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, shell, desktopCapturer, screen } = require('electron');

const PLATFORM = process.platform; // 'darwin' | 'win32' | 'linux'

// id -> per-platform launch/quit info.
//  mac:   application name for `open -a` / AppleScript quit
//  win:   [launch target for `start`, process image for taskkill]
//  linux: [binary, process name]
const APPS = {
  chrome: { label: 'Google Chrome', aliases: ['chrome', 'google chrome', 'क्रोम'], mac: 'Google Chrome', win: ['chrome', 'chrome.exe'], linux: ['google-chrome', 'chrome'] },
  vscode: { label: 'VS Code', aliases: ['vs code', 'vscode', 'visual studio code', 'code editor', 'वीएस कोड'], mac: 'Visual Studio Code', win: ['code', 'Code.exe'], linux: ['code', 'code'] },
  notepad: { label: PLATFORM === 'darwin' ? 'TextEdit' : 'Notepad', aliases: ['notepad', 'note pad', 'text edit', 'textedit', 'नोटपैड'], mac: 'TextEdit', win: ['notepad', 'notepad.exe'], linux: ['gedit', 'gedit'] },
  safari: { label: 'Safari', aliases: ['safari'], mac: 'Safari' },
  firefox: { label: 'Firefox', aliases: ['firefox', 'fire fox'], mac: 'Firefox', win: ['firefox', 'firefox.exe'], linux: ['firefox', 'firefox'] },
  edge: { label: 'Microsoft Edge', aliases: ['edge', 'microsoft edge'], mac: 'Microsoft Edge', win: ['msedge', 'msedge.exe'], linux: ['microsoft-edge', 'msedge'] },
  terminal: { label: 'Terminal', aliases: ['terminal', 'command prompt', 'cmd', 'टर्मिनल'], mac: 'Terminal', win: ['cmd', 'cmd.exe'], linux: ['gnome-terminal', 'gnome-terminal'] },
  files: { label: PLATFORM === 'darwin' ? 'Finder' : 'File Explorer', aliases: ['finder', 'file explorer', 'explorer', 'files', 'my computer'], mac: 'Finder', win: ['explorer', 'explorer.exe'], linux: ['nautilus', 'nautilus'] },
  calculator: { label: 'Calculator', aliases: ['calculator', 'calc', 'कैलकुलेटर'], mac: 'Calculator', win: ['calc', 'CalculatorApp.exe'], linux: ['gnome-calculator', 'gnome-calculator'] },
  spotify: { label: 'Spotify', aliases: ['spotify'], mac: 'Spotify', win: ['spotify', 'Spotify.exe'], linux: ['spotify', 'spotify'] },
  music: { label: 'Music', aliases: ['music', 'apple music', 'itunes'], mac: 'Music' },
  settings: { label: 'System Settings', aliases: ['settings', 'system settings', 'system preferences', 'सेटिंग्स'], mac: 'System Settings', win: ['ms-settings:', 'SystemSettings.exe'] },
  mail: { label: 'Mail', aliases: ['mail', 'email app'], mac: 'Mail' },
  notes: { label: 'Notes', aliases: ['notes', 'apple notes'], mac: 'Notes' },
  slack: { label: 'Slack', aliases: ['slack'], mac: 'Slack', win: ['slack', 'slack.exe'], linux: ['slack', 'slack'] },
  discord: { label: 'Discord', aliases: ['discord'], mac: 'Discord', linux: ['discord', 'Discord'] },
  telegram: { label: 'Telegram', aliases: ['telegram'], mac: 'Telegram' },
  zoom: { label: 'Zoom', aliases: ['zoom'], mac: 'zoom.us' },
  teams: { label: 'Microsoft Teams', aliases: ['teams', 'microsoft teams'], mac: 'Microsoft Teams' },
  calendar: { label: 'Calendar', aliases: ['calendar', 'कैलेंडर'], mac: 'Calendar' },
  photos: { label: 'Photos', aliases: ['photos', 'photo app'], mac: 'Photos' },
  messages: { label: 'Messages', aliases: ['messages', 'imessage'], mac: 'Messages' },
  appstore: { label: 'App Store', aliases: ['app store', 'appstore'], mac: 'App Store' },
  whatsapp: { label: 'WhatsApp', aliases: ['whatsapp', 'whats app', 'व्हाट्सएप'], mac: 'WhatsApp', win: ['whatsapp:', 'WhatsApp.exe'] },
};

const WEBSITES = {
  youtube: { label: 'YouTube', url: 'https://www.youtube.com', aliases: ['youtube', 'you tube', 'यूट्यूब'] },
  google: { label: 'Google', url: 'https://www.google.com', aliases: ['google', 'गूगल'] },
  gmail: { label: 'Gmail', url: 'https://mail.google.com', aliases: ['gmail', 'g mail', 'जीमेल'] },
  github: { label: 'GitHub', url: 'https://github.com', aliases: ['github', 'git hub'] },
  claude: { label: 'Claude', url: 'https://claude.ai', aliases: ['claude', 'claude ai'] },
  maps: { label: 'Google Maps', url: 'https://maps.google.com', aliases: ['maps', 'google maps'] },
  instagram: { label: 'Instagram', url: 'https://www.instagram.com', aliases: ['instagram', 'insta'] },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com', aliases: ['linkedin', 'linked in'] },
  stackoverflow: { label: 'Stack Overflow', url: 'https://stackoverflow.com', aliases: ['stack overflow', 'stackoverflow'] },
  wikipedia: { label: 'Wikipedia', url: 'https://www.wikipedia.org', aliases: ['wikipedia'] },
};

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 15000, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).toString().trim()));
      else resolve(stdout.toString());
    });
  });
}

function appSupported(id) {
  const a = APPS[id];
  if (!a) return false;
  return PLATFORM === 'darwin' ? Boolean(a.mac) : PLATFORM === 'win32' ? Boolean(a.win) : Boolean(a.linux);
}

function availableApps() {
  return Object.keys(APPS).filter(appSupported);
}

async function openApp(id) {
  const a = APPS[id];
  if (!a || !appSupported(id)) throw new Error(`"${id}" is not an application I can open on this computer.`);
  if (PLATFORM === 'darwin') {
    await run('open', ['-a', a.mac]);
  } else if (PLATFORM === 'win32') {
    // `start` is a cmd builtin; the target comes only from the table above.
    await run('cmd.exe', ['/d', '/c', 'start', '""', a.win[0]]);
  } else {
    const { spawn } = require('child_process');
    const child = spawn(a.linux[0], [], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  }
  return `Opened ${a.label}.`;
}

async function closeApp(id) {
  const a = APPS[id];
  if (!a || !appSupported(id)) throw new Error(`"${id}" is not an application I can close.`);
  if (PLATFORM === 'darwin') {
    await run('osascript', ['-e', `if application "${a.mac}" is running then tell application "${a.mac}" to quit`]);
  } else if (PLATFORM === 'win32') {
    await run('taskkill', ['/IM', a.win[1]]).catch(() => run('taskkill', ['/IM', a.win[1], '/F']));
  } else {
    await run('pkill', ['-x', a.linux[1]]).catch(() => {});
  }
  return `Closed ${a.label}.`;
}

function safeUrl(input) {
  let s = String(input || '').trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const u = new URL(s); // throws on garbage
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only web links can be opened.');
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') throw new Error('That does not look like a website address.');
  return u.toString();
}

async function openUrl(url) {
  const safe = safeUrl(url);
  await shell.openExternal(safe);
  return `Opened ${new URL(safe).hostname}.`;
}

async function openWebsite(id) {
  const w = WEBSITES[id];
  if (!w) throw new Error(`Unknown website "${id}".`);
  await shell.openExternal(w.url);
  return `Opened ${w.label}.`;
}

const SEARCH_ENGINES = {
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`,
};

async function search(query, engine = 'google') {
  const q = String(query || '').trim();
  if (!q) throw new Error('Search query is empty.');
  const build = SEARCH_ENGINES[engine] || SEARCH_ENGINES.google;
  await shell.openExternal(build(q));
  return `Searching ${engine in SEARCH_ENGINES ? engine : 'google'} for "${q}".`;
}

function timeInfo() {
  const now = new Date();
  return {
    time: now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    date: now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

function screenshotDir() {
  const dir = path.join(os.homedir(), 'Pictures', 'SAHIL Screenshots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Hides the SAHIL window, captures the screen, then restores the window.
async function takeScreenshot(win) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(screenshotDir(), `screenshot-${stamp}.png`);
  const wasVisible = win && !win.isDestroyed() && win.isVisible();
  if (wasVisible) win.hide();
  await new Promise((r) => setTimeout(r, 350));
  try {
    if (PLATFORM === 'darwin') {
      await run('screencapture', ['-x', file]);
    } else {
      const display = screen.getPrimaryDisplay();
      const { width, height } = display.size;
      const sf = display.scaleFactor || 1;
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round(width * sf), height: Math.round(height * sf) },
      });
      if (!sources.length) throw new Error('No screen available to capture.');
      fs.writeFileSync(file, sources[0].thumbnail.toPNG());
    }
  } finally {
    if (wasVisible) win.show();
  }
  if (!fs.existsSync(file)) {
    throw new Error('Screenshot failed. On macOS, allow Screen Recording for this app in System Settings → Privacy & Security.');
  }
  return { file, message: `Screenshot saved to Pictures/SAHIL Screenshots.` };
}

function revealFile(file) {
  shell.showItemInFolder(file);
}

async function setVolume(level) {
  const v = Math.max(0, Math.min(100, Math.round(Number(level))));
  if (Number.isNaN(v)) throw new Error('Volume must be a number from 0 to 100.');
  if (PLATFORM === 'darwin') await run('osascript', ['-e', `set volume output volume ${v}`]);
  else if (PLATFORM === 'linux') await run('amixer', ['-D', 'pulse', 'sset', 'Master', `${v}%`]);
  else throw new Error('Volume control is not supported on Windows yet.');
  return `Volume set to ${v} percent.`;
}

async function getVolume() {
  if (PLATFORM !== 'darwin') return null;
  return Number((await run('osascript', ['-e', 'output volume of (get volume settings)'])).trim());
}

// direction: 'up' | 'down' | 'mute' | 'unmute'
async function adjustVolume(direction) {
  if (PLATFORM === 'darwin') {
    if (direction === 'mute' || direction === 'unmute') {
      await run('osascript', ['-e', `set volume output muted ${direction === 'mute'}`]);
      return direction === 'mute' ? 'Sound muted.' : 'Sound unmuted.';
    }
    const cur = (await getVolume()) || 0;
    const next = Math.max(0, Math.min(100, cur + (direction === 'up' ? 12 : -12)));
    await run('osascript', ['-e', `set volume output volume ${next} without output muted`]);
    return `Volume ${direction === 'up' ? 'raised' : 'lowered'} to ${next} percent.`;
  }
  if (PLATFORM === 'linux') {
    const arg = { up: '10%+', down: '10%-', mute: 'mute', unmute: 'unmute' }[direction];
    await run('amixer', ['-D', 'pulse', 'sset', 'Master', arg]);
    return `Volume ${direction}.`;
  }
  throw new Error('Volume control is not supported on Windows yet.');
}

// action: 'play' | 'pause' | 'playpause' | 'next' | 'previous'
async function mediaControl(action) {
  if (PLATFORM === 'darwin') {
    const spotifyRunning = (await run('osascript', ['-e', 'application "Spotify" is running']).catch(() => 'false')).trim() === 'true';
    const player = spotifyRunning ? 'Spotify' : 'Music';
    const verb = { play: 'play', pause: 'pause', playpause: 'playpause', next: 'next track', previous: 'previous track' }[action];
    if (!verb) throw new Error('Unknown music action.');
    await run('osascript', ['-e', `tell application "${player}" to ${verb}`]);
    return { play: `Playing music in ${player}.`, pause: 'Music paused.', playpause: 'Toggled playback.', next: 'Next track.', previous: 'Previous track.' }[action];
  }
  if (PLATFORM === 'linux') {
    const arg = { play: 'play', pause: 'pause', playpause: 'play-pause', next: 'next', previous: 'previous' }[action];
    await run('playerctl', [arg]);
    return `Music: ${action}.`;
  }
  throw new Error('Music control is not supported on Windows yet.');
}

const FOLDERS = {
  downloads: () => app.getPath('downloads'),
  documents: () => app.getPath('documents'),
  desktop: () => app.getPath('desktop'),
  pictures: () => app.getPath('pictures'),
  music: () => app.getPath('music'),
  videos: () => app.getPath('videos'),
  home: () => app.getPath('home'),
  screenshots: () => screenshotDir(),
};

async function openFolder(id) {
  const get = FOLDERS[id];
  if (!get) throw new Error(`Unknown folder "${id}".`);
  const err = await shell.openPath(get());
  if (err) throw new Error(err);
  return `Opened your ${id} folder.`;
}

async function lockScreen() {
  if (PLATFORM === 'darwin') await run('pmset', ['displaysleepnow']);
  else if (PLATFORM === 'win32') await run('rundll32.exe', ['user32.dll,LockWorkStation']);
  else await run('loginctl', ['lock-session']);
  return 'Screen locked.';
}


// ---------- any installed app (macOS) ----------
// Apps are discovered from the standard Applications folders only, and opened
// by their bundle path — still no shell strings, nothing from outside the list.
const APP_DIRS = ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')];
let installedCache = null;
let installedAt = 0;
const HIDDEN_APPS = /^(sahil ai|sahil speech)$/i;

function installedApps() {
  if (PLATFORM !== 'darwin') return [];
  if (installedCache && Date.now() - installedAt < 120000) return installedCache;
  const seen = new Map();
  for (const dir of APP_DIRS) {
    let entries = [];
    try { entries = fs.readdirSync(dir); } catch { continue; }
    for (const e of entries) {
      if (!e.endsWith('.app')) continue;
      const name = e.slice(0, -4);
      if (HIDDEN_APPS.test(name) || seen.has(name.toLowerCase())) continue;
      seen.set(name.toLowerCase(), { name, path: path.join(dir, e) });
    }
  }
  installedCache = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  installedAt = Date.now();
  return installedCache;
}

const squash = (s) => s.toLowerCase().replace(/\.us$/, '').replace(/[^a-z0-9ऀ-ॿ]+/g, '');
const OPEN_FILLER = /\b(please|plz|sir|the|app|application|program|for me|open|launch|start|run|close|quit|exit|kill|khol(?:o|do|na)?|band|karo|kar|do|de|dijiye|chalu|zara|jara|mera|meri|my)\b|खोलो|खोल|बंद|करो|चालू/gi;

// Best installed app named in the text, or null.
function findInstalledApp(text, exactOnly = false) {
  const apps = installedApps();
  if (!apps.length) return null;
  const rest = String(text).replace(OPEN_FILLER, ' ').replace(/\s+/g, ' ').trim();
  const want = squash(rest);
  if (want.length < 2) return null;
  let best = null;
  for (const a of apps) {
    const n = squash(a.name);
    if (!n) continue;
    let score = 0;
    if (n === want) score = 100;
    else if (exactOnly) continue;
    else if (n.startsWith(want) && want.length >= 3) score = 60 + want.length;
    else if (want.includes(n) && n.length >= 4) score = 40 + n.length;
    if (score && (!best || score > best.score)) best = { a, score };
  }
  return best ? best.a.name : null;
}

async function openInstalledApp(name) {
  const a = installedApps().find((x) => x.name === name);
  if (!a) throw new Error(`I couldn't find an app called "${name}" on this Mac.`);
  await run('open', [a.path]);
  return `Opened ${a.name}.`;
}

async function closeInstalledApp(name) {
  const a = installedApps().find((x) => x.name === name);
  if (!a) throw new Error(`I couldn't find an app called "${name}" on this Mac.`);
  const safe = a.name.replace(/["\\]/g, '');
  await run('osascript', ['-e', `if application "${safe}" is running then tell application "${safe}" to quit`]);
  return `Closed ${a.name}.`;
}

// Fuzzy lookup used by the local intent parser.
function findApp(text) {
  const t = ` ${text.toLowerCase()} `;
  let best = null;
  for (const [id, a] of Object.entries(APPS)) {
    for (const alias of a.aliases) {
      if (t.includes(` ${alias} `) || t.includes(` ${alias}`) && alias.length > 3) {
        if (!best || alias.length > best.len) best = { id, len: alias.length };
      }
    }
  }
  return best && best.id;
}

function findWebsite(text) {
  const t = ` ${text.toLowerCase()} `;
  for (const [id, w] of Object.entries(WEBSITES)) {
    if (w.aliases.some((al) => t.includes(` ${al}`))) return id;
  }
  return null;
}

module.exports = {
  APPS, WEBSITES, SEARCH_ENGINES, availableApps, openApp, closeApp, openUrl, openWebsite,
  search, timeInfo, takeScreenshot, revealFile, setVolume, findApp, findWebsite, safeUrl,
  adjustVolume, mediaControl, openFolder, lockScreen, FOLDERS,
  installedApps, findInstalledApp, openInstalledApp, closeInstalledApp,
};
