'use strict';
// Answers SAHIL can give without the AI brain: arithmetic, coin/dice, jokes,
// short Wikipedia look-ups and a little small talk. Maths, coin and dice are
// always local (instant); the rest only kicks in when no AI key is set.

// ---------- arithmetic (own parser — never eval) ----------
function toExpression(text) {
  let q = ` ${String(text).toLowerCase()} `
    .replace(/[?!,]/g, ' ')
    .replace(/\b(what(?:'s| is)|calculate|compute|how much is|tell me|solve|batao|bataiye|equals?|equal to|kitna|kitne|hota|hoga|hai|hain|ka|ki|ke|answer)\b/g, ' ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\bsquare root of\b|\broot of\b|\bunder ?root\b/g, ' sqrt ')
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:percent|%)\s*of\b/g, ' ( $1 / 100 ) * ')
    .replace(/\bsquared\b/g, ' ^ 2 ').replace(/\bcubed\b/g, ' ^ 3 ')
    .replace(/\b(?:to the power of|raised to|power)\b/g, ' ^ ')
    .replace(/\b(?:plus|jama|jod)\b/g, ' + ')
    .replace(/\b(?:minus|less|ghata)\b/g, ' - ')
    .replace(/\b(?:multiplied by|times|guna|into)\b/g, ' * ')
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1 * ')
    .replace(/\b(?:divided by|divide by|over|bhag|by)\b/g, ' / ')
    .replace(/÷/g, ' / ')
    .replace(/\s+/g, ' ').trim();
  if (!/^[\d\s.+\-*/^()]*(?:sqrt[\d\s.+\-*/^()]*)*$/.test(q)) return null;
  if (!/\d/.test(q) || !/[+\-*/^]|sqrt/.test(q.replace(/^-/, ''))) return null;
  return q;
}

function evaluate(expr) {
  const tokens = expr.match(/sqrt|\d+(?:\.\d+)?|\.\d+|[+\-*/^()]/g) || [];
  let i = 0;
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  function primary() {
    const t = take();
    if (t === undefined) throw new Error('end');
    if (t === '(') { const v = sum(); if (take() !== ')') throw new Error('paren'); return v; }
    if (t === 'sqrt') { const v = unary(); if (v < 0) throw new Error('neg'); return Math.sqrt(v); }
    const n = Number(t);
    if (!Number.isFinite(n)) throw new Error('num');
    return n;
  }
  function unary() { if (peek() === '-') { take(); return -unary(); } if (peek() === '+') { take(); return unary(); } return primary(); }
  function power() { const b = unary(); if (peek() === '^') { take(); return b ** power(); } return b; }
  function product() {
    let v = power();
    while (peek() === '*' || peek() === '/') {
      const op = take(); const r = power();
      if (op === '/' && r === 0) throw new Error('div0');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function sum() { let v = product(); while (peek() === '+' || peek() === '-') { const op = take(); const r = product(); v = op === '+' ? v + r : v - r; } return v; }
  const v = sum();
  if (i !== tokens.length || !Number.isFinite(v)) throw new Error('bad');
  return v;
}

const fmt = (n) => {
  if (Math.abs(n) >= 1e15 || (Math.abs(n) < 1e-6 && n !== 0)) return n.toExponential(4);
  return Number(n.toPrecision(12)).toLocaleString('en-IN', { maximumFractionDigits: 6 });
};

function math(text, hindi) {
  const expr = toExpression(text);
  if (!expr) return null;
  try {
    const v = evaluate(expr);
    return hindi ? `जवाब है ${fmt(v)}।` : `That comes to ${fmt(v)}, Sir.`;
  } catch (e) {
    if (e.message === 'div0') return hindi ? 'शून्य से भाग नहीं हो सकता, सर।' : "Dividing by zero isn't something even I can do, Sir.";
    return null;
  }
}

// ---------- quick fun ----------
const JOKES_EN = [
  "Why don't programmers like nature? Too many bugs.",
  'I told my computer I needed a break. It said: no problem, I will go to sleep.',
  "Why did the developer go broke? Because he used up all his cache.",
  "There are 10 kinds of people: those who understand binary, and those who don't.",
  'My wifi went down for five minutes, so I had to talk to my family. They seem like nice people.',
  'Why was the computer cold? It left its Windows open.',
];
const JOKES_HI = [
  'टीचर: बताओ, सबसे तेज़ क्या चलता है? छात्र: सर, वाई-फ़ाई जब पड़ोसी का हो।',
  'पत्नी: सुनो, मैं मोटी लग रही हूँ? पति: नहीं, बिल्कुल नहीं। पत्नी: तो फिर फ़ोन नीचे रखो और देखकर बोलो।',
  'डॉक्टर: आपको आराम की ज़रूरत है। मरीज़: पर डॉक्टर, मैं तो सरकारी नौकरी में हूँ।',
  'मोबाइल की बैटरी और दोस्त, दोनों ज़रूरत के वक़्त ही ख़त्म होते हैं।',
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function fun(text, hindi) {
  if (/\b(flip|toss)\b.*\bcoin\b|\bcoin\b.*\b(flip|toss|uchhal|uchal)|\bsikka\b|सिक्का/i.test(text)) {
    const h = Math.random() < 0.5;
    return hindi ? (h ? 'हेड्स आया!' : 'टेल्स आया!') : (h ? "It's heads." : "It's tails.");
  }
  if (/\b(roll|throw)\b.*\b(dice|die)\b|\b(dice|die)\b.*\b(roll|throw)|\bpasa\b|पासा/i.test(text)) {
    const n = 1 + Math.floor(Math.random() * 6);
    return hindi ? `पासे पर ${n} आया।` : `You rolled a ${n}.`;
  }
  if (/\bjoke\b|chutkula|chutkule|मज़ाक|चुटकुला|हँसाओ|hasao|hansao/i.test(text)) return hindi ? pick(JOKES_HI) : pick(JOKES_EN);
  if (/\b(random number|pick a number)\b/i.test(text)) {
    const m = text.match(/(\d+)\s*(?:and|to|se|-)\s*(\d+)/);
    const lo = m ? Math.min(+m[1], +m[2]) : 1; const hi = m ? Math.max(+m[1], +m[2]) : 100;
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    return hindi ? `आपका नंबर है ${n}।` : `Your number is ${n}.`;
  }
  return null;
}

// ---------- small talk (only without the AI brain) ----------
function smallTalk(text, hindi, title) {
  const t = text.toLowerCase();
  if (/\b(who are you|your name|what are you|tum kaun|aap kaun|tumhara naam|aapka naam)\b|तुम कौन|आप कौन|तुम्हारा नाम|आपका नाम/.test(t)) {
    return hindi ? 'मैं साहिल हूँ, आपका पर्सनल AI असिस्टेंट। ऐप खोलना, सर्च, रिमाइंडर, मौसम — बस बोलिए।' : `I am SAHIL, your personal AI assistant, ${title}. I can open apps, search, set timers, check the weather and more.`;
  }
  if (/\b(how are you|how r u|kaise ho|kaisa hai|kya haal)\b|कैसे हो|क्या हाल/.test(t)) {
    return hindi ? 'मैं बढ़िया हूँ, सर। सारे सिस्टम ठीक चल रहे हैं। आप बताइए?' : `All systems nominal, ${title}. Running at full capacity. How can I help?`;
  }
  if (/\b(thank you|thanks|thank u|shukriya|dhanyawad)\b|शुक्रिया|धन्यवाद/.test(t)) {
    return hindi ? 'आपका स्वागत है, सर।' : `Always a pleasure, ${title}.`;
  }
  if (/\b(what can you do|help me|your features|kya kar sakte)\b|क्या कर सकते/.test(t)) {
    return hindi
      ? 'मैं ऐप और वेबसाइट खोल सकता हूँ, गूगल-यूट्यूब पर सर्च, टाइमर, रिमाइंडर, मौसम, वॉल्यूम, म्यूज़िक, स्क्रीनशॉट, हिसाब, और बातें याद रख सकता हूँ।'
      : 'I can open any app or website, search Google and YouTube, set timers and reminders, check the weather, control volume and music, take screenshots, do maths, look things up on Wikipedia, and remember things about you.';
  }
  if (/\b(good morning|good night|good evening|good afternoon)\b/.test(t)) {
    const m = t.match(/good (morning|night|evening|afternoon)/)[1];
    return m === 'night' ? `Good night, ${title}. Rest well.` : `Good ${m}, ${title}. What can I do for you?`;
  }
  if (/\b(i love you|you are (great|awesome|amazing|the best))\b/.test(t)) return `That's very kind, ${title}. I'm rather fond of working with you too.`;
  return null;
}

// ---------- Wikipedia ----------
const WIKI_PATTERNS = [
  /^(?:who|what)\s+(?:is|was|are|were)\s+(?:an?\s+|the\s+)?(.+?)$/i,
  /^(?:tell me about|explain|define|meaning of)\s+(.+?)$/i,
  /^(?:wikipedia|search wikipedia for)\s+(.+?)$/i,
  /^(.+?)\s+(?:kaun|kon)\s+(?:hai|tha|thi|hain|the)$/i,
  /^(.+?)\s+(?:kya|kia)\s+(?:hai|hota hai|hoti hai|hote hain|tha)$/i,
  /^(.+?)\s+(?:के बारे में बताओ|कौन है|कौन था|कौन थी|क्या है|क्या होता है|क्या होती है)$/,
];
const NOT_TOPICS = /^(it|this|that|up|going on|new|happening|your name|you|the time|time|the date|date|today|the weather|weather|my name)$/i;

function wikiTopic(text) {
  const t = text.replace(/[?!.।]+$/g, '').trim();
  for (const r of WIKI_PATTERNS) {
    const m = t.match(r);
    if (m) {
      const topic = m[1].replace(/^(about|the)\s+/i, '').trim();
      if (topic && topic.split(' ').length <= 7 && !NOT_TOPICS.test(topic)) return topic;
    }
  }
  return null;
}

async function wikipedia(topic, hindiScript) {
  const lang = hindiScript ? 'hi' : 'en';
  const u = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  Object.entries({
    action: 'query', format: 'json', generator: 'search', gsrsearch: topic, gsrlimit: '1',
    prop: 'extracts', exintro: '1', explaintext: '1', exsentences: '3', redirects: '1', origin: '*',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u, { headers: { 'User-Agent': 'SAHIL-Assistant/1.0 (desktop assistant)' }, signal: AbortSignal.timeout(7000) });
  if (!res.ok) return null;
  const j = await res.json();
  const page = j.query && j.query.pages && Object.values(j.query.pages)[0];
  if (!page || !page.extract || /may refer to|के लिए देखें/i.test(page.extract)) return null;
  const clean = page.extract.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '').replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?।]+[.!?।]+/g) || [clean];
  return { title: page.title, text: sentences.slice(0, 2).join(' ').replace(/\s+/g, ' ').trim() };
}

// Looks like a real question (so a fallback web search is worth opening).
const QUESTION = /^(who|what|when|where|why|how|which|is|are|can|does|do|should|kya|kaise|kyun|kyon|kab|kahan|kaun|kitna)\b|\?$|\b(kya|kaise|kyun|kab|kahan|kaun)\b|क्या|कैसे|क्यों|कब|कहाँ|कौन/i;

/**
 * Returns { reply } / { search } / null.
 *  - math, coin, dice: always
 *  - small talk, jokes, Wikipedia, fallback search: only when the AI brain is off
 */
async function answer(text, { aiReady, hindi, title = 'Sir', online = true }) {
  const t = String(text || '').trim();
  if (!t) return null;
  const m = math(t, hindi);
  if (m) return { reply: m };
  if (/\b(flip|toss|roll)\b|sikka|पासा|सिक्का/i.test(t)) { const f = fun(t, hindi); if (f) return { reply: f }; }
  if (aiReady) return null;

  const f = fun(t, hindi) || smallTalk(t, hindi, title);
  if (f) return { reply: f };

  const topic = wikiTopic(t);
  if (topic && online) {
    try {
      const w = await wikipedia(topic, /[ऀ-ॿ]/.test(topic));
      if (w) return { reply: w.text, source: `Wikipedia · ${w.title}` };
    } catch { /* fall through to search */ }
  }
  if (online && t.split(/\s+/).length >= 3 && QUESTION.test(t)) return { search: t };
  return null;
}

module.exports = { answer, math, toExpression, evaluate, wikiTopic };
