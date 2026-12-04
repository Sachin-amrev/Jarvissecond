'use strict';
// Live system telemetry for the dashboard.
const dns = require('dns').promises;
const os = require('os');
const si = require('systeminformation');

const state = {
  cpu: 0,
  ram: { usedPct: 0, usedGB: 0, totalGB: 0 },
  battery: { hasBattery: false, percent: null, charging: false },
  online: false,
  net: { down: 0, up: 0 },
  procs: [],
  latencyMs: null,
  uptimeSec: 0,
  host: os.hostname(),
  platform: `${os.type()} ${os.release()}`,
  cpuModel: (os.cpus()[0] || {}).model || 'CPU',
  cores: os.cpus().length,
};

async function pollFast() {
  try {
    const [load, mem] = await Promise.all([si.currentLoad(), si.mem()]);
    state.cpu = Math.round(load.currentLoad);
    // "active" excludes file cache, which matches what Activity Monitor/Task Manager call used.
    const used = mem.active || mem.used;
    state.ram = {
      usedPct: Math.round((used / mem.total) * 100),
      usedGB: +(used / 1e9).toFixed(1),
      totalGB: +(mem.total / 1e9).toFixed(1),
    };
  } catch { /* keep last values */ }
  state.uptimeSec = Math.round(os.uptime());
  try {
    const ns = await si.networkStats();
    const down = ns.reduce((n, i) => n + (i.rx_sec > 0 ? i.rx_sec : 0), 0);
    const up = ns.reduce((n, i) => n + (i.tx_sec > 0 ? i.tx_sec : 0), 0);
    state.net = { down: Math.round(down), up: Math.round(up) };
  } catch { /* ignore */ }
}

async function pollProcesses() {
  try {
    const p = await si.processes();
    state.procs = p.list
      .filter((x) => x.name && x.cpu !== undefined)
      .sort((a, b) => b.cpu - a.cpu)
      .slice(0, 8)
      .map((x) => ({ name: x.name.replace(/\.app$|\.exe$/i, '').slice(0, 28), cpu: +x.cpu.toFixed(1), mem: +(x.mem || 0).toFixed(1) }));
  } catch { /* ignore */ }
}

async function pollBattery() {
  try {
    const b = await si.battery();
    state.battery = { hasBattery: b.hasBattery, percent: b.hasBattery ? b.percent : null, charging: b.isCharging || b.acConnected };
  } catch { /* ignore */ }
}

async function pollNetwork() {
  const t0 = Date.now();
  try {
    await Promise.race([
      dns.resolve('www.google.com'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
    state.online = true;
    state.latencyMs = Date.now() - t0;
  } catch {
    state.online = false;
    state.latencyMs = null;
  }
}

function start(onUpdate) {
  const emit = () => onUpdate({ ...state });
  pollFast().then(emit);
  pollBattery().then(emit);
  pollNetwork().then(emit);
  pollProcesses().then(emit);
  const timers = [
    setInterval(() => pollFast().then(emit), 2000),
    setInterval(() => pollBattery().then(emit), 30000),
    setInterval(() => pollNetwork().then(emit), 10000),
    setInterval(() => pollProcesses().then(emit), 6000),
  ];
  return () => timers.forEach(clearInterval);
}

const snapshot = () => ({ ...state });

module.exports = { start, snapshot };
