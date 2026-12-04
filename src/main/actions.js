'use strict';
// One executor shared by the voice intents, the HUD buttons and the AI brain,
// so every path goes through the same allow-list and permission checks.
const system = require('./system');
const stats = require('./stats');
const weather = require('./weather');
const reminders = require('./reminders');
const memory = require('./memory');

// Actions that can lose work or change the machine's state ask first.
const SENSITIVE = new Set(['close_application', 'close_installed_app', 'lock_screen', 'clear_memories']);

const appIds = () => system.availableApps();

// Claude tool definitions. Tool inputs are validated in validate() below
// before anything runs.
function toolDefinitions() {
  return [
    {
      name: 'open_application',
      description: 'Open a desktop application on the user\'s computer. Use for requests like "open Chrome", "launch VS Code", "notepad kholo".',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: { app: { type: 'string', enum: appIds(), description: 'Application id' } },
        required: ['app'],
        additionalProperties: false,
      },
    },
    {
      name: 'close_application',
      description: 'Quit a running desktop application. The user is asked to confirm first, because unsaved work may be lost.',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: { app: { type: 'string', enum: appIds() } },
        required: ['app'],
        additionalProperties: false,
      },
    },
    {
      name: 'open_website',
      description: 'Open a website in the default browser. Pass a full URL or a bare domain such as "youtube.com".',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
        additionalProperties: false,
      },
    },
    {
      name: 'web_search',
      description: 'Search the web in the user\'s browser. Use engine "youtube" to find or play videos and music.',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          engine: { type: 'string', enum: Object.keys(system.SEARCH_ENGINES) },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_current_time',
      description: 'Get the current local time, date and timezone. Call this whenever the answer depends on the current time or date.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'take_screenshot',
      description: 'Capture the whole screen and save it to the user\'s Pictures/SAHIL Screenshots folder.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'get_system_status',
      description: 'Read live CPU usage, RAM usage, battery level and internet connectivity.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'set_volume',
      description: 'Set the system output volume (0-100).',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: { level: { type: 'integer', minimum: 0, maximum: 100 } },
        required: ['level'],
        additionalProperties: false,
      },
    },
    {
      name: 'adjust_volume',
      description: 'Turn the system volume up or down a step, or mute/unmute it.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { direction: { type: 'string', enum: ['up', 'down', 'mute', 'unmute'] } }, required: ['direction'], additionalProperties: false },
    },
    {
      name: 'media_control',
      description: 'Control music playback in Spotify or Apple Music.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['play', 'pause', 'playpause', 'next', 'previous'] } }, required: ['action'], additionalProperties: false },
    },
    {
      name: 'open_folder',
      description: 'Open one of the user\'s standard folders in the file manager.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { folder: { type: 'string', enum: Object.keys(system.FOLDERS) } }, required: ['folder'], additionalProperties: false },
    },
    {
      name: 'lock_screen',
      description: 'Lock the computer screen. The user is asked to confirm first.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'set_reminder',
      description: 'Set a timer or reminder that SAHIL will announce out loud after the given number of minutes (use fractions for seconds, e.g. 0.5 = 30 seconds). Max 7 days.',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: {
          minutes: { type: 'number', minimum: 0.05, maximum: 10080 },
          message: { type: 'string', description: 'What to remind the user about, phrased to be spoken (e.g. "call your mother").' },
          kind: { type: 'string', enum: ['reminder', 'timer'] },
        },
        required: ['minutes', 'message'],
        additionalProperties: false,
      },
    },
    {
      name: 'list_reminders',
      description: 'List the pending timers and reminders.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'cancel_reminders',
      description: 'Cancel all pending timers and reminders.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'get_weather',
      description: 'Get current weather and a 5-day forecast. Omit city to use the user\'s home city from Settings.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { city: { type: 'string' } }, additionalProperties: false },
    },
    {
      name: 'remember_fact',
      description: 'Save something to long-term memory so you still know it in future sessions. Use when the user asks you to remember something, or shares a lasting fact or preference about themselves (name, birthday, favourite things, projects). Write it as a short third-person fact, e.g. "The user\'s favourite language is JavaScript."',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'], additionalProperties: false },
    },
    {
      name: 'forget_fact',
      description: 'Remove facts matching the text from long-term memory.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
    },
    {
      name: 'list_memories',
      description: 'List everything in long-term memory.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'clear_memories',
      description: 'Erase all long-term memory. The user is asked to confirm first.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    ...(system.installedApps().length ? [
      {
        name: 'open_installed_app',
        description: 'Open any other application installed on this Mac, by its exact name from the list. Use open_application first when the app is one of its ids.',
        eager_input_streaming: true,
        input_schema: {
          type: 'object',
          properties: { name: { type: 'string', enum: system.installedApps().map((a) => a.name) } },
          required: ['name'],
          additionalProperties: false,
        },
      },
      {
        name: 'close_installed_app',
        description: 'Quit an application installed on this Mac, by its exact name. The user is asked to confirm first.',
        eager_input_streaming: true,
        input_schema: {
          type: 'object',
          properties: { name: { type: 'string', enum: system.installedApps().map((a) => a.name) } },
          required: ['name'],
          additionalProperties: false,
        },
      },
    ] : []),
  ];
}

function validate(name, input) {
  const def = toolDefinitions().find((t) => t.name === name);
  if (!def) return `Unknown tool "${name}".`;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Input must be an object.';
  const { properties = {}, required = [] } = def.input_schema;
  for (const r of required) if (!(r in input)) return `Missing required field "${r}".`;
  for (const [k, v] of Object.entries(input)) {
    const p = properties[k];
    if (!p) return `Unexpected field "${k}".`;
    if (p.type === 'string' && typeof v !== 'string') return `"${k}" must be a string.`;
    if (p.type === 'integer' && !Number.isInteger(v)) return `"${k}" must be an integer.`;
    if (p.type === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return `"${k}" must be a number.`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of: ${p.enum.join(', ')}.`;
    if (p.minimum !== undefined && v < p.minimum) return `"${k}" is too small.`;
    if (p.maximum !== undefined && v > p.maximum) return `"${k}" is too large.`;
  }
  return null;
}

function describe(name, input) {
  const app = input.app && system.APPS[input.app] ? system.APPS[input.app].label : input.app;
  switch (name) {
    case 'close_application': return `Close ${app}? Unsaved work in it may be lost.`;
    case 'close_installed_app': return `Quit ${input.name}? Unsaved work in it may be lost.`;
    case 'lock_screen': return 'Lock the screen now?';
    case 'clear_memories': return 'Erase everything I remember about you? This cannot be undone.';
    default: return `Run "${name}"?`;
  }
}

function createActions({ getWindow, confirm, log }) {
  async function execute(name, input = {}) {
    // `open_known_site` is internal (HUD buttons / local intents), not an AI tool.
    const problem = name === 'open_known_site'
      ? (input && system.WEBSITES[input.site] ? null : 'Unknown website.')
      : validate(name, input);
    if (problem) return { ok: false, text: problem };

    if (SENSITIVE.has(name)) {
      const allowed = await confirm(describe(name, input));
      if (!allowed) {
        log('warn', `Permission denied: ${name}`);
        return { ok: false, denied: true, text: 'The user declined this action.' };
      }
    }

    log('exec', `${name} ${JSON.stringify(input)}`);
    try {
      switch (name) {
        case 'open_application': return { ok: true, text: await system.openApp(input.app) };
        case 'close_application': return { ok: true, text: await system.closeApp(input.app) };
        case 'open_installed_app': return { ok: true, text: await system.openInstalledApp(input.name) };
        case 'close_installed_app': return { ok: true, text: await system.closeInstalledApp(input.name) };
        case 'open_website': return { ok: true, text: await system.openUrl(input.url) };
        case 'open_known_site': return { ok: true, text: await system.openWebsite(input.site) };
        case 'web_search': return { ok: true, text: await system.search(input.query, input.engine) };
        case 'get_current_time': return { ok: true, text: JSON.stringify(system.timeInfo()), data: system.timeInfo() };
        case 'take_screenshot': {
          const shot = await system.takeScreenshot(getWindow());
          return { ok: true, text: shot.message, data: shot };
        }
        case 'get_system_status': {
          const s = stats.snapshot();
          return {
            ok: true,
            data: s,
            text: JSON.stringify({
              cpu_percent: s.cpu,
              ram_percent: s.ram.usedPct,
              ram_used_gb: s.ram.usedGB,
              ram_total_gb: s.ram.totalGB,
              battery_percent: s.battery.percent,
              charging: s.battery.charging,
              internet: s.online ? 'connected' : 'offline',
            }),
          };
        }
        case 'set_volume': return { ok: true, text: await system.setVolume(input.level) };
        case 'adjust_volume': return { ok: true, text: await system.adjustVolume(input.direction) };
        case 'media_control': return { ok: true, text: await system.mediaControl(input.action) };
        case 'open_folder': return { ok: true, text: await system.openFolder(input.folder) };
        case 'lock_screen': return { ok: true, text: await system.lockScreen() };
        case 'set_reminder': {
          const r = reminders.add(input.minutes, input.message, input.kind || 'reminder');
          return { ok: true, data: r, text: `${r.kind === 'timer' ? 'Timer' : 'Reminder'} set for ${reminders.humanDelay(r.dueAt - Date.now())} from now: ${r.message}` };
        }
        case 'list_reminders': {
          const l = reminders.list();
          return { ok: true, data: l, text: l.length ? l.map((r) => `${r.message} — in ${reminders.humanDelay(r.dueAt - Date.now())}`).join('\n') : 'No pending reminders.' };
        }
        case 'cancel_reminders': {
          const n = reminders.cancel();
          return { ok: true, data: n, text: n ? `Cancelled ${n} reminder${n === 1 ? '' : 's'}.` : 'There were no reminders to cancel.' };
        }
        case 'get_weather': {
          const w = await weather.get({ city: input.city });
          if (!w.configured) return { ok: false, text: 'No city is set. Ask the user which city, or tell them to set it in Settings.' };
          return { ok: true, data: w, text: JSON.stringify({ city: w.city, now: `${w.temp}${w.unit}, ${w.label}`, feels_like: w.feels, humidity: w.humidity, wind_kmh: w.wind, forecast: w.daily.map((d) => `${d.day}: ${d.label}, ${d.min}-${d.max}${w.unit}, rain ${d.rain}%`) }) };
        }
        case 'remember_fact': { const f = memory.addFact(input.fact); return { ok: true, data: f, text: `Saved to memory: ${f.text}` }; }
        case 'forget_fact': { const n = memory.forget(input.query); return { ok: true, data: n, text: n ? `Forgot ${n} item${n === 1 ? '' : 's'}.` : 'Nothing in memory matched that.' }; }
        case 'list_memories': {
          const m = memory.snapshot();
          return { ok: true, data: m, text: m.facts.length ? m.facts.map((f) => `- ${f.text}`).join('\n') : 'Long-term memory is empty.' };
        }
        case 'clear_memories': { memory.clear(); return { ok: true, text: 'Long-term memory erased.' }; }
        default: return { ok: false, text: `Unknown action ${name}.` };
      }
    } catch (err) {
      log('error', `${name} failed: ${err.message}`);
      return { ok: false, text: `Failed: ${err.message}` };
    }
  }

  return { execute };
}

module.exports = { toolDefinitions, createActions, SENSITIVE };
