'use strict';
const path = require('path');
const { app, BrowserWindow, ipcMain, session, systemPreferences, globalShortcut, shell, dialog, Notification, Tray, Menu, screen } = require('electron');

const settings = require('./src/main/settings');
const stats = require('./src/main/stats');
const intents = require('./src/main/intents');
const voice = require('./src/main/voice');
const system = require('./src/main/system');
const { createActions } = require('./src/main/actions');
const { Brain } = require('./src/main/brain');
const weather = require('./src/main/weather');
const reminders = require('./src/main/reminders');
const memory = require('./src/main/memory');

const INDEX = path.join(__dirname, 'src', 'renderer', 'index.html');
const MINI = path.join(__dirname, 'src', 'renderer', 'mini.html');
const briefing = require('./src/main/briefing');
const offline = require('./src/main/offline');
const icons = require('./src/main/icon');
const DEV = process.argv.includes('--dev');

let win = null;
let stopStats = null;
let weatherSvc = null;
let mini = null;
let tray = null;
let lastUiState = {};
let confirmSeq = 0;
const pendingConfirms = new Map();
const screenshots = new Set(); // files we created, the only ones "reveal" may open

app.setName('SAHIL AI');
// Dev aid: run against a throwaway profile (settings, memory, reminders).
if (DEV && process.env.SAHIL_USER_DATA) app.setPath('userData', process.env.SAHIL_USER_DATA);
// Let the HUD speak and play sound effects without waiting for a click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

// ---------- helpers ----------
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function log(level, message) {
  send('log', { level, message, at: Date.now() });
  if (DEV) console.log(`[${level}] ${message}`);
}

// Asks the user in the HUD (click or say "yes"/"no"). Auto-denies after 30 s.
function confirm(message) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve(false);
    const id = ++confirmSeq;
    const timer = setTimeout(() => { pendingConfirms.delete(id); send('confirm:cancel', { id }); resolve(false); }, 30000);
    pendingConfirms.set(id, (allow) => { clearTimeout(timer); pendingConfirms.delete(id); resolve(Boolean(allow)); });
    if (win.isMinimized()) win.restore();
    win.show();
    send('confirm:request', { id, message });
  });
}

const actions = createActions({ getWindow: () => win, confirm, log });
const brain = new Brain({ actions, log });

// Every IPC message must come from our own page.
function trusted(event) {
  const url = (event.senderFrame && event.senderFrame.url) || '';
  const p = url.startsWith('file://') ? decodeURIComponent(new URL(url).pathname) : '';
  return p.endsWith('/src/renderer/index.html') || p.endsWith('/src/renderer/mini.html');
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    return fn(...args);
  });
}

function status() {
  return {
    aiReady: brain.isConfigured(),
    aiLabel: brain.label(),
    sttReady: voice.sttReady(),
    sttLabel: voice.sttLabel(),
    ttsMode: voice.ttsMode(),
    platform: process.platform,
    apps: system.availableApps().map((id) => ({ id, label: system.APPS[id].label })),
  };
}

// ---------- assistant pipeline ----------
async function processCommand(text) {
  const clean = String(text || '').slice(0, 2000).trim();
  if (!clean) return { reply: '' };
  log('user', clean);

  const intent = intents.parse(clean);
  if (intent) {
    if (intent.kind === 'reset') { brain.reset(); const r = intent.say(); log('sahil', r); return { reply: r, kind: 'reset' }; }
    if (intent.kind === 'briefing') {
      const r = await briefing.compose(intent.hindi);
      brain.remember(clean, r);
      log('sahil', r);
      return { reply: r, kind: 'briefing' };
    }
    if (intent.kind === 'mini') {
      const r = intent.say();
      log('sahil', r);
      setTimeout(openMini, 1400); // let the reply start before the HUD hides
      return { reply: r, kind: 'mini' };
    }
    if (intent.kind === 'theme') {
      const order = ['nexus', 'sentinel', 'reactor', 'circuit', 'workshop'];
      const cur = order.indexOf(settings.load().theme);
      const theme = intent.theme === 'next' ? order[(cur + 1) % order.length] : intent.theme;
      settings.save({ theme });
      const r = intent.say(theme.toUpperCase());
      log('sahil', r);
      return { reply: r, kind: 'theme', theme };
    }
    if (intent.kind === 'fx') { const r = intent.say(); log('sahil', r); return { reply: r, kind: 'fx', fx: intent.fx, hindi: intent.hindi }; }
    if (intent.kind === 'sleep') { const r = intent.say(); log('sahil', r); return { reply: r, kind: 'sleep' }; }
    let result = null;
    if (intent.kind === 'action') {
      result = await actions.execute(intent.action, intent.input);
      if (result.data && result.data.file) screenshots.add(result.data.file);
    }
    const reply = intent.say(result || {});
    brain.remember(clean, reply);
    if (intent.action !== 'clear_memories') memory.addExchange(clean, reply);
    log('sahil', reply);
    return { reply, kind: intent.kind, action: intent.action, result: result && { ok: result.ok, file: result.data && result.data.file } };
  }

  const query = intents.stripWake(clean) || clean;
  const aiReady = brain.isConfigured();
  try {
    const off = await offline.answer(query, { aiReady, hindi: intents.isHindi(query), title: settings.load().userTitle || 'Sir' });
    if (off && off.reply) {
      if (off.source) log('sys', off.source);
      brain.remember(clean, off.reply);
      memory.addExchange(query, off.reply);
      log('sahil', off.reply);
      return { reply: off.reply, kind: 'offline' };
    }
    if (off && off.search) {
      const r = await actions.execute('web_search', { query: off.search, engine: 'google' });
      const reply = r.ok
        ? (intents.isHindi(query) ? 'मेरा AI ब्रेन अभी कनेक्ट नहीं है, इसलिए मैंने गूगल पर खोज दिया है।' : 'My AI core is not connected yet, so I have searched Google for that. Add a free Groq key in Settings for full conversations.')
        : r.text;
      log('sahil', reply);
      return { reply, kind: 'offline' };
    }
  } catch (err) { log('warn', `offline answer failed: ${err.message}`); }
  try {
    const reply = await brain.respond(query, {
      onDelta: (d) => send('ai:delta', d),
      onTool: (name, input, r) => {
        if (r.data && r.data.file) screenshots.add(r.data.file);
        send('ai:tool', { name, input, ok: r.ok, text: r.text, file: r.data && r.data.file });
      },
    });
    log('sahil', reply);
    memory.addExchange(query, reply);
    return { reply, streamed: true };
  } catch (err) {
    log('error', err.message);
    return { reply: err.message, error: true };
  }
}

// Start with the Mac/PC — only for the installed app (a dev run would register the bare Electron binary).
function applyLoginItem() {
  if (!app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: Boolean(settings.load().launchAtLogin), openAsHidden: false }); } catch { /* unsupported */ }
}

// ---------- mini orb ----------
function openMini() {
  if (mini && !mini.isDestroyed()) { mini.show(); return; }
  const { workArea } = screen.getPrimaryDisplay();
  mini = new BrowserWindow({
    width: 230, height: 290, x: workArea.x + workArea.width - 250, y: workArea.y + workArea.height - 310,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    focusable: true, title: 'SAHIL Mini',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mini.loadFile(MINI);
  mini.webContents.on('will-navigate', (e) => e.preventDefault());
  mini.on('closed', () => { mini = null; send('mini:state', false); if (win && !win.isVisible()) win.show(); });
  if (win) { if (win.isFullScreen()) win.setFullScreen(false); win.hide(); }
  send('mini:state', true);
  updateTray();
}

function closeMini() {
  if (mini && !mini.isDestroyed()) mini.close();
  if (win) { win.show(); win.focus(); }
}

function showMain() {
  if (mini) closeMini();
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

function updateTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'SAHIL AI SYSTEM', enabled: false },
    { type: 'separator' },
    { label: 'Show SAHIL', click: showMain },
    { label: mini ? 'Exit Mini Mode' : 'Mini Mode (floating orb)', click: () => (mini ? closeMini() : openMini()) },
    { label: 'Talk now  (⌘⇧Space)', click: () => { send('hotkey:activate'); } },
    { type: 'separator' },
    { label: 'Daily Briefing', click: () => send('tray:command', 'daily briefing') },
    { label: 'Toggle Microphone', click: () => send('tray:mic') },
    { label: 'Next Theme', click: () => { showMain(); send('tray:theme'); } },
    { type: 'separator' },
    { label: 'Quit SAHIL', click: () => app.quit() },
  ]));
}

function createTray() {
  try {
    tray = new Tray(icons.trayIcon());
    tray.setToolTip('SAHIL AI SYSTEM');
    tray.on('click', () => { if (process.platform !== 'darwin') showMain(); });
    updateTray();
  } catch (e) { console.error('[sahil] tray unavailable:', e.message); }
}

// ---------- window ----------
function createWindow() {
  const s = settings.load();
  win = new BrowserWindow({
    icon: process.platform === 'darwin' ? undefined : icons.appIcon(256),
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#01040a',
    fullscreen: s.startFullscreen,
    title: 'SAHIL AI SYSTEM',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false, // keep listening while in the background
    },
  });

  win.loadFile(INDEX);
  win.once('ready-to-show', () => { if (!s.startFullscreen) win.maximize(); win.show(); });

  // No navigation away from the HUD and no new windows; external links go to the browser.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV && !process.env.SAHIL_SNAPSHOT) win.webContents.openDevTools({ mode: 'detach' });
  // Dev aid: SAHIL_SNAPSHOT=/path.png writes a screenshot of the HUD after it boots.
  if (DEV && process.env.SAHIL_SNAPSHOT) {
    win.webContents.on('console-message', (e) => console.log('[renderer]', e.message));
    setTimeout(async () => {
      if (process.env.SAHIL_EVAL) console.log('[eval]', JSON.stringify(await win.webContents.executeJavaScript(process.env.SAHIL_EVAL)));
      if (process.env.SAHIL_ICON_OUT) require('fs').writeFileSync(process.env.SAHIL_ICON_OUT, icons.appIcon(256).toPNG());
      const target = process.env.SAHIL_SNAPSHOT_MINI && mini ? mini : win;
      const img = await target.webContents.capturePage();
      require('fs').writeFileSync(process.env.SAHIL_SNAPSHOT, img.toPNG());
      console.log('snapshot written');
    }, Number(process.env.SAHIL_SNAPSHOT_DELAY || 7000));
  }

  win.on('closed', () => { console.log('[sahil] main window closed'); win = null; });
  win.webContents.on('render-process-gone', (_e, d) => console.error('[sahil] renderer gone:', d.reason, d.exitCode));
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) console.error('[renderer]', e.message); });
}

function setupPermissions() {
  const ses = session.defaultSession;
  // Only microphone access, only for our own page.
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const own = (details.requestingUrl || '').startsWith('file://');
    const audioOnly = permission === 'media' && (!details.mediaTypes || details.mediaTypes.every((t) => t === 'audio'));
    callback(own && audioOnly);
  });
  ses.setPermissionCheckHandler((wc, permission, origin, details) => {
    return permission === 'media' && (!details || !details.mediaType || details.mediaType === 'audio');
  });
}

// ---------- IPC ----------
function setupIpc() {
  handle('assistant:process', (text) => processCommand(text));
  handle('assistant:abort', () => { brain.abort(); return true; });
  handle('action:run', async (name, input) => {
    const r = await actions.execute(String(name), input && typeof input === 'object' ? input : {});
    if (r.data && r.data.file) screenshots.add(r.data.file);
    return { ok: r.ok, denied: r.denied, text: r.text, file: r.data && r.data.file, data: name === 'get_current_time' ? r.data : undefined };
  });
  handle('stt:transcribe', async (bytes) => {
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) throw new Error('Bad audio');
    return voice.transcribe(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
  });
  handle('tts:synthesize', (text) => voice.synthesize(String(text || '')));
  handle('settings:get', () => settings.publicSettings());
  handle('settings:save', (patch) => {
    const before = settings.load();
    const prev = `${before.weatherCity}|${before.tempUnit}`;
    const out = settings.save(patch);
    applyLoginItem();
    if (weatherSvc && `${out.weatherCity}|${out.tempUnit}` !== prev) weatherSvc.refresh();
    return { settings: out, status: status() };
  });
  handle('status:get', () => status());
  handle('stats:get', () => stats.snapshot());
  handle('weather:get', (force) => weather.get({ force: Boolean(force) }).catch((e) => ({ configured: true, error: e.message })));
  handle('reminders:list', () => reminders.list());
  handle('reminders:cancel', (id) => reminders.cancel(typeof id === 'string' ? id : undefined));
  handle('memory:get', () => memory.snapshot());
  handle('memory:delete', (id) => { memory.removeFact(String(id)); return memory.snapshot(); });
  handle('memory:clear', async () => {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Erase memory'], defaultId: 0, cancelId: 0, message: 'Erase everything SAHIL remembers about you?', detail: 'This cannot be undone.' });
    if (r.response === 1) memory.clear();
    return memory.snapshot();
  });
  handle('shell:reveal', (file) => { if (screenshots.has(file)) system.revealFile(file); return true; });
  handle('window:fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); return win && win.isFullScreen(); });
  handle('window:minimize', () => { if (win) win.minimize(); return true; });
  handle('window:quit', () => { app.quit(); return true; });
  handle('mini:open', () => { openMini(); return true; });
  handle('mini:close', () => { closeMini(); return true; });
  handle('briefing:get', (hindi) => briefing.compose(Boolean(hindi)));
  ipcMain.on('ui:state', (event, payload) => {
    if (!trusted(event) || !payload || typeof payload !== 'object') return;
    lastUiState = { ...lastUiState, ...payload };
    if (mini && !mini.isDestroyed()) mini.webContents.send('ui:state', payload);
  });
  ipcMain.on('ui:state:request', (event) => {
    if (trusted(event) && mini && !mini.isDestroyed()) mini.webContents.send('ui:state', lastUiState);
  });

  ipcMain.on('confirm:response', (event, { id, allow } = {}) => {
    if (!trusted(event)) return;
    const resolve = pendingConfirms.get(id);
    if (resolve) resolve(allow);
  });
}

// ---------- lifecycle ----------
app.whenReady().then(async () => {
  setupPermissions();
  setupIpc();
  createWindow();

  if (process.platform === 'darwin') {
    try { await systemPreferences.askForMediaAccess('microphone'); } catch { /* user can grant later */ }
  }

  const watchAlerts = briefing.createAlerts((message, level) => {
    log(level === 'warn' ? 'warn' : 'sys', message);
    send('alert', { message, level });
    if (level === 'warn' && Notification.isSupported() && (!win || !win.isVisible() || !win.isFocused())) {
      new Notification({ title: 'SAHIL · Alert', body: message }).show();
    }
  });
  stopStats = stats.start((s) => { send('stats', s); watchAlerts(s); });
  createTray();
  applyLoginItem();
  // Warm up free on-device speech so the one-time permission prompt shows now, not mid-command.
  if (voice.sttProvider() === 'mac') {
    voice.macspeech.start()
      .then(() => { log('sys', `On-device speech ready (${voice.macspeech.status().detail}). No API key needed.`); send('status', status()); })
      .catch((e) => { log('warn', e.message); send('status', status()); });
  }
  if (DEV && process.env.SAHIL_STT_TEST) {
    (async () => {
      for (const f of process.env.SAHIL_STT_TEST.split(',')) {
        const t0 = Date.now();
        try {
          const r = await voice.macspeech.transcribe(require('fs').readFileSync(f), settings.load().sttLanguage || 'auto');
          console.log(`[stt-test] ${path.basename(f)} -> "${r.text}" [${r.locale}] (${Date.now() - t0} ms) alts=${JSON.stringify(r.alternatives)}`);
        } catch (e) { console.log(`[stt-test] ${path.basename(f)} ERROR ${e.message}`); }
      }
    })();
  }
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(icons.appIcon(512));
  weatherSvc = weather.start((w) => send('weather', w));
  memory.onChange((m) => send('memory', m));
  reminders.init({
    onChange: (l) => send('reminders', l),
    onFire: (r) => {
      log('warn', `${r.kind === 'timer' ? 'Timer' : 'Reminder'}: ${r.message}${r.missed ? ' (missed while SAHIL was closed)' : ''}`);
      send('reminder:fire', r);
      if (Notification.isSupported()) new Notification({ title: r.kind === 'timer' ? 'SAHIL · Timer' : 'SAHIL · Reminder', body: r.message, silent: false }).show();
      if (win && !win.isDestroyed() && !win.isFocused()) win.flashFrame(true);
    },
  });

  // Push-to-talk from anywhere.
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    send('hotkey:activate');
  });

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else showMain(); });
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('will-quit', () => {
  voice.macspeech.stop(); globalShortcut.unregisterAll(); if (stopStats) stopStats(); });
app.on('window-all-closed', () => { console.log('[sahil] all windows closed, quitting'); app.quit(); });
app.on('before-quit', () => console.log('[sahil] before-quit', new Error().stack.split('\n').slice(1, 4).join(' | ')));

// Refuse any webview / remote content.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
});
