'use strict';
// Fast local command parser (English + Hindi/Hinglish). Handles the core
// commands instantly and offline; anything it doesn't recognise goes to the
// AI brain.
const system = require('./system');

const WAKE_PREFIX = /^\s*(?:(?:hello|hi|hey|ok|okay|हेलो|हैलो|नमस्ते)[\s,]+)?(?:sahil|saahil|sahel|sahill|साहिल|साहील)[\s,.!:-]*/i;

const isHindi = (t) =>
  /[ऀ-ॿ]/.test(t) ||
  /\b(kholo|khol\s?do|band\s?karo|band\s?kar\s?do|kya|hai|samay|baje|kitne|dikhao|chalao|bajao|karo|kardo|lo)\b/i.test(t);

function stripWake(text) {
  return String(text || '').replace(WAKE_PREFIX, '').trim();
}

const R = {
  reset: /\b(new conversation|start over|clear (?:the )?(?:memory|conversation|history|chat)|forget everything)\b|नई बातचीत|सब भूल जाओ/i,
  sleep: /\b(go to sleep|stop listening|goodbye|good bye|bye sahil|that'?s all|that will be all|so jao)\b|सो जाओ|अलविदा|बस इतना ही/i,
  time: /\b(what(?:'s| is)? (?:the )?time|time (?:is it|kya hai|batao)|current time|kitne baje)\b|समय|कितने बजे|टाइम/i,
  date: /\b(what(?:'s| is)? (?:the |today'?s )?date|today'?s date|what day is (?:it|today)|aaj (?:ki )?(?:kya )?date)\b|तारीख|आज कौन सा दिन/i,
  weather: /\b(weather|temperature outside|forecast|mausam|barish|baarish|is it (?:going to )?rain)\b|मौसम|तापमान|बारिश/i,
  reminder: /\b(timer|remind|reminder|alarm|yaad dila\w*)\b|याद दिला|टाइमर|रिमाइंडर/i,
  listReminders: /\b(?:what are|list|show|any)\s+(?:my\s+)?(?:reminders|timers)\b|\bpending (?:reminders|timers)\b/i,
  cancelReminders: /\b(?:cancel|clear|delete|stop|remove)\s+(?:all\s+)?(?:the\s+|my\s+)?(?:reminders?|timers?|alarms?)\b|\b(?:timer|reminder)\s+(?:band|cancel)\s+kar/i,
  volSet: /\b(?:set\s+)?(?:the\s+)?volume\s+(?:to\s+|at\s+)?(\d{1,3})\s*(?:%|percent)?\b/i,
  mute: /\b(un)?mute\b|\b(?:awaaz|aawaz|sound)\s+(band|chalu|on|off)\b/i,
  volUp: /\b(?:volume|awaaz|aawaz|sound)\b.*\b(up|increase|raise|badhao|badha do|tez|zyada|louder)\b|\b(?:turn it up|louder)\b|आवाज़ बढ़ा|वॉल्यूम बढ़ा/i,
  volDown: /\b(?:volume|awaaz|aawaz|sound)\b.*\b(down|decrease|lower|kam|dheere|dheema|quieter)\b|\b(?:turn it down|quieter)\b|आवाज़ कम|वॉल्यूम कम/i,
  musicPlay: /^(?:please\s+)?(?:play|resume|start)\s+(?:the\s+|some\s+)?(?:music|song|songs|gaana|gana)\s*[.!]*$|\b(?:gaana|gana|music)\s+(?:chalao|bajao|play karo|shuru karo)\b|गाना (?:चलाओ|बजाओ)/i,
  musicPause: /\b(?:pause|stop)\s+(?:the\s+)?(?:music|song|gaana|playback)\b|\b(?:gaana|gana|music)\s+(?:band|roko|rok do|pause)\b|गाना (?:बंद|रोको)/i,
  musicNext: /\b(?:next|agla|skip(?: this)?)\s+(?:song|track|gaana)\b|^skip[.!]*$|अगला गाना/i,
  musicPrev: /\b(?:previous|pichla|last)\s+(?:song|track|gaana)\b|पिछला गाना/i,
  folder: /\b(downloads?|documents?|desktop|pictures|videos|movies|screenshots|home)\b(?:\s+folder)?|\bmusic\s+folder\b|डाउनलोड/i,
  lock: /\b(?:lock (?:the |my )?(?:screen|computer|pc|mac|laptop|system)|screen lock)\b|लॉक कर/i,
  memName: /^(?:my name is|i am called|call me|mera naam)\s+([\p{L} .'-]{2,40}?)(?:\s+hai)?[.!]*$/iu,
  memRemember: /^(?:please\s+)?(?:remember|yaad rakhna|yaad rakho)\s+(?:that\s+|ki\s+)?(.{3,})$/i,
  memRecall: /\b(?:what do you (?:remember|know) about me|what do you remember|tumhe? (?:kya|mere baare mein kya) yaad hai|show (?:your |my )?memor(?:y|ies))\b|तुम्हें क्या याद है/i,
  memForget: /^(?:please\s+)?forget\s+(?:that\s+|about\s+)?(.{3,})$|^(.{3,}?)\s+bhool jao$/i,
  memClear: /\b(?:delete|erase|wipe)\s+(?:all\s+)?(?:your\s+|my\s+)?(?:long[- ]term\s+)?memor(?:y|ies)\b|\bforget everything about me\b|\b(?:saari|sab)\s+yaad(?:ein|e)?\s+(?:mita|delete)|सारी यादें मिटा/i,
  alien: /\b(aliens?|extra.?terrestrials?|ufo|outer space beings?)\b|एलियन/i,
  hack: /\b(hack|hacking|hacker|breach)\b|हैक/i,
  briefing: /\b(daily briefing|briefing|morning report|daily report|daily update|status update|brief me|aaj ka update|aaj ki report)\b|ब्रीफिंग|आज का अपडेट/i,
  mini: /\b(mini mode|compact mode|minimi[sz]e yourself|go small|small mode|floating mode|chhota ho jao|chhote ho jao)\b|छोटा हो जाओ/i,
  status: /\b(system (?:status|report)|status report|diagnostics|cpu usage|ram usage|battery (?:level|status)|how(?:'s| is) (?:the |my )?(?:system|battery|computer))\b|सिस्टम स्टेटस|बैटरी/i,
  theme: /\b(?:change|switch|next|cycle)\s+(?:the\s+|my\s+)?(?:theme|ui|interface|skin|look|mode)\b|\b(?:theme|ui|interface)\s+(?:badlo|change\s+karo|badal\s+do)\b|\b(?:nexus|sentinel|radar|reactor|holo|circuit|workshop|stark|lab|hologram)\s+(?:theme|mode|ui|interface)\b|थीम/i,
  screenshot: /\b(screenshot|screen shot|screen ?grab|capture (?:the |my )?screen)\b|स्क्रीनशॉट/i,
  close: /\b(close|quit|exit|kill|band\s?karo|band\s?kar\s?do)\b|बंद/i,
  open: /\b(open|launch|start|run|khol(?:o|do|na)?|chalu\s?karo)\b|खोलो|खोल|चालू/i,
  searchEn: /^(?:please\s+)?(?:search|google|look up|find)\s+(?:(google|youtube|bing|wikipedia)\s+)?(?:for\s+)?(.+?)(?:\s+on\s+(google|youtube|bing|wikipedia))?[.?!]*$/i,
  play: /^(?:please\s+)?play\s+(.+?)(?:\s+on\s+youtube)?[.?!]*$/i,
  searchHi: /^(.+?)\s+(?:ko\s+)?(?:google\s+(?:par|pe)\s+|youtube\s+(?:par|pe)\s+)?(?:search|सर्च|खोजो|dhundo|dhoondo)\s*(?:karo|करो|kar\s?do)?[.?!]*$/i,
};

const reply = (hi, en, hindi) => (hindi ? hi : en);

const NUM_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, half: 0.5,
  ek: 1, do: 2, does: 10, dus: 10, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, das: 10, pandrah: 15, bees: 20, tees: 30, aadha: 0.5,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'दस': 10, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30 };
const DURATION = /(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|half(?: an?)?|ek|do|does|dus|teen|chaa?r|paa?nch|das|pandrah|bees|tees|aadha|एक|दो|तीन|चार|पां?च|पाँच|दस|पंद्रह|बीस|तीस)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|ghante|ghanta|minat|second|सेकंड|मिनट|घंटे|घंटा)/i;

function parseDuration(text) {
  const m = text.match(DURATION);
  if (!m) return null;
  const raw = m[1].toLowerCase().replace(/^half.*/, 'half');
  const n = /^\d/.test(raw) ? parseFloat(raw) : NUM_WORDS[raw] ?? NUM_WORDS[m[1]];
  if (!n) return null;
  const u = m[2].toLowerCase();
  const minutes = /^(s|सेकंड)/.test(u) ? n / 60 : /^(h|ghant|घंट)/.test(u) ? n * 60 : n;
  return { minutes, match: m[0] };
}

function reminderMessage(text, durationText) {
  let t = text.replace(durationText, ' ');
  const m = t.match(/\b(?:to|that|about|ki|ke liye)\s+(.+)$/i) || t.match(/(?:कि|की)\s+(.+)$/);
  if (!m) return '';
  return m[1]
    .replace(/\b(in|after|baad|ke baad|mein|me|please|plz|hai|na)\s*[.?!]*$/gi, '')
    .replace(/\s+(in|after)\s*$/i, '')
    .replace(/[.?!]+$/, '')
    .trim();
}

/**
 * Returns null when the text is not a recognised command, else
 * { kind: 'action'|'reset'|'sleep'|'time'|'date', action?, input?, say(result) }.
 */
function parse(rawText) {
  const text = stripWake(rawText).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const hindi = isHindi(text);
  const words = text.split(' ').length;

  // ----- long-term memory -----
  if (R.memClear.test(text)) {
    return { kind: 'action', action: 'clear_memories', input: {}, say: (r) => r.ok ? reply('ठीक है, मैंने सब भुला दिया।', 'Done. My long-term memory is now empty.', hindi) : r.denied ? reply('ठीक है, सब याद रहेगा।', 'Understood, I will keep my memories.', hindi) : r.text };
  }
  let mm = text.match(R.memName);
  if (mm) {
    const name = mm[1].trim();
    return { kind: 'action', action: 'remember_fact', input: { fact: `The user's name is ${name}.` }, say: (r) => r.ok ? reply(`नमस्ते ${name}, मैं आपका नाम याद रखूँगा।`, `Nice to meet you, ${name}. I'll remember that.`, hindi) : r.text };
  }
  if (R.memRecall.test(text) && words <= 10) {
    return { kind: 'action', action: 'list_memories', input: {}, say: (r) => {
      const f = r.data && r.data.facts;
      if (!f || !f.length) return reply('अभी मुझे आपके बारे में कुछ याद नहीं है।', "I don't have anything in long-term memory yet.", hindi);
      const spoken = f.map((x) => x.text.replace(/^The user's\b/i, 'your').replace(/^The user is\b/i, 'you are').replace(/^The user\b/i, 'you').replace(/[.]?$/, '.')).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');
      return reply(`मुझे ये याद है: ${f.map((x) => x.text).join(' ')}`, `Here's what I remember: ${spoken}`, hindi);
    } };
  }
  mm = text.match(R.memRemember);
  if (mm && !R.reminder.test(text)) {
    const fact = mm[1].replace(/[.!]+$/, '').trim()
      .replace(/^my\b/i, "The user's").replace(/^i am\b/i, 'The user is').replace(/^i\b/i, 'The user');
    return { kind: 'action', action: 'remember_fact', input: { fact }, say: (r) => r.ok ? reply('ठीक है, याद रखूँगा।', "Got it. I'll remember that.", hindi) : r.text };
  }
  mm = text.match(R.memForget);
  if (mm && !/everything/i.test(text)) {
    const q = (mm[1] || mm[2] || '').replace(/[.!]+$/, '').trim();
    return { kind: 'action', action: 'forget_fact', input: { query: q }, say: (r) => r.ok && r.data ? reply('ठीक है, भूल गया।', "Done, I've forgotten that.", hindi) : reply('मुझे इस बारे में कुछ याद नहीं था।', "I didn't have anything like that in memory.", hindi) };
  }

  if (R.briefing.test(text) && words <= 8) return { kind: 'briefing', hindi };
  if (R.mini.test(text) && words <= 6) return { kind: 'mini', say: () => reply('ठीक है, मिनी मोड में जा रहा हूँ।', 'Switching to mini mode. Click the orb to bring me back.', hindi) };

  if (R.reset.test(text)) return { kind: 'reset', say: () => reply('ठीक है, नई बातचीत शुरू करते हैं।', 'Memory cleared. Starting a fresh conversation.', hindi) };
  if (R.sleep.test(text) && words <= 6) return { kind: 'sleep', say: () => reply('ठीक है सर, ज़रूरत हो तो बुला लीजिए।', 'Very well, Sir. Call me if you need me.', hindi) };

  if (R.theme.test(text) && words <= 8) {
    const t = text.toLowerCase();
    const theme = /nexus|classic|default/.test(t) ? 'nexus' : /sentinel|radar/.test(t) ? 'sentinel'
      : /workshop|stark|lab|hologram/.test(t) ? 'workshop' : /reactor|holo/.test(t) ? 'reactor' : /circuit/.test(t) ? 'circuit' : 'next';
    return { kind: 'theme', theme, say: (name) => reply(`इंटरफ़ेस ${name} मोड में बदल दिया।`, `Interface switched to ${name} mode.`, hindi) };
  }

  if (R.screenshot.test(text) && words <= 8) {
    return { kind: 'action', action: 'take_screenshot', input: {}, say: (r) => r.ok ? reply('स्क्रीनशॉट ले लिया है, सर।', 'Screenshot captured and saved, Sir.', hindi) : r.text };
  }

  // ----- reminders & timers -----
  if (R.cancelReminders.test(text) && words <= 8) {
    return { kind: 'action', action: 'cancel_reminders', input: {}, say: (r) => r.data ? reply('सारे रिमाइंडर कैंसिल कर दिए।', r.text, hindi) : reply('कोई रिमाइंडर नहीं था।', r.text, hindi) };
  }
  if (R.listReminders.test(text) && words <= 8) {
    return { kind: 'action', action: 'list_reminders', input: {}, say: (r) => (r.data && r.data.length ? `${r.data.length} pending: ${r.text.replace(/\n/g, '. ')}.` : reply('कोई रिमाइंडर नहीं है।', 'You have no pending reminders.', hindi)) };
  }
  if (R.reminder.test(text) && words <= 28) {
    const d = parseDuration(text);
    if (d) {
      const isTimer = /\btimer|टाइमर/i.test(text) && !/\bremind|yaad/i.test(text);
      const msg = reminderMessage(text, d.match) || (isTimer ? (hindi ? 'आपका टाइमर पूरा हो गया।' : 'Your timer is done.') : (hindi ? 'रिमाइंडर' : 'Reminder'));
      return { kind: 'action', action: 'set_reminder', input: { minutes: d.minutes, message: msg, kind: isTimer ? 'timer' : 'reminder' }, say: (r) => {
        if (!r.ok) return r.text;
        const when = d.match;
        return isTimer ? reply(`${when} का टाइमर शुरू कर दिया।`, `Timer set for ${when}.`, hindi) : reply(`ठीक है, ${when} बाद याद दिला दूँगा।`, `Okay, I'll remind you in ${when}: ${msg}.`, hindi);
      } };
    }
  }

  // ----- weather -----
  if (R.weather.test(text) && words <= 12) {
    const cm = text.match(/\b(?:in|at|for|of)\s+([a-z][a-z .'-]{1,40}?)(?:\s+(?:today|tomorrow|now|right now))?[?.!]*$/i) || text.match(/^([\p{L} ]{2,30}?)\s+(?:ka|ki|का|की)\s+(?:mausam|weather|मौसम)/iu);
    const city = cm ? cm[1].trim() : undefined;
    return { kind: 'action', action: 'get_weather', input: city ? { city } : {}, say: (r) => {
      if (!r.ok || !r.data) return r.text && /city/i.test(r.text) ? reply('पहले Settings में अपना शहर डालिए।', 'Please set your city in Settings first, Sir.', hindi) : r.text;
      const w = r.data;
      const t = w.daily[0];
      return reply(`${w.city} में अभी ${w.temp} डिग्री है, ${w.label}। आज ${t.min} से ${t.max} डिग्री रहेगा${t.rain ? `, बारिश की संभावना ${t.rain} प्रतिशत` : ''}।`,
        `It's ${w.temp} degrees and ${w.label.toLowerCase()} in ${w.city}. Today ranges from ${t.min} to ${t.max} degrees${t.rain ? `, with a ${t.rain} percent chance of rain` : ''}.`, hindi);
    } };
  }

  // ----- volume & music -----
  let vm = text.match(R.volSet);
  if (vm && words <= 8) {
    const level = Math.min(100, Number(vm[1]));
    return { kind: 'action', action: 'set_volume', input: { level }, say: (r) => r.ok ? reply(`वॉल्यूम ${level} कर दिया।`, `Volume set to ${level} percent.`, hindi) : r.text };
  }
  vm = text.match(R.mute);
  if (vm && words <= 6) {
    const un = Boolean(vm[1]) || /chalu|on\b/i.test(vm[2] || '');
    return { kind: 'action', action: 'adjust_volume', input: { direction: un ? 'unmute' : 'mute' }, say: (r) => r.ok ? reply(un ? 'आवाज़ चालू।' : 'आवाज़ बंद।', r.text, hindi) : r.text };
  }
  if (R.volUp.test(text) && words <= 8) return { kind: 'action', action: 'adjust_volume', input: { direction: 'up' }, say: (r) => r.ok ? reply('आवाज़ बढ़ा दी।', r.text, hindi) : r.text };
  if (R.volDown.test(text) && words <= 8) return { kind: 'action', action: 'adjust_volume', input: { direction: 'down' }, say: (r) => r.ok ? reply('आवाज़ कम कर दी।', r.text, hindi) : r.text };
  if (R.musicPause.test(text) && words <= 6) return { kind: 'action', action: 'media_control', input: { action: 'pause' }, say: (r) => r.ok ? reply('गाना रोक दिया।', r.text, hindi) : r.text };
  if (R.musicNext.test(text) && words <= 6) return { kind: 'action', action: 'media_control', input: { action: 'next' }, say: (r) => r.ok ? reply('अगला गाना।', r.text, hindi) : r.text };
  if (R.musicPrev.test(text) && words <= 6) return { kind: 'action', action: 'media_control', input: { action: 'previous' }, say: (r) => r.ok ? reply('पिछला गाना।', r.text, hindi) : r.text };
  if (R.musicPlay.test(text) && !/youtube/i.test(text)) return { kind: 'action', action: 'media_control', input: { action: 'play' }, say: (r) => r.ok ? reply('गाना चला रहा हूँ।', r.text, hindi) : r.text };

  // ----- lock & folders -----
  if (R.lock.test(text) && words <= 8) {
    return { kind: 'action', action: 'lock_screen', input: {}, say: (r) => r.ok ? reply('स्क्रीन लॉक कर दी।', 'Screen locked.', hindi) : r.denied ? reply('ठीक है।', 'Understood.', hindi) : r.text };
  }
  const fm = words <= 8 && R.open.test(text) && text.match(R.folder);
  if (fm) {
    const raw = fm[0].toLowerCase();
    const folder = /download|डाउनलोड/.test(raw) ? 'downloads' : /document/.test(raw) ? 'documents' : /desktop/.test(raw) ? 'desktop'
      : /picture/.test(raw) ? 'pictures' : /video|movie/.test(raw) ? 'videos' : /screenshot/.test(raw) ? 'screenshots' : /music/.test(raw) ? 'music' : 'home';
    return { kind: 'action', action: 'open_folder', input: { folder }, say: (r) => r.ok ? reply(`${folder} फ़ोल्डर खोल दिया।`, `Opening your ${folder} folder.`, hindi) : r.text };
  }

  if (R.status.test(text) && words <= 8) {
    return { kind: 'action', action: 'get_system_status', input: {}, say: (r) => {
      if (!r.ok || !r.data) return r.text;
      const s = r.data;
      const bat = s.battery.hasBattery ? `${s.battery.percent}%${s.battery.charging ? ', charging' : ''}` : null;
      return hindi
        ? `सीपीयू ${s.cpu} प्रतिशत, रैम ${s.ram.usedPct} प्रतिशत${bat ? `, बैटरी ${s.battery.percent} प्रतिशत` : ''}, और इंटरनेट ${s.online ? 'कनेक्टेड है' : 'बंद है'}।`
        : `CPU at ${s.cpu} percent, memory at ${s.ram.usedPct} percent${bat ? `, battery at ${bat}` : ', running on AC power'}, and the network is ${s.online ? 'online' : 'offline'}.`;
    } };
  }

  if (R.date.test(text) && words <= 8) {
    return { kind: 'date', say: () => {
      const t = system.timeInfo();
      return reply(`आज ${new Date().toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} है।`, `Today is ${t.date}.`, hindi);
    } };
  }
  if (R.time.test(text) && words <= 8) {
    return { kind: 'time', say: () => {
      const t = system.timeInfo();
      return reply(`अभी ${new Date().toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit' })} बजे हैं, सर।`, `It's ${t.time}, Sir.`, hindi);
    } };
  }

  let m = text.match(R.searchEn);
  if (m && words <= 14) {
    const engine = (m[1] || m[3] || 'google').toLowerCase();
    const query = m[2].replace(/^(?:for|about)\s+/i, '').trim();
    if (query && !/^(google|youtube)$/i.test(query)) {
      return { kind: 'action', action: 'web_search', input: { query, engine }, say: (r) => r.ok ? reply(`${engine} पर "${query}" खोज रहा हूँ।`, `Searching ${engine} for ${query}.`, hindi) : r.text };
    }
  }
  m = text.match(R.play);
  if (m && words <= 12) {
    const query = m[1].trim();
    return { kind: 'action', action: 'web_search', input: { query, engine: 'youtube' }, say: (r) => r.ok ? reply(`YouTube पर ${query} चला रहा हूँ।`, `Pulling up ${query} on YouTube.`, hindi) : r.text };
  }
  m = text.match(R.searchHi);
  if (m && words <= 12) {
    const engine = /youtube/i.test(text) ? 'youtube' : 'google';
    const query = m[1].replace(/\b(google|youtube)\s+(?:par|pe)\b/gi, '').trim();
    if (query) return { kind: 'action', action: 'web_search', input: { query, engine }, say: (r) => r.ok ? reply(`"${query}" खोज रहा हूँ।`, `Searching for ${query}.`, hindi) : r.text };
  }

  if (R.alien.test(text) && words <= 10) return { kind: 'fx', fx: 'alien', hindi, say: () => reply('डीप-स्पेस चैनल खोल रहा हूँ, सर। तैयार रहिए।', 'Opening a deep-space channel, Sir. Stand by for contact.', hindi) };
  if (R.hack.test(text) && words <= 10) return { kind: 'fx', fx: 'hack', hindi, say: () => reply('हैकिंग मोड चालू, सर। ये सिर्फ़ एक सिनेमैटिक सिमुलेशन है।', 'Engaging cyber-ops mode, Sir. Cinematic simulation only.', hindi) };

  if (words <= 8 && R.close.test(text)) {
    const app = system.findApp(text);
    const other = !app && system.findInstalledApp(text);
    if (other) return { kind: 'action', action: 'close_installed_app', input: { name: other }, say: (r) => r.ok ? reply(`${other} बंद कर दिया।`, `${other} closed, Sir.`, hindi) : r.denied ? reply('ठीक है, रहने देता हूँ।', 'Understood, I will leave it open.', hindi) : r.text };
    if (app) return { kind: 'action', action: 'close_application', input: { app }, say: (r) => r.ok ? reply(`${system.APPS[app].label} बंद कर दिया।`, `${system.APPS[app].label} closed, Sir.`, hindi) : r.denied ? reply('ठीक है, रहने देता हूँ।', 'Understood, I will leave it open.', hindi) : r.text };
  }

  if (words <= 8 && R.open.test(text)) {
    const app = system.findApp(text);
    if (app && system.availableApps().includes(app)) {
      return { kind: 'action', action: 'open_application', input: { app }, say: (r) => r.ok ? reply(`${system.APPS[app].label} खोल रहा हूँ, सर।`, `Opening ${system.APPS[app].label}, Sir.`, hindi) : r.text };
    }
    const exact = system.findInstalledApp(text, true);
    if (exact) {
      return { kind: 'action', action: 'open_installed_app', input: { name: exact }, say: (r) => r.ok ? reply(`${exact} खोल रहा हूँ, सर।`, `Opening ${exact}, Sir.`, hindi) : r.text };
    }
    const site = system.findWebsite(text);
    if (site) {
      return { kind: 'action', action: 'open_known_site', input: { site }, say: (r) => r.ok ? reply(`${system.WEBSITES[site].label} खोल रहा हूँ।`, `Opening ${system.WEBSITES[site].label}.`, hindi) : r.text };
    }
    const other = system.findInstalledApp(text);
    if (other) {
      return { kind: 'action', action: 'open_installed_app', input: { name: other }, say: (r) => r.ok ? reply(`${other} खोल रहा हूँ, सर।`, `Opening ${other}, Sir.`, hindi) : r.text };
    }
  }
  return null;
}

module.exports = { parse, stripWake, isHindi, WAKE_PREFIX };
