'use strict';
// Spoken daily briefing and proactive system alerts.
const settings = require('./settings');
const stats = require('./stats');
const weather = require('./weather');
const reminders = require('./reminders');
const memory = require('./memory');

function userName() {
  const f = memory.snapshot().facts.find((x) => /^The user's name is /i.test(x.text));
  return f ? f.text.replace(/^The user's name is /i, '').replace(/\.$/, '').trim() : '';
}

async function compose(hindi = false) {
  const s = settings.load();
  const now = new Date();
  const h = now.getHours();
  const who = userName() || s.userTitle || 'Sir';
  const st = stats.snapshot();
  const rem = reminders.list();
  let w = null;
  try { w = await weather.get(); } catch { w = null; }
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const parts = [];

  if (hindi) {
    const greet = h < 12 ? 'सुप्रभात' : h < 17 ? 'नमस्ते' : 'शुभ संध्या';
    parts.push(`${greet} ${who}। अभी ${now.toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit' })} बजे हैं, ${now.toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long' })}।`);
    if (w && w.configured && !w.error) {
      const d = w.daily[0];
      parts.push(`${w.city} में ${w.temp} डिग्री है, आज ${d.min} से ${d.max} डिग्री रहेगा${d.rain >= 40 ? `, और बारिश की संभावना ${d.rain} प्रतिशत है` : ''}।`);
    }
    if (st.battery.hasBattery) parts.push(`बैटरी ${st.battery.percent} प्रतिशत है${st.battery.charging ? ' और चार्ज हो रही है' : ''}।`);
    parts.push(st.online ? 'इंटरनेट कनेक्टेड है।' : 'इंटरनेट अभी बंद है।');
    parts.push(rem.length ? `आपके ${rem.length} रिमाइंडर बाकी हैं। अगला है: ${rem[0].message}, ${reminders.humanDelay(rem[0].dueAt - Date.now())} में।` : 'कोई रिमाइंडर बाकी नहीं है।');
    parts.push('सभी सिस्टम ठीक काम कर रहे हैं।');
    return parts.join(' ');
  }

  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  parts.push(`${greet}, ${who}. It's ${time} on ${date}.`);
  if (w && w.configured && !w.error) {
    const d = w.daily[0];
    parts.push(`In ${w.city} it's ${w.temp} degrees and ${w.label.toLowerCase()}, with a high of ${d.max} and a low of ${d.min}${d.rain >= 40 ? `, and a ${d.rain} percent chance of rain, so take an umbrella` : ''}.`);
  }
  if (st.battery.hasBattery) parts.push(`Battery is at ${st.battery.percent} percent${st.battery.charging ? ' and charging' : ''}.`);
  parts.push(`CPU is at ${st.cpu} percent and memory at ${st.ram.usedPct} percent.`);
  if (!st.online) parts.push('The internet connection is currently down.');
  parts.push(rem.length
    ? `You have ${rem.length} pending reminder${rem.length === 1 ? '' : 's'}; the next is ${rem[0].message}, in ${reminders.humanDelay(rem[0].dueAt - Date.now())}.`
    : 'You have no pending reminders.');
  parts.push('All systems are operational.');
  return parts.join(' ');
}

// Watches telemetry and calls emit(message, level) when something needs attention.
function createAlerts(emit) {
  let lastCharging = null;
  let lastOnline = null;
  let cpuHighSince = 0;
  let cpuAlertAt = 0;
  const batteryWarned = new Set();

  return (st) => {
    const s = settings.load();
    const t = s.userTitle || 'Sir';
    const on = s.proactiveAlerts !== false;
    const now = Date.now();

    if (st.battery.hasBattery) {
      const { charging, percent } = st.battery;
      if (on && lastCharging !== null && charging !== lastCharging) {
        emit(charging ? `Charger connected. Battery at ${percent} percent.` : `Running on battery power, ${t}. ${percent} percent remaining.`, 'info');
      }
      if (charging) batteryWarned.clear();
      else {
        for (const lvl of [20, 10, 5]) {
          if (percent <= lvl && !batteryWarned.has(lvl)) {
            for (const l of [20, 10, 5]) if (l >= lvl) batteryWarned.add(l);
            if (on) emit(`${t}, battery is down to ${percent} percent. Please connect the charger.`, 'warn');
            break;
          }
        }
      }
      lastCharging = charging;
    }

    if (on && lastOnline !== null && st.online !== lastOnline) {
      emit(st.online ? 'Internet connection restored.' : `${t}, the internet connection has dropped.`, st.online ? 'info' : 'warn');
    }
    lastOnline = st.online;

    if (st.cpu >= 90) {
      if (!cpuHighSince) cpuHighSince = now;
      else if (on && now - cpuHighSince > 30000 && now - cpuAlertAt > 5 * 60000) {
        cpuAlertAt = now;
        const top = st.procs && st.procs[0];
        emit(`CPU has been above 90 percent for over 30 seconds${top ? `. The heaviest process is ${top.name}` : ''}.`, 'warn');
      }
    } else cpuHighSince = 0;
  };
}

module.exports = { compose, createAlerts };
