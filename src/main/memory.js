'use strict';
// Long-term memory, stored only on this computer (userData/memory.json):
//  - facts: things you told SAHIL to remember (name, preferences, …)
//  - recent: the last few exchanges, so a new session can pick up the thread
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const settings = require('./settings');

const MAX_FACTS = 200;
const MAX_RECENT = 24; // messages (12 exchanges)
let data = null;
let onChange = () => {};

const file = () => path.join(app.getPath('userData'), 'memory.json');
function load() {
  if (data) return data;
  try { data = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { data = {}; }
  data.facts = Array.isArray(data.facts) ? data.facts : [];
  data.recent = Array.isArray(data.recent) ? data.recent : [];
  return data;
}
function persist() {
  fs.writeFileSync(file(), JSON.stringify(data, null, 2), { mode: 0o600 });
  onChange(snapshot());
}

const enabled = () => settings.load().memoryEnabled !== false;
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');

function addFact(text) {
  const t = norm(text).slice(0, 300);
  if (!t) throw new Error('Nothing to remember.');
  if (!enabled()) throw new Error('Long-term memory is turned off in Settings.');
  load();
  const existing = data.facts.find((f) => f.text.toLowerCase() === t.toLowerCase());
  if (existing) return existing;
  // "The user's name is X" replaces any older name.
  if (/^the user's name is /i.test(t)) data.facts = data.facts.filter((f) => !/^the user's name is /i.test(f.text));
  const f = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: t, at: Date.now() };
  data.facts.push(f);
  if (data.facts.length > MAX_FACTS) data.facts.shift();
  persist();
  return f;
}

function forget(query) {
  load();
  const q = norm(query).toLowerCase();
  if (!q) return 0;
  const words = q.split(' ').filter((w) => w.length > 2);
  const before = data.facts.length;
  data.facts = data.facts.filter((f) => {
    const t = f.text.toLowerCase();
    return !(t.includes(q) || (words.length && words.every((w) => t.includes(w))));
  });
  if (data.facts.length !== before) persist();
  return before - data.facts.length;
}

function removeFact(id) {
  load();
  const before = data.facts.length;
  data.facts = data.facts.filter((f) => f.id !== id);
  if (before !== data.facts.length) persist();
}

function clear() {
  load();
  data.facts = [];
  data.recent = [];
  persist();
}

function addExchange(user, assistant) {
  if (!enabled() || !user || !assistant) return;
  load();
  data.recent.push({ role: 'user', text: norm(user).slice(0, 300), at: Date.now() });
  data.recent.push({ role: 'sahil', text: norm(assistant).slice(0, 300), at: Date.now() });
  data.recent = data.recent.slice(-MAX_RECENT);
  persist();
}

function snapshot() {
  load();
  return { enabled: enabled(), facts: data.facts.slice(), recentCount: data.recent.length };
}

// Text added to the AI's system prompt at the start of each conversation.
function promptBlock() {
  if (!enabled()) return '';
  load();
  const parts = [];
  if (data.facts.length) {
    parts.push('Things you remember about the user (long-term memory):');
    data.facts.forEach((f) => parts.push(`- ${f.text}`));
  }
  if (data.recent.length) {
    parts.push('', 'The end of your previous conversation with the user (for continuity; do not repeat it unprompted):');
    data.recent.forEach((m) => parts.push(`${m.role === 'user' ? 'User' : 'SAHIL'}: ${m.text}`));
  }
  return parts.join('\n');
}

module.exports = {
  addFact, forget, removeFact, clear, addExchange, snapshot, promptBlock,
  onChange: (fn) => { onChange = fn; },
};
