'use strict';
// The only bridge between the HUD and the system. Exposes narrow, named
// functions — no raw ipcRenderer, no Node APIs, no secrets.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => {
  const listener = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('sahil', {
  process: (text) => ipcRenderer.invoke('assistant:process', text),
  abort: () => ipcRenderer.invoke('assistant:abort'),
  runAction: (name, input) => ipcRenderer.invoke('action:run', name, input),
  transcribe: (wavBytes) => ipcRenderer.invoke('stt:transcribe', wavBytes),
  synthesize: (text) => ipcRenderer.invoke('tts:synthesize', text),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  getStatus: () => ipcRenderer.invoke('status:get'),
  getStats: () => ipcRenderer.invoke('stats:get'),
  getWeather: (force) => ipcRenderer.invoke('weather:get', force),
  listReminders: () => ipcRenderer.invoke('reminders:list'),
  cancelReminder: (id) => ipcRenderer.invoke('reminders:cancel', id),
  getMemory: () => ipcRenderer.invoke('memory:get'),
  deleteMemory: (id) => ipcRenderer.invoke('memory:delete', id),
  clearMemory: () => ipcRenderer.invoke('memory:clear'),
  reveal: (file) => ipcRenderer.invoke('shell:reveal', file),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  quit: () => ipcRenderer.invoke('window:quit'),
  respondConfirm: (id, allow) => ipcRenderer.send('confirm:response', { id, allow }),
  onStats: on('stats'),
  onLog: on('log'),
  onDelta: on('ai:delta'),
  onTool: on('ai:tool'),
  onConfirm: on('confirm:request'),
  onConfirmCancel: on('confirm:cancel'),
  onHotkey: on('hotkey:activate'),
  onWeather: on('weather'),
  onReminders: on('reminders'),
  onReminderFire: on('reminder:fire'),
  onMemory: on('memory'),
  onAlert: on('alert'),
  onStatus: on('status'),
  onMiniState: on('mini:state'),
  onTrayMic: on('tray:mic'),
  onTrayTheme: on('tray:theme'),
  onTrayCommand: on('tray:command'),
  onUiState: on('ui:state'),
  sendUiState: (s) => ipcRenderer.send('ui:state', s),
  requestUiState: () => ipcRenderer.send('ui:state:request'),
  openMini: () => ipcRenderer.invoke('mini:open'),
  closeMini: () => ipcRenderer.invoke('mini:close'),
  getBriefing: (hindi) => ipcRenderer.invoke('briefing:get', hindi),
});
