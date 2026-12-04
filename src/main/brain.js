'use strict';
// The AI brain: Claude with tool use, streaming, and conversation memory.
// Runs only in the main process — the API key never reaches the renderer.
const os = require('os');
const Anthropic = require('@anthropic-ai/sdk').default;
const settings = require('./settings');
const memory = require('./memory');
const { toolDefinitions } = require('./actions');

// Models that accept the server-side refusal fallback parameter.
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5']);
const MAX_STEPS = 8;

// Free brains speak the OpenAI-compatible chat API.
const GROQ_URL = 'https://api.groq.com/openai/v1';
const GROQ_PREFERRED = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'moonshotai/kimi-k2-instruct', 'qwen/qwen3-32b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];
const NOT_CHAT = /whisper|guard|tts|playai|orpheus|distil|compound|prompt-guard|safeguard/i;

const tidy = (t) => String(t || '')
  .replace(/<think>[\s\S]*?<\/think>/gi, '')
  .replace(/[*_#`]+/g, '')
  .replace(/\s+\n/g, '\n')
  .trim();

function systemPrompt(title) {
  const platform = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform] || process.platform;
  return [
    'You are SAHIL, an AI desktop assistant living on the user\'s computer — calm, capable and lightly witty, in the spirit of a refined AI butler.',
    `Address the user as "${title}".`,
    'Everything you write is spoken aloud by text-to-speech, so: keep replies short (usually one or two sentences; go longer only when asked to explain something), sound natural and conversational, and never use markdown, bullet points, code blocks, emojis or raw URLs.',
    'Language: answer in the language the user spoke. If they spoke Hindi or Hinglish, answer in Hindi written in Devanagari script. If they spoke English, answer in English.',
    'You can act on the computer only through your tools. Use them whenever the user asks you to open, close, search, capture or check something. Never claim you did something unless a tool result confirms it; if a tool fails or the user declines, say so briefly.',
    'For anything that depends on the current time or date, call get_current_time instead of guessing.',
    'You have long-term memory that survives restarts. When the user asks you to remember something, or tells you a lasting fact or preference about themselves, save it with remember_fact (briefly confirm you will remember it). Use forget_fact when asked to forget something. Use what you remember naturally; never invent memories.',
    'You can set spoken timers and reminders (set_reminder), control volume and music, open the user\'s folders, lock the screen, and check the weather.',
    `The computer runs ${platform}.`,
  ].join('\n');
}

class Brain {
  constructor({ actions, log }) {
    this.actions = actions;
    this.log = log;
    this.messages = [];
    this.client = null;
    this.clientKey = null;
    this.current = null; // active stream, for interruption
    this.systemText = null; // frozen per conversation so the prompt cache stays valid
    this.oa = []; // history for the OpenAI-compatible (free) brains
    this.modelCache = {};
  }

  provider() { return settings.load().aiProvider || 'claude'; }

  // Short label for the HUD.
  label() {
    const s = settings.load();
    const p = this.provider();
    if (p === 'groq') return `GROQ · FREE${this.modelCache.groq ? ` · ${this.modelCache.groq.split('/').pop().toUpperCase().slice(0, 18)}` : ''}`;
    if (p === 'ollama') return `OLLAMA · LOCAL${this.modelCache.ollama ? ` · ${this.modelCache.ollama.toUpperCase().slice(0, 16)}` : ''}`;
    return s.model.replace('claude-', '').toUpperCase();
  }

  getClient() {
    const key = settings.getSecret('anthropicKey');
    if (this.client && this.clientKey === key) return this.client;
    this.clientKey = key;
    // With no saved key the SDK falls back to ANTHROPIC_API_KEY / an `ant auth login` profile.
    this.client = key ? new Anthropic({ apiKey: key }) : new Anthropic();
    return this.client;
  }

  // True when a key is saved, set in the environment, or an `ant auth login` profile exists.
  isConfigured() {
    const p = this.provider();
    if (p === 'groq') return Boolean(settings.getSecret('groqKey'));
    if (p === 'ollama') return true;
    if (settings.getSecret('anthropicKey')) return true;
    if (process.env.ANTHROPIC_AUTH_TOKEN) return true;
    try {
      return require('fs').readdirSync(require('path').join(os.homedir(), '.config', 'anthropic')).length > 0;
    } catch { return false; }
  }

  reset() {
    this.abort();
    this.messages = [];
    this.oa = [];
    this.systemText = null;
  }

  abort() {
    if (this.current) { try { this.current.abort(); } catch { /* already done */ } }
  }

  // Records a locally handled exchange so the AI keeps the context.
  remember(userText, assistantText) {
    this.messages.push({ role: 'user', content: userText });
    this.messages.push({ role: 'assistant', content: assistantText });
    this.oa.push({ role: 'user', content: userText }, { role: 'assistant', content: assistantText });
    if (this.oa.length > 40) this.oa.splice(0, this.oa.length - 40);
  }

  // ---------- free brains (Groq / Ollama) ----------
  async compatConfig(p) {
    const s = settings.load();
    if (p === 'groq') {
      const key = settings.getSecret('groqKey');
      if (!key) throw new Error('AI brain offline: add your free Groq API key in Settings.');
      let model = s.groqModel || this.modelCache.groq;
      if (!model) {
        try {
          const r = await fetch(`${GROQ_URL}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) });
          if (r.status === 401) throw new Error('My Groq key was rejected. Please check it in Settings.');
          const ids = ((await r.json()).data || []).map((m) => m.id).filter((id) => !NOT_CHAT.test(id));
          model = GROQ_PREFERRED.find((m) => ids.includes(m)) || ids[0];
        } catch (e) {
          if (/rejected/.test(e.message)) throw e;
        }
        model = model || GROQ_PREFERRED[0];
        this.modelCache.groq = model;
      }
      return { baseUrl: GROQ_URL, key, model, name: 'Groq' };
    }
    const base = (s.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    let model = s.ollamaModel || this.modelCache.ollama;
    if (!model) {
      let tags;
      try {
        tags = await (await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) })).json();
      } catch {
        throw new Error('Ollama is not running. Install it free from ollama.com, open it, then try again.');
      }
      model = (tags.models || []).map((m) => m.name)[0];
      if (!model) throw new Error('Ollama has no model yet. In Terminal run: ollama pull llama3.1');
      this.modelCache.ollama = model;
    }
    return { baseUrl: `${base}/v1`, key: 'ollama', model, name: 'Ollama' };
  }

  async respondCompat(p, userText, { onDelta, onTool }) {
    const cfg = await this.compatConfig(p);
    const tools = toolDefinitions().map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
    const checkpoint = this.oa.length;
    this.oa.push({ role: 'user', content: userText });
    let spoken = '';
    const controller = new AbortController();
    this.current = { abort: () => controller.abort() };

    const call = async (withTools) => {
      const body = {
        model: cfg.model,
        messages: [{ role: 'system', content: this.systemText }, ...this.oa],
        temperature: 0.5,
        max_tokens: 1024,
        ...(withTools ? { tools, tool_choice: 'auto' } : {}),
      };
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      });
      if (res.ok) return res.json();
      const text = await res.text().catch(() => '');
      if (res.status === 401) throw new Error(`My ${cfg.name} key was rejected. Please check it in Settings.`);
      if (res.status === 429) throw new Error('The free AI limit is used up for now. Please try again in a minute.');
      const err = new Error(`${cfg.name} error ${res.status}: ${text.slice(0, 160)}`);
      err.toolFailed = res.status === 400 && /tool/i.test(text);
      err.badModel = res.status === 404 || /model.*(not found|decommission|does not exist)/i.test(text);
      throw err;
    };

    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        let data;
        try { data = await call(true); } catch (e) {
          if (e.badModel) { delete this.modelCache[p]; throw new Error(`That ${cfg.name} model isn't available. Clear the model field in Settings to pick one automatically.`); }
          if (!e.toolFailed) throw e;
          try { data = await call(true); } catch (e2) { if (!e2.toolFailed) throw e2; data = await call(false); }
        }
        const msg = (data.choices && data.choices[0] && data.choices[0].message) || {};
        const calls = msg.tool_calls || [];
        const content = tidy(msg.content);
        this.oa.push({ role: 'assistant', content: msg.content || '', ...(calls.length ? { tool_calls: calls } : {}) });
        if (content) { spoken += (spoken ? ' ' : '') + content; onDelta((spoken === content ? '' : ' ') + content); }
        if (!calls.length) return spoken.trim() || 'Done, Sir.';
        for (const tc of calls) {
          let input = {};
          try { input = JSON.parse(tc.function.arguments || '{}') || {}; } catch { /* bad JSON -> validator reports it */ }
          const r = await this.actions.execute(tc.function.name, input);
          onTool(tc.function.name, input, r);
          this.oa.push({ role: 'tool', tool_call_id: tc.id, content: r.text || (r.ok ? 'Done.' : 'Failed.') });
        }
      }
      return spoken.trim() || 'Done, Sir.';
    } catch (err) {
      this.oa.length = checkpoint;
      if (err.name === 'AbortError' && controller.signal.aborted) return spoken.trim();
      if (err.name === 'TimeoutError') throw new Error(`${cfg.name} took too long to answer. Please try again.`);
      if (err instanceof TypeError) throw new Error(`I can't reach ${cfg.name}. Check the internet connection.`);
      throw err;
    } finally {
      this.current = null;
      if (this.oa.length > 40) this.oa.splice(0, this.oa.length - 40);
    }
  }

  /**
   * Streams a reply. onDelta(text) receives live text; onTool(name, input, result)
   * fires after each tool call. Resolves to the full reply text.
   */
  async respond(userText, { onDelta = () => {}, onTool = () => {} } = {}) {
    const s = settings.load();
    if (!this.systemText) {
      const mem = memory.promptBlock();
      this.systemText = systemPrompt(s.userTitle) + (mem ? `\n\n${mem}` : '');
    }
    const p = this.provider();
    if (p === 'groq' || p === 'ollama') return this.respondCompat(p, userText, { onDelta, onTool });
    let client;
    try { client = this.getClient(); } catch (e) {
      throw new Error('AI brain offline: add your Anthropic API key in Settings.');
    }

    if (!this.systemText) {
      const mem = memory.promptBlock();
      this.systemText = systemPrompt(s.userTitle) + (mem ? `\n\n${mem}` : '');
    }
    const checkpoint = this.messages.length;
    this.messages.push({ role: 'user', content: userText });
    let spoken = '';

    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const params = {
          model: s.model,
          max_tokens: 64000,
          system: this.systemText,
          tools: toolDefinitions(),
          output_config: { effort: s.effort },
          messages: this.messages,
        };
        if (FALLBACK_MODELS.has(s.model)) {
          params.betas = ['server-side-fallback-2026-07-01'];
          params.fallbacks = 'default';
        }

        const stream = client.beta.messages.stream(params);
        this.current = stream;
        stream.on('text', (delta) => { spoken += delta; onDelta(delta); });

        const message = await stream.finalMessage();
        this.current = null;

        if (message.stop_reason === 'refusal') {
          this.messages.push({ role: 'assistant', content: message.content });
          const sorry = '\nI\'m afraid I can\'t help with that one.';
          onDelta(sorry);
          return (spoken + sorry).trim();
        }

        this.messages.push({ role: 'assistant', content: message.content });

        if (message.stop_reason === 'pause_turn') continue;

        const toolUses = message.content.filter((b) => b.type === 'tool_use');
        if (toolUses.length === 0) return spoken.trim();

        if (message.stop_reason === 'max_tokens') {
          throw new Error('Response was cut off before a tool call completed.');
        }

        // Separate spoken segments between tool steps.
        if (spoken && !/\s$/.test(spoken)) { spoken += ' '; onDelta(' '); }

        const results = [];
        for (const tu of toolUses) {
          const r = await this.actions.execute(tu.name, tu.input || {});
          onTool(tu.name, tu.input, r);
          results.push({
            type: 'tool_result',
            tool_use_id: tu.id,
            content: r.text || (r.ok ? 'Done.' : 'Failed.'),
            ...(r.ok ? {} : { is_error: true }),
          });
        }
        this.messages.push({ role: 'user', content: results });
      }
      return spoken.trim() || 'Done, Sir.';
    } catch (err) {
      this.current = null;
      // Roll back this turn so a failed request doesn't leave a dangling user message.
      this.messages.length = checkpoint;
      if (err instanceof Anthropic.APIUserAbortError) return spoken.trim();
      if (err instanceof Anthropic.AuthenticationError) throw new Error('My API key was rejected. Please check it in Settings.');
      if (err instanceof Anthropic.RateLimitError) throw new Error('I\'m being rate limited. Please try again in a moment.');
      if (err instanceof Anthropic.APIConnectionError) throw new Error('I can\'t reach my AI core. Check the internet connection.');
      if (err instanceof Anthropic.APIError) throw new Error(`AI error ${err.status || ''}: ${err.message}`);
      if (/api key|apiKey|authentication/i.test(String(err && err.message))) {
        throw new Error('AI brain offline: add your Anthropic API key in Settings.');
      }
      throw err;
    }
  }
}

module.exports = { Brain };
