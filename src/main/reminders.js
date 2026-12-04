'use strict';
// Timers and reminders. Saved to disk so they survive a restart; anything
// that came due while SAHIL was closed fires on the next launch.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const MAX_MINUTES = 7 * 24 * 60;
let list = [];
const timers = new Map();
let onFire = () => {};
let onChange = () => {};

const file = () => path.join(app.getPath('userData'), 'reminders.json');
function persist() {
  try { fs.writeFileSync(file(), JSON.stringify(list, null, 2)); } catch { /* best effort */ }
  onChange(snapshot());
}

function fire(r, missed = false) {
  timers.delete(r.id);
  list = list.filter((x) => x.id !== r.id);
  persist();
  onFire({ ...r, missed });
}

function schedule(r) {
  const delay = r.dueAt - Date.now();
  if (delay <= 0) return fire(r, delay < -60000);
  timers.set(r.id, setTimeout(() => fire(r), delay));
}

function init(handlers) {
  onFire = handlers.onFire || onFire;
  onChange = handlers.onChange || onChange;
  try { list = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { list = []; }
  list.slice().forEach(schedule);
}

function add(minutes, message, kind = 'reminder') {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) throw new Error('The time must be more than zero.');
  if (m > MAX_MINUTES) throw new Error('I can set reminders up to 7 days ahead.');
  const r = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind,
    message: String(message || (kind === 'timer' ? 'Your timer is done.' : 'Reminder')).slice(0, 200),
    createdAt: Date.now(),
    dueAt: Date.now() + Math.round(m * 60000),
  };
  list.push(r);
  schedule(r);
  persist();
  return r;
}

function cancel(id) {
  const before = list.length;
  for (const r of list) {
    if (!id || r.id === id) { clearTimeout(timers.get(r.id)); timers.delete(r.id); }
  }
  list = id ? list.filter((r) => r.id !== id) : [];
  persist();
  return before - list.length;
}

const snapshot = () => list.slice().sort((a, b) => a.dueAt - b.dueAt);

function humanDelay(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.floor(m / 60), rm = m % 60;
  return `${h} hour${h === 1 ? '' : 's'}${rm ? ` ${rm} minute${rm === 1 ? '' : 's'}` : ''}`;
}

module.exports = { init, add, cancel, list: snapshot, humanDelay };
