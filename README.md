# SAHIL AI SYSTEM

A JARVIS-style AI desktop assistant built with Electron. It listens for **"Hello Sahil"**, understands English and Hindi, talks back, controls your computer, and uses Claude as its brain.

## Install as a Mac app

```bash
npm run install-app
```

Builds **SAHIL AI.app** and installs it into /Applications, so you can open it from Launchpad, Spotlight or the Dock. Settings → "Start SAHIL when I log in" makes it start with your Mac. Run the command again after changing the code.

## Run it (development)

```bash
npm install
npm start
```

Then click **⚙ Settings** and add:

| Key | What it powers | Required? |
|---|---|---|
| Groq API key (**free**) | The AI brain for free: natural conversation and smart tool use with open models. Get it at console.groq.com → API Keys, pick *Groq* as the AI engine in Settings | Default engine |
| Ollama (**free, offline**) | Runs the AI brain on your own computer — install from ollama.com, `ollama pull llama3.1`, pick *Ollama* in Settings | Alternative |
| Anthropic API key | Claude — the smartest brain (paid) | Optional |
| OpenAI **or** Groq key | Cloud speech recognition (Whisper) | Optional. **On a Mac, voice works with no key**: SAHIL uses Apple's free on-device recognition (English-India + Hindi). macOS asks once for Speech Recognition permission for "SAHIL Speech". |
| OpenAI key (voice) | Realistic neural voice (`gpt-4o-mini-tts`) | Optional. System voices are used otherwise |

Without any keys, typed commands and the quick-command buttons still work (open apps and sites, search, time, screenshot, system status). Even with no Anthropic key SAHIL answers maths ("15% of 2400", "25 guna 4"), "who is / what is …" and "… kaun hai / kya hai" from Wikipedia, jokes, coin and dice, and small talk; other questions open a Google search.

## Talking to SAHIL

- **"Hello Sahil"**: SAHIL says *"Hello Sir, how can I help you?"* and stays in conversation (default 25 s after the last exchange), so you don't need the wake word again.
- **"Sahil, open Chrome"**: wake word plus command in one go.
- **TALK button**, clicking the core, or **⌘/Ctrl + Shift + Space** (works from any app): push-to-talk. These also interrupt SAHIL mid-sentence.
- **Esc** stops speaking and cancels the current request.
- **"Goodbye"** / **"so jao"** ends the conversation. **"New conversation"** clears memory.

Built-in commands (instant, no AI needed): open/close Chrome, VS Code, Notepad (TextEdit on macOS), Safari, Firefox, Terminal, Finder, Calculator, Spotify, …; open YouTube, Google, Gmail, GitHub…; "search Google for …"; "play … on YouTube"; "what time is it"; "what's the date"; "take a screenshot"; "system status". Hindi works too: "साहिल, क्रोम खोलो", "समय क्या हुआ है".
**More commands**
- **Timers & reminders:** "set a timer for 5 minutes", "remind me in 20 minutes to drink water", "10 minute baad yaad dilana ki mummy ko call karna hai", "what are my reminders", "cancel all timers". SAHIL announces them out loud and shows a notification. They survive restarts.
- **Weather:** "what's the weather", "weather in Delhi", "mumbai ka mausam". Set your home city in Settings for the live widget.
- **Volume & music:** "volume up", "awaaz kam karo", "set volume to 40", "mute", "play music", "pause music", "next song", "gaana chalao". Music control works with Spotify or Apple Music on macOS.
- **Folders & lock:** "open downloads", "open documents folder", "lock the screen" (asks first).
- **Memory:** "my name is …", "remember that …", "what do you remember about me", "forget …", "delete all memories" (asks first). Stored only on this computer, in the Memory tab.
- **Daily briefing:** "daily briefing", "brief me", "aaj ka update": time, weather, battery, CPU and your next reminder. Can also play automatically at startup (Settings).
- **Mini mode:** "mini mode", "chhota ho jao", or the ⊙ button: SAHIL shrinks to a floating orb that stays on top and keeps listening. Click the orb to bring the full HUD back.
- **Themes:** "change theme", "theme badlo", "radar mode", "reactor theme", "circuit mode".

**Just for fun (stays open until you press ✕ / Esc or type "exit"):**
- **Alien contact** — "contact aliens" / "alien se milao", the ◬ button, or click the **UNKNOWN SIGNAL** that blinks on the HUD now and then. Warp jump, signal decode, a hologram visitor — then *talk to it* by typing or speaking ("what is your name?", "tum kahan se ho?"); it answers aloud in English or Hindi.
- **Hack mode** — "hacking mode" / "hack karo" or the ⌨ button opens an interactive movie-style console and mini-game: `target <name>` builds a target dossier, `target lock` fires the lock-on reticle, `firewall`/`breach` make you type a bypass key against the clock, `crack` is a PIN code-breaker game, and a live **network map** shows packets flying through proxies. Every aggressive move raises the **TRACE-BACK** meter — hit 100% and you're caught; `vpn` cools it down. Also `scan`, `decrypt`, `trace`, `download`, `status`, `self destruct`, `help`; ↑/↓ history and Tab completion. It is a cinematic simulation only — nothing touches the network or any real system.

On a Mac **any installed app** opens by name — "open Cursor", "Brave kholo", "launch Photo Booth" (apps are found only in the Applications folders; closing one asks first).

Everything else goes to Claude, which can use the same tools ("open the docs for React and search YouTube for a hooks tutorial").

## Themes & widgets

Five interfaces: **NEXUS**, **SENTINEL** (radar), **REACTOR** (blue holo deck), **CIRCUIT** (control central) and **WORKSHOP** (holographic lab: a 3D globe that assembles itself and can be spun by dragging, live CPU/memory/power gauges around it, hologram cards for every action and answer, target-lock brackets, holo projector table and a reticle that follows your mouse). Switch them with the ◐ button, in Settings, or by voice. Live widgets: weather with a 5-day forecast (Open-Meteo, no key needed), countdowns for timers, a CPU/network graph, and Terminal / Processes / Memory tabs.

## Proactive alerts & menu bar

SAHIL speaks up on its own when the battery drops to 20/10/5 %, the charger is plugged in or removed, the internet drops or comes back, or the CPU stays above 90 % for 30 seconds (turn off in Settings). A menu-bar icon offers Show, Mini Mode, Talk, Daily Briefing, Toggle Microphone, Next Theme and Quit.

## Security model

- API keys live only in the main process, encrypted with Electron `safeStorage` (OS keychain). The UI only ever learns *whether* a key is set.
- Renderer is sandboxed (`contextIsolation`, `sandbox`, no Node), with a strict CSP and a narrow preload bridge. IPC calls are checked to come from the HUD page.
- Computer control is allow-listed: fixed app table, `execFile` with argument arrays (never a shell string), http(s)-only URLs. Neither the AI nor the user can run arbitrary commands.
- **Sensitive actions ask first.** Closing apps shows an authorization prompt you answer by click or by voice ("yes"/"no", "haan"/"nahi"). It auto-denies after 30 s.
- Microphone permission is granted only for audio, only to the app's own page. Screenshots go to `~/Pictures/SAHIL Screenshots`.

## macOS permissions

On first use macOS will ask for **Microphone** (voice), **Automation** (to quit apps), and **Screen Recording** (screenshots). Allow them in System Settings → Privacy & Security if a prompt was dismissed.

## Packaging

```bash
npm run dist
```

builds a signed-ready app with `electron-builder` (mic/automation/screen usage strings and entitlements are in `package.json` and `build/`).

## Layout

```
main.js              window, permissions, IPC, command pipeline
preload.js           the only renderer ↔ system bridge
src/main/
  brain.js           AI brain: Claude, Groq or Ollama (tool use, conversation memory)
  intents.js         fast local English/Hindi command parser
  actions.js         tool definitions + validated executor + permission gate
  system.js          app/website/search/screenshot/volume control
  voice.js           Whisper speech-to-text, neural text-to-speech
  stats.js           CPU / RAM / battery / network telemetry
  offline.js         answers without the AI: maths, Wikipedia, jokes, small talk
  settings.js        settings + encrypted key storage
src/renderer/
  index.html, styles.css   HUD
  hud.js             animated core, grid, radar, waveform
  audio.js           mic + voice-activity detection, speech queue
  sfx.js             synthesized sound effects
  app.js             voice state machine and UI controller
```

Dev: `npm run dev` opens DevTools. `npm run check` syntax-checks every file.
