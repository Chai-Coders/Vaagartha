/*
 * Vaagartha features: everything beyond the single appointment flow.
 * Pure functions, no network, no DOM. Runs in the browser (window.VaagFeatures)
 * and in Node for tests.
 *
 *   Profile + contexts      who the person is and how each setting should behave
 *   Memory                  user-approved words, corrections and preferences
 *   Digital tasks           message, email, search: classify, extract, guard
 *   Intent Guardian         group guesses by meaning, ask only when they differ
 *   Progressive clarification   yes/no -> options -> picture cards
 *   Recovery                keep confirmed sentences, re-ask only the unclear one
 *   Expression              original / shorter / more detailed, user-chosen style
 *   Phrase universe         saved phrases in three languages, customisable
 *   Passport                portable profile, shared only with consent
 *
 * Nothing here guesses emotions or health conditions. Anything that is
 * remembered must carry the person's approval.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.VaagFeatures = factory(root.Vaag);
})(typeof self !== 'undefined' ? self : this, function (V) {
  'use strict';

  const R = V.RULES;
  const cpLen = (s) => Array.from(String(s)).length;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  const norm = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();

  // ======================================================================
  // Scripts and languages (code-switching: keep what the person said)
  // ======================================================================
  function scriptsOf(text) {
    const s = String(text || '');
    const c = { latin: 0, devanagari: 0, malayalam: 0 };
    for (const ch of s) {
      if (/\p{Script=Latin}/u.test(ch)) c.latin++;
      else if (/\p{Script=Devanagari}/u.test(ch)) c.devanagari++;
      else if (/\p{Script=Malayalam}/u.test(ch)) c.malayalam++;
    }
    const used = Object.keys(c).filter((k) => c[k] > 0);
    return { counts: c, used, mixed: used.length > 1 };
  }
  function langOfText(text, fallback) {
    const { counts } = scriptsOf(text);
    if (counts.malayalam > counts.latin && counts.malayalam >= counts.devanagari) return 'ml';
    if (counts.devanagari > counts.latin) return 'hi';
    if (counts.latin > 0 && counts.devanagari === 0 && counts.malayalam === 0) return fallback && fallback !== 'en' ? fallback : 'en';
    return fallback || 'en';
  }

  // ======================================================================
  // Phrase universe (Feature 06). Original wording is never rewritten.
  // ======================================================================
  const CATEGORIES = {
    daily: { label: 'Daily life', icon: '🏠' },
    healthcare: { label: 'Healthcare', icon: '🩺' },
    education: { label: 'Education', icon: '📚' },
    work: { label: 'Work', icon: '💼' }
  };
  const P = (id, cat, en, hi, ml, extra) => Object.assign({ id, cat, en, hi, ml }, extra || {});
  const PHRASES = [
    P('help', 'daily', 'I need help.', 'मुझे मदद चाहिए।', 'എനിക്ക് സഹായം വേണം.',
      { short: { en: 'Help, please.' }, long: { en: 'I need help. Could you please stay with me for a moment?' } }),
    P('moment', 'daily', 'Please give me a moment.', 'कृपया मुझे थोड़ा समय दीजिए।', 'ദയവായി എനിക്ക് ഒരു നിമിഷം തരൂ.',
      { short: { en: 'One moment, please.' }, long: { en: 'Please give me a moment. I am listening and I will answer.' } }),
    P('explain', 'daily', 'I want to explain something.', 'मुझे कुछ समझाना है।', 'എനിക്ക് ഒരു കാര്യം വിശദീകരിക്കണം.'),
    P('slow', 'daily', 'Please speak slowly.', 'कृपया धीरे बोलिए।', 'ദയവായി പതുക്കെ പറയൂ.'),
    P('water', 'daily', 'I need some water.', 'मुझे पानी चाहिए।', 'എനിക്ക് വെള്ളം വേണം.'),
    P('late', 'daily', 'I will be late.', 'मुझे देर होगी।', 'എനിക്ക് വൈകും.'),
    P('doctor', 'healthcare', 'I need to speak to the doctor.', 'मुझे डॉक्टर से बात करनी है।', 'എനിക്ക് ഡോക്ടറോട് സംസാരിക്കണം.'),
    P('uncomfortable', 'healthcare', "I'm really uncomfortable. Please help me.", 'मुझे बहुत असहज लग रहा है। कृपया मेरी मदद कीजिए।', 'എനിക്ക് വല്ലാതെ അസ്വസ്ഥത തോന്നുന്നു. ദയവായി സഹായിക്കൂ.',
      { short: { en: 'Please help me.' }, long: { en: "I'm really uncomfortable. Please help me. I need someone to check on me now." } }),
    P('explain-again', 'healthcare', 'Please explain this again.', 'कृपया इसे फिर से समझाइए।', 'ദയവായി ഇത് ഒന്നുകൂടി വിശദീകരിക്കൂ.'),
    P('appt-help', 'healthcare', 'I need help with my appointment.', 'मुझे अपने अपॉइंटमेंट में मदद चाहिए।', 'എന്റെ അപ്പോയിന്റ്മെന്റിൽ എനിക്ക് സഹായം വേണം.'),
    P('medicine', 'healthcare', 'I need my medicine.', 'मुझे अपनी दवा चाहिए।', 'എനിക്ക് എന്റെ മരുന്ന് വേണം.'),
    P('question', 'education', 'I have a question.', 'मेरा एक सवाल है।', 'എനിക്ക് ഒരു ചോദ്യമുണ്ട്.'),
    P('clarify', 'education', 'I need additional clarification.', 'मुझे थोड़ा और स्पष्टीकरण चाहिए।', 'എനിക്ക് കുറച്ചുകൂടി വ്യക്തത വേണം.'),
    P('answer', 'education', 'I would like to answer.', 'मैं जवाब देना चाहता हूँ।', 'എനിക്ക് ഉത്തരം പറയണം.'),
    P('repeat', 'education', 'Please repeat that.', 'कृपया इसे दोहराइए।', 'ദയവായി ഇത് ആവർത്തിക്കൂ.'),
    P('assist', 'work', 'I need assistance.', 'मुझे सहायता चाहिए।', 'എനിക്ക് സഹായം ആവശ്യമുണ്ട്.'),
    P('repeat-instr', 'work', 'Please repeat the instruction.', 'कृपया निर्देश फिर से बताइए।', 'ദയവായി നിർദ്ദേശം ഒന്നുകൂടി പറയൂ.'),
    P('point', 'work', 'I would like to explain my point.', 'मैं अपनी बात समझाना चाहता हूँ।', 'എനിക്ക് എന്റെ കാര്യം വിശദീകരിക്കണം.'),
    P('cant-come', 'work', 'I cannot come today.', 'मैं आज नहीं आ पाऊँगा।', 'എനിക്ക് ഇന്ന് വരാൻ കഴിയില്ല.')
  ];

  // ======================================================================
  // Contexts (Feature 12). The person picks the active one.
  // ======================================================================
  const CONTEXTS = {
    home: { label: 'Home', icon: '🏠', blurb: 'Family words, spoken replies', output: 'speech', clarify: 'cards', careful: false, cats: ['daily', 'healthcare'] },
    healthcare: { label: 'Healthcare', icon: '🩺', blurb: 'Clear, direct, visual confirmation', output: 'text', clarify: 'large', careful: true, cats: ['healthcare', 'daily'] },
    education: { label: 'Education', icon: '📚', blurb: 'Questions and explanations', output: 'both', clarify: 'buttons', careful: false, cats: ['education', 'daily'] },
    work: { label: 'Professional', icon: '💼', blurb: 'Work words, email, meetings', output: 'text', clarify: 'buttons', careful: false, cats: ['work', 'daily'] }
  };
  const CLARIFY_STYLES = {
    buttons: { label: 'Buttons', blurb: 'Plain choice buttons' },
    large: { label: 'Large text', blurb: 'Bigger choices, one at a time' },
    yesno: { label: 'Yes / No', blurb: 'One question, yes or no' },
    cards: { label: 'Picture cards', blurb: 'Big cards with pictures' }
  };
  const OUTPUTS = { text: 'Text on screen', speech: 'Spoken aloud', both: 'Text and speech' };

  // ======================================================================
  // Profile (Feature 01)
  // ======================================================================
  const TARGETS = { app: 'This app', messaging: 'Messaging apps', kiosk: 'Hospital kiosks', school: 'Education services' };
  const SHARE_SECTIONS = { basics: 'Language, output and clarification settings', vocabulary: 'Approved words and corrections',
    phrases: 'My own saved phrases', contexts: 'Context settings (home, healthcare…)', preferences: 'Approved preferences' };

  function defaultProfile() {
    const contexts = {};
    for (const [id, c] of Object.entries(CONTEXTS)) contexts[id] = { output: c.output, clarify: c.clarify, careful: c.careful };
    return {
      v: 2, name: '', lang: 'en', voiceURI: '', rate: 0.95, context: 'healthcare',
      contexts, phrases: [], hidden: [], memory: [],
      consents: { app: true, messaging: false, kiosk: false, school: false },
      share: { basics: true, vocabulary: true, phrases: true, contexts: true, preferences: true }
    };
  }

  const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
  const str = (v, max) => String(v == null ? '' : v).slice(0, max || 200);

  function normalizeProfile(input) {
    const d = defaultProfile();
    const o = input && typeof input === 'object' ? input : {};
    const out = Object.assign({}, d);
    out.name = str(o.name, 60);
    out.lang = pick(o.lang, ['en', 'hi', 'ml'], d.lang);
    out.voiceURI = str(o.voiceURI, 200);
    const rate = Number(o.rate);
    out.rate = rate >= 0.5 && rate <= 1.5 ? rate : d.rate;
    out.context = pick(o.context, Object.keys(CONTEXTS), d.context);
    out.contexts = {};
    for (const id of Object.keys(CONTEXTS)) {
      const c = (o.contexts && o.contexts[id]) || {};
      out.contexts[id] = {
        output: pick(c.output, Object.keys(OUTPUTS), d.contexts[id].output),
        clarify: pick(c.clarify, Object.keys(CLARIFY_STYLES), d.contexts[id].clarify),
        careful: typeof c.careful === 'boolean' ? c.careful : d.contexts[id].careful
      };
    }
    out.phrases = (Array.isArray(o.phrases) ? o.phrases : []).slice(0, 200).map((p) => ({
      id: str(p.id, 40) || uid('mine'), cat: pick(p.cat, Object.keys(CATEGORIES), 'daily'),
      en: str(p.en, 300), hi: str(p.hi, 300), ml: str(p.ml, 300), custom: true
    })).filter((p) => p.en || p.hi || p.ml);
    out.hidden = (Array.isArray(o.hidden) ? o.hidden : []).map((x) => str(x, 40)).slice(0, 200);
    out.memory = (Array.isArray(o.memory) ? o.memory : []).slice(0, 500).map(cleanMemory).filter(Boolean);
    out.consents = {};
    for (const t of Object.keys(TARGETS)) out.consents[t] = t === 'app' ? true : !!(o.consents && o.consents[t]);
    out.share = {};
    for (const s of Object.keys(SHARE_SECTIONS)) out.share[s] = o.share && typeof o.share[s] === 'boolean' ? o.share[s] : true;
    return out;
  }

  // Effective settings for the active context, nudged by approved preferences.
  function effective(profile, ctxId) {
    const id = ctxId || profile.context;
    const base = CONTEXTS[id] || CONTEXTS.healthcare;
    const c = (profile.contexts && profile.contexts[id]) || {};
    const prefs = prefMap(profile.memory);
    let output = c.output || base.output;
    if (prefs['public-output'] && id !== 'home') output = prefs['public-output'];
    if (prefs['home-output'] && id === 'home') output = prefs['home-output'];
    let clarify = c.clarify || base.clarify;
    if (prefs['visual-clarification'] === 'on' && clarify === 'buttons') clarify = 'cards';
    return {
      ctx: id, label: base.label, lang: profile.lang, output, clarify,
      careful: typeof c.careful === 'boolean' ? c.careful : base.careful,
      version: prefs['short-messages'] === 'on' ? 'shorter' : 'original',
      preserveLanguage: prefs['preserve-language'] !== 'off',
      rate: profile.rate, voiceURI: profile.voiceURI,
      speakReplies: output !== 'text',
      cats: base.cats
    };
  }

  // ======================================================================
  // Communication memory (Features 05 and the learning loop)
  // Only user-approved entries. Nothing sensitive is inferred.
  // ======================================================================
  const MEMORY_KINDS = ['word', 'correction', 'pronunciation', 'preference'];
  const PREF_KEYS = {
    'short-messages': ['on', 'off'], 'visual-clarification': ['on', 'off'], 'preserve-language': ['on', 'off'],
    'public-output': ['text', 'speech', 'both'], 'home-output': ['text', 'speech', 'both']
  };
  const SENSITIVE = /(emotion|mood|feeling|diagnos|condition|disease|disorder|illness|mental|intention|personality|religion|caste)/i;

  function cleanMemory(e) {
    if (!e || typeof e !== 'object' || !MEMORY_KINDS.includes(e.kind) || e.approved !== true) return null;
    const key = str(e.key, 120).trim(), value = str(e.value, 200).trim();
    if (!key || !value) return null;
    if (e.kind === 'preference' && (!PREF_KEYS[key] || !PREF_KEYS[key].includes(value))) return null;
    if (SENSITIVE.test(key)) return null;
    // Stored entries are approved by definition, so they survive being saved and loaded again.
    return { id: str(e.id, 40) || uid('m'), kind: e.kind, key: e.kind === 'preference' ? key : key.normalize('NFC').toLowerCase(), value,
      approved: true, source: str(e.source || 'you', 30), at: Number(e.at) || Date.now() };
  }
  function memoryAdd(profile, entry) {
    if (!entry || entry.approved !== true) return { ok: false, reason: 'Nothing is remembered without your approval.' };
    if (entry.kind === 'preference' && SENSITIVE.test(String(entry.key))) return { ok: false, reason: 'Vaagartha does not store assumptions about feelings, intentions or health.' };
    const c = cleanMemory(entry);
    if (!c) return { ok: false, reason: 'That entry is not valid.' };
    const i = profile.memory.findIndex((m) => m.kind === c.kind && m.key === c.key);
    if (i >= 0) { c.id = profile.memory[i].id; profile.memory[i] = c; } else profile.memory.push(c);
    return { ok: true, id: c.id, entry: c };
  }
  function memoryUpdate(profile, id, patch) {
    const m = profile.memory.find((x) => x.id === id);
    if (!m) return { ok: false, reason: 'Not found.' };
    const next = cleanMemory(Object.assign({}, m, patch, { approved: true }));
    if (!next) return { ok: false, reason: 'That entry is not valid.' };
    Object.assign(m, next, { id });
    return { ok: true, entry: m };
  }
  function memoryRemove(profile, id) {
    const n = profile.memory.length;
    profile.memory = profile.memory.filter((m) => m.id !== id);
    return n !== profile.memory.length;
  }
  function prefMap(memory) {
    const o = {};
    for (const m of memory || []) if (m.kind === 'preference') o[m.key] = m.value;
    return o;
  }
  function memoryWords(memory) {
    return (memory || []).filter((m) => m.kind === 'word').map((m) => ({ word: m.key, type: 'day', value: m.value }));
  }

  // Add a corrected alternative for every saved "heard -> meant" pair (and
  // pronunciation), so the engine weighs it with the others. Fully auditable.
  // A saved correction means "when it hears X, I mean Y", so the corrected reading
  // leads and the original is demoted (not removed). Typed text is never corrected:
  // typing is not a mishearing.
  function memoryApply(alts, memory, via) {
    const rules = (memory || []).filter((m) => m.kind === 'correction' || m.kind === 'pronunciation');
    if (!rules.length || via === 'typed') return { alts, used: [] };
    const out = [], used = [];
    for (const a of alts || []) {
      let text = String(a.text || '');
      const hit = [];
      for (const r of rules) {
        const re = new RegExp('(^|[^\\p{L}\\p{M}\\p{N}])' + r.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{M}\\p{N}])', 'giu');
        if (re.test(text)) { text = text.replace(re, (m, pre) => pre + r.value); hit.push(r); }
      }
      if (hit.length && text !== a.text) {
        const conf = Number(a.conf) || 0.5;
        out.push(Object.assign({}, a, { conf: conf * 0.25 }));
        out.push({ text, conf: Math.min(0.95, conf + 0.3), memory: true });
        hit.forEach((r) => used.push({ heard: r.key, meant: r.value }));
      } else out.push(a);
    }
    return { alts: out, used };
  }

  // ======================================================================
  // Digital tasks (Feature 03, mode A)
  // ======================================================================
  const lexicon = (forms) => {
    const list = forms.split(/\s+/).filter(Boolean).map((f) => f.normalize('NFC').toLowerCase());
    return { exact: new Set(list), prefix: list.filter((f) => cpLen(f) >= 4) };
  };
  const hitsLex = (lex, tok) => lex.exact.has(tok) || lex.prefix.some((f) => tok.startsWith(f));

  const TASK_WORDS = {
    search: lexicon('search find locate nearby near nearest lookup dhundo dhundh khojo khoj dhoondo ढूंढो ढूँढो खोजो खोज पास नज़दीक thiraya thirayu തിരയ കണ്ടുപിടി അടുത്ത'),
    message: lexicon('message msg text tell inform notify sandesh bhejo bhej batao bata sandesha संदेश मैसेज बताओ भेजो ayakku parayu സന്ദേശം മെസേജ് അയക്ക'),
    email: lexicon('email mail ईमेल ഇമെയിൽ')
  };
  const RECIPIENTS = {
    teacher: lexicon('teacher teachers sir madam maam professor shikshak shikshika adhyapak शिक्षक शिक्षिका अध्यापक अध्यापिका टीचर ടീച്ചർ അധ്യാപക'),
    doctor: lexicon('doctor dr daktar डॉक्टर डाक्टर ഡോക്ടർ'),
    clinic: lexicon('clinic reception receptionist counter क्लिनिक रिसेप्शन ക്ലിനിക് റിസപ്ഷൻ'),
    family: lexicon('mom mother mummy mum amma maa papa father dad appa achan family माँ मम्मी पापा परिवार अम्मा അമ്മ അച്ഛൻ കുടുംബ'),
    friend: lexicon('friend dost yaar दोस्त यार സുഹൃത്ത് കൂട്ടുകാരൻ'),
    manager: lexicon('boss manager supervisor मैनेजर बॉस ബോസ് മാനേജർ')
  };
  const TOPICS = {
    hospital: lexicon('hospital hospitals aspatal अस्पताल ആശുപത്രി'),
    pharmacy: lexicon('pharmacy pharmacies medical chemist dawai dawa दवा दवाई फार्मेसी മരുന്ന് ഫാർമസി'),
    clinic: lexicon('clinic clinics क्लिनिक ക്ലിനിക്'),
    lab: lexicon('lab laboratory pathology लैब ലാബ്')
  };
  const APPT_WORDS = lexicon('appointment appointments apointment अपॉइंटमेंट അപ്പോയിന്റ്മെന്റ്');

  const RECIPIENT_LABEL = {
    teacher: { en: 'your teacher', hi: 'आपके शिक्षक', ml: 'നിങ്ങളുടെ ടീച്ചർ' },
    doctor: { en: 'Dr. Nair', hi: 'डॉ. नायर', ml: 'ഡോ. നായർ' },
    clinic: { en: 'Sneha Clinic reception', hi: 'स्नेहा क्लिनिक रिसेप्शन', ml: 'സ്നേഹ ക്ലിനിക് റിസപ്ഷൻ' },
    family: { en: 'your family', hi: 'आपके परिवार', ml: 'നിങ്ങളുടെ കുടുംബം' },
    friend: { en: 'your friend', hi: 'आपके दोस्त', ml: 'നിങ്ങളുടെ സുഹൃത്ത്' },
    manager: { en: 'your manager', hi: 'आपके मैनेजर', ml: 'നിങ്ങളുടെ മാനേജർ' }
  };
  const TOPIC_LABEL = {
    hospital: { en: 'hospitals near me', hi: 'पास के अस्पताल', ml: 'അടുത്തുള്ള ആശുപത്രികൾ' },
    pharmacy: { en: 'pharmacies near me', hi: 'पास की दवा की दुकानें', ml: 'അടുത്തുള്ള മരുന്നുകടകൾ' },
    clinic: { en: 'clinics near me', hi: 'पास के क्लिनिक', ml: 'അടുത്തുള്ള ക്ലിനിക്കുകൾ' },
    lab: { en: 'labs near me', hi: 'पास की लैब', ml: 'അടുത്തുള്ള ലാബുകൾ' }
  };
  const SEARCH_RESULTS = {
    hospital: [{ name: 'Sneha Clinic & Hospital', note: '0.6 km · open 24 hours' }, { name: 'City General Hospital', note: '2.1 km · emergency ward' }, { name: 'Lakeview Medical Centre', note: '3.4 km · outpatient' }],
    pharmacy: [{ name: 'Sneha Pharmacy', note: '0.3 km · open until 10 PM' }, { name: 'Care Medicals', note: '1.2 km · open until 9 PM' }],
    clinic: [{ name: 'Sneha Clinic', note: '0.6 km · general medicine' }, { name: 'Nair Family Clinic', note: '1.8 km · evenings' }],
    lab: [{ name: 'Metro Diagnostics', note: '1.0 km · home collection' }, { name: 'Sneha Lab', note: '0.6 km · inside the clinic' }]
  };

  function firstHit(map, toks) {
    const found = [];
    for (const [k, lex] of Object.entries(map)) if (toks.some((t) => hitsLex(lex, t))) found.push(k);
    return found;
  }

  function classifyTask(text) {
    const toks = V.tokenize(text);
    const email = toks.some((t) => hitsLex(TASK_WORDS.email, t));
    const message = toks.some((t) => hitsLex(TASK_WORDS.message, t));
    const search = toks.some((t) => hitsLex(TASK_WORDS.search, t));
    const appt = toks.some((t) => hitsLex(APPT_WORDS, t)) || !!V.interpret(text).intent;
    const recipients = firstHit(RECIPIENTS, toks);
    const topics = firstHit(TOPICS, toks);
    let task = 'unknown';
    if (email) task = 'email';
    else if (message) task = 'message';
    else if (search || (topics.length && !appt)) task = 'search';
    else if (appt) task = 'appointment';
    else if (recipients.length) task = 'message';
    return { task, recipient: recipients[0] || null, recipients, topic: topics[0] || null, topics };
  }

  // The message itself: what comes after "that", "ki", "എന്ന്".
  function extractBody(text, task) {
    const s = String(text || '').trim();
    let m;
    if ((m = s.match(/\s(?:कि|ki)\s+(.+)$/iu))) return m[1].trim();
    if ((m = s.match(/^(.*?)\s*എന്ന്/u))) {
      const pre = m[1].split(/\s+/).filter((w) => !Object.values(RECIPIENTS).some((lex) => hitsLex(lex, w.normalize('NFC').toLowerCase())));
      const body = pre.join(' ').trim();
      if (body) return body;
    }
    if ((m = s.match(/\b(?:that|saying|says?)\b[:,]?\s+(.+)$/i))) return m[1].trim();
    if ((m = s.match(/:\s*(.+)$/))) return m[1].trim();
    if ((m = s.match(/\b(?:message|msg|email|e-mail|mail|text)\b\s+(?:saying\s+)?(.+)$/i))) {
      const rest = m[1].trim();
      if (rest.split(/\s+/).length >= 2) return rest;
    }
    return '';
  }

  function searchQuery(text) {
    const c = classifyTask(text);
    return { topic: c.topic, topics: c.topics };
  }

  const RECIPIENT_NAME = {
    teacher: { en: 'Teacher', hi: 'शिक्षक', ml: 'ടീച്ചർ' }, doctor: { en: 'Doctor', hi: 'डॉक्टर', ml: 'ഡോക്ടർ' },
    clinic: { en: 'Clinic', hi: 'क्लिनिक', ml: 'ക്ലിനിക്' }, family: { en: 'Family', hi: 'परिवार', ml: 'കുടുംബം' },
    friend: { en: 'Friend', hi: 'दोस्त', ml: 'സുഹൃത്ത്' }, manager: { en: 'Manager', hi: 'मैनेजर', ml: 'മാനേജർ' }
  };
  function recipientName(r, lang) { return (RECIPIENT_NAME[r] || RECIPIENT_NAME.clinic)[lang] || RECIPIENT_NAME[r || 'clinic'].en; }
  const TOPIC_NAME = {
    hospital: { en: 'hospital', hi: 'अस्पताल', ml: 'ആശുപത്രി' },
    pharmacy: { en: 'pharmacy', hi: 'दवा की दुकान', ml: 'മരുന്നുകട' },
    clinic: { en: 'clinic', hi: 'क्लिनिक', ml: 'ക്ലിനിക്' },
    lab: { en: 'lab', hi: 'लैब', ml: 'ലാബ്' }
  };
  function topicName(t, lang) { return (TOPIC_NAME[t] || TOPIC_NAME.hospital)[lang] || TOPIC_NAME[t || 'hospital'].en; }
  function recipientLabel(r, lang) { return (RECIPIENT_LABEL[r] || RECIPIENT_LABEL.clinic)[lang] || RECIPIENT_LABEL[r || 'clinic'].en; }
  function topicLabel(t, lang) { return (TOPIC_LABEL[t] || TOPIC_LABEL.hospital)[lang] || TOPIC_LABEL[t || 'hospital'].en; }

  // ======================================================================
  // Risk and the Action Confirmation Shield (Features 02 and 13)
  // prepare -> show -> confirm (-> confirm again) -> do. Never skipped.
  // ======================================================================
  const RISK = { say: 0, search: 1, message: 2, appointment: 2, email: 3, cancel: 3 };
  function shieldPlan(kind, opts) {
    opts = opts || {};
    let level = RISK[kind] == null ? 2 : RISK[kind];
    if (opts.careful && level > 0) level += 1;
    const stages = ['prepared', 'shown'];
    if (level >= 1) stages.push('confirmed');
    if (level >= 3) stages.push('confirmed-again');
    stages.push(kind === 'say' ? 'delivered' : 'done');
    return { level, confirms: Math.max(0, stages.filter((s) => s.startsWith('confirmed')).length), stages };
  }

  // ======================================================================
  // Intent Guardian for free text (Feature 02): group guesses by meaning.
  // ======================================================================
  const FUNC = new Set('i a an the is am are be will to my me please that it and of in on for at um uh hm hmm so just really can could would you your have has this there'.split(' '));
  function lev(a, b) {
    const x = Array.from(a), y = Array.from(b);
    const d = Array.from({ length: x.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= y.length; j++) d[0][j] = j;
    for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    return d[x.length][y.length];
  }
  function fuzzyEq(a, b) {
    if (a === b) return true;
    const shortest = Math.min(cpLen(a), cpLen(b));
    if (shortest < 5) return false;            // short words must match exactly: late is not lake
    return lev(a, b) <= (shortest >= 9 ? 2 : 1); // a slip and a plural in a long word is still the same word
  }
  const contentTokens = (text) => V.tokenize(text).filter((t) => !FUNC.has(t));
  function jaccardFuzzy(A, B) {
    if (!A.length && !B.length) return 1;
    const used = new Set();
    let inter = 0;
    for (const a of A) {
      const j = B.findIndex((b, i) => !used.has(i) && fuzzyEq(a, b));
      if (j >= 0) { used.add(j); inter++; }
    }
    return inter / (A.length + B.length - inter);
  }
  function semKey(text) {
    const p = V.interpret(text);
    return [p.intent || '-', p.days.slice().sort().join(','), p.tod.join(','), p.rel.join(','), p.minutes == null ? '-' : p.minutes].join('|');
  }
  function sameMeaning(a, b) {
    return semKey(a) === semKey(b) && jaccardFuzzy(contentTokens(a), contentTokens(b)) >= 0.75;
  }

  function assessSegment(alts, ctx) {
    ctx = Object.assign({ noisy: false }, ctx);
    const list = (alts || []).filter((a) => a && String(a.text || '').trim());
    if (!list.length) return { status: 'empty', groups: [], options: [] };
    const total = list.reduce((s, a) => s + Math.max(Number(a.conf) || 0.5, 0.01), 0);
    const groups = [];
    for (const a of list.slice().sort((x, y) => (Number(y.conf) || 0.5) - (Number(x.conf) || 0.5))) {
      const w = Math.max(Number(a.conf) || 0.5, 0.01) / total;
      const g = groups.find((x) => sameMeaning(x.text, a.text));
      if (g) { g.p += w; g.texts.push(a.text); g.maxConf = Math.max(g.maxConf, Number(a.conf) || 0.5); g.memory = g.memory || !!a.memory; }
      else groups.push({ text: String(a.text).trim(), p: w, maxConf: Number(a.conf) || 0.5, texts: [a.text], memory: !!a.memory });
    }
    groups.sort((a, b) => b.p - a.p);
    const options = groups.filter((g) => g.p >= R.askRunnerUp).slice(0, 3);
    let status = 'clear';
    if (groups.length > 1 && groups[1].p >= R.askRunnerUp) status = 'ambiguous';
    else if (groups[0].maxConf < (ctx.noisy ? 0.65 : 0.5)) status = 'weak';
    return { status, groups, options, best: groups[0].text };
  }

  const splitSentences = (text) => String(text || '').split(/(?<=[.!?।])\s+/u).map((s) => s.trim()).filter(Boolean);

  // Align per-sentence guesses when every guess has the same sentence count.
  function alignSentences(alts) {
    const list = (alts || []).filter((a) => a && String(a.text || '').trim());
    if (!list.length) return [];
    const parts = list.map((a) => splitSentences(a.text));
    const n = parts[0].length;
    if (n > 1 && parts.every((p) => p.length === n)) {
      return Array.from({ length: n }, (_, i) => list.map((a, k) => ({ text: parts[k][i], conf: a.conf, memory: a.memory })));
    }
    return [list];
  }

  // Everything the guardian needs before a digital task can be prepared.
  function assessUtterance(alts, ctx) {
    ctx = Object.assign({ noisy: false, task: null }, ctx);
    const list = (alts || []).filter((a) => a && String(a.text || '').trim());
    const total = list.reduce((s, a) => s + Math.max(Number(a.conf) || 0.5, 0.01), 0) || 1;
    const vote = (fn) => {
      const m = new Map();
      for (const a of list) {
        const v = fn(classifyTask(a.text));
        if (!v) continue;
        m.set(v, (m.get(v) || 0) + Math.max(Number(a.conf) || 0.5, 0.01) / total);
      }
      return Array.from(m.entries()).map(([value, p]) => ({ value, p })).sort((a, b) => b.p - a.p);
    };
    const tasks = ctx.task ? [{ value: ctx.task, p: 1 }] : vote((c) => (c.task === 'unknown' ? null : c.task));
    const task = tasks[0] ? tasks[0].value : null;
    const recips = vote((c) => c.recipient);
    const topics = vote((c) => c.topic);
    const res = { task, taskOptions: tasks.filter((t) => t.p >= R.askRunnerUp), recipients: recips, topics, segments: [] };
    if (task === 'message' || task === 'email') {
      const bodies = list.map((a) => ({ text: extractBody(a.text, task), conf: a.conf, memory: a.memory })).filter((b) => b.text);
      res.segments = bodies.length ? alignSentences(bodies).map((s) => assessSegment(s, ctx)) : [];
    }
    return res;
  }

  // Which of the offered texts did a spoken or typed answer pick? -1 if unclear.
  // Accepts a few words from the option ("late") or "first" / "second" / "1" / "2".
  const ORDINALS = [
    lexicon('first 1 pehla pehli ek पहला पहली एक ഒന്ന് ആദ്യ'),
    lexicon('second two 2 dusra dusri do दूसरा दूसरी दो രണ്ട് രണ്ടാമത്'),
    lexicon('third three 3 teesra teen तीसरा तीन മൂന്ന്')
  ];
  function pickByWords(alts, options) {
    const scores = options.map(() => 0);
    for (const a of alts || []) {
      const w = Math.max(Number(a.conf) || 0.5, 0.01);
      const toks = V.tokenize(a.text);
      let ordinal = false;
      ORDINALS.forEach((lex, i) => { if (i < options.length && toks.some((t) => hitsLex(lex, t))) { scores[i] += 1.5 * w; ordinal = true; } });
      // a bare "one" means the first, but "the second one" does not
      if (!ordinal && toks.includes('one') && options.length) { scores[0] += 1.5 * w; ordinal = true; }
      const ans = contentTokens(a.text).filter((t) => t !== 'one' && !ORDINALS.some((lex) => hitsLex(lex, t)));
      if (!ans.length) continue;
      options.forEach((opt, i) => {
        const ot = contentTokens(opt);
        const found = ans.filter((t) => ot.some((o) => fuzzyEq(t, o))).length;
        scores[i] += (found / ans.length) * w;
      });
    }
    const order = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
    if (!order.length || order[0][0] <= 0.2) return -1;
    if (order[1] && order[1][0] >= order[0][0] * 0.999) return -1;
    return order[0][1];
  }

  // The one word that was misheard, so a correction can be offered (never a whole sentence).
  function diffToken(heard, meant) {
    const a = V.tokenize(heard), b = V.tokenize(meant);
    if (a.length !== b.length) return null;
    const idx = a.map((t, i) => (t === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (idx.length !== 1) return null;
    const [h, m] = [a[idx[0]], b[idx[0]]];
    if (cpLen(h) < 3 || cpLen(m) < 3) return null;
    return { heard: h, meant: m };
  }

  // ======================================================================
  // Progressive clarification (Feature 04): simplest question first.
  // ======================================================================
  function clarifyPlan(level, seg, ctx) {
    ctx = Object.assign({ cats: ['daily'], lang: 'en', phrases: PHRASES }, ctx);
    const opts = (seg && seg.options && seg.options.length ? seg.options : (seg && seg.groups ? seg.groups.slice(0, 3) : [])).map((g) => g.text);
    if (level <= 0 && opts.length) return { level: 0, kind: 'yesno', candidate: opts[0] };
    if (level <= 1 && opts.length > 1) return { level: 1, kind: 'options', options: opts };
    if (level <= 1 && opts.length === 1) return { level: 0, kind: 'yesno', candidate: opts[0] };
    const cards = cardsFor(ctx.cats, ctx.phrases, ctx.lang, 6);
    return { level: 2, kind: 'cards', cards };
  }
  function startLevel(seg) { return seg && seg.status === 'weak' ? 0 : 1; }

  // ======================================================================
  // Phrase universe helpers
  // ======================================================================
  function allPhrases(profile) {
    const hidden = new Set((profile && profile.hidden) || []);
    return PHRASES.filter((p) => !hidden.has(p.id)).concat((profile && profile.phrases) || []);
  }
  function phraseText(p, lang) { return p[lang] || p.en || p.hi || p.ml || ''; }
  function cardsFor(cats, phrases, lang, n) {
    const out = [];
    for (const c of cats) for (const p of phrases) if (p.cat === c && phraseText(p, lang)) out.push(p);
    return out.slice(0, n || 8);
  }
  function matchPhrases(text, phrases) {
    const toks = contentTokens(text);
    if (!toks.length) return [];
    const res = [];
    for (const p of phrases) {
      let best = 0, lang = 'en';
      for (const l of ['en', 'hi', 'ml']) {
        if (!p[l]) continue;
        const s = jaccardFuzzy(toks, contentTokens(p[l]));
        if (s > best) { best = s; lang = l; }
      }
      if (best >= 0.5) res.push({ phrase: p, score: best, lang });
    }
    return res.sort((a, b) => b.score - a.score);
  }
  function findPhrase(text, phrases) {
    const n = norm(text);
    return phrases.find((p) => ['en', 'hi', 'ml'].some((l) => p[l] && norm(p[l]) === n)) || null;
  }

  // ======================================================================
  // Natural expression (Feature 07): the original is never rewritten.
  // ======================================================================
  const FILLERS = new Set('um uh hmm basically actually really very just literally honestly'.split(' '));
  const GREET = new Set(['hello', 'hi', 'hey']);
  const OPENER = { en: 'Hello.', hi: 'नमस्ते।', ml: 'നമസ്കാരം.' };
  // Closings only ever thank. They never add a request or a claim the person did not make.
  const CLOSER = {
    en: { healthcare: 'Thank you for your help.', education: 'Thank you for your time.', work: 'Thank you for your time.', home: 'Thank you.', def: 'Thank you for your understanding.' },
    hi: { healthcare: 'आपकी मदद के लिए धन्यवाद।', education: 'आपके समय के लिए धन्यवाद।', work: 'आपके समय के लिए धन्यवाद।', home: 'धन्यवाद।', def: 'आपकी समझ के लिए धन्यवाद।' },
    ml: { healthcare: 'നിങ്ങളുടെ സഹായത്തിന് നന്ദി.', education: 'നിങ്ങളുടെ സമയത്തിന് നന്ദി.', work: 'നിങ്ങളുടെ സമയത്തിന് നന്ദി.', home: 'നന്ദി.', def: 'മനസ്സിലാക്കിയതിന് നന്ദി.' }
  };
  const STOPMARK = { en: '.', hi: '।', ml: '.' };
  const STYLES = {
    plain: { label: 'As I said', rate: 1, pitch: 1 },
    urgent: { label: 'Urgent', rate: 1.08, pitch: 1.1, prefix: { en: 'Urgent: ', hi: 'ज़रूरी: ', ml: 'അടിയന്തരം: ' } },
    gentle: { label: 'Gentle', rate: 0.9, pitch: 1, suffix: { en: ' Thank you.', hi: ' धन्यवाद।', ml: ' നന്ദി.' } },
    excited: { label: 'Excited', rate: 1.05, pitch: 1.2 }
  };

  function shorten(text) {
    const words = String(text).trim().split(/\s+/);
    const kept = words.filter((w, i) => !FILLERS.has(w.toLowerCase().replace(/[^\p{L}]/gu, '')) && !(i === 0 && GREET.has(w.toLowerCase().replace(/[^\p{L}]/gu, ''))));
    let out = kept.join(' ').replace(/^[,.\s]+/, '');
    if (out) out = out.charAt(0).toUpperCase() + out.slice(1);
    const sentences = splitSentences(out);
    if (sentences.length > 1 && out.split(/\s+/).length > 10) out = sentences[0];
    return out || String(text).trim();
  }

  function versions(text, opts) {
    opts = Object.assign({ lang: 'en', ctx: 'def', phrase: null }, opts);
    const original = String(text || '').trim();
    const lang = langOfText(original, opts.lang);
    const ph = opts.phrase || null;
    let shorter = ph && ph.short && ph.short[lang] ? ph.short[lang] : shorten(original);
    let detailed;
    if (ph && ph.long && ph.long[lang]) detailed = ph.long[lang];
    else {
      const closers = CLOSER[lang] || CLOSER.en;
      // the person's words stay exactly as they are; only a full stop is added if there was none, so the closing reads properly
      const stop = /[.!?।]$/.test(original) ? '' : (STOPMARK[lang] || '.');
      detailed = `${(OPENER[lang] || OPENER.en)} ${original}${stop} ${closers[opts.ctx] || closers.def}`;
    }
    return { original, shorter, detailed, lang, shorterSame: shorter === original };
  }

  function express(text, style, lang) {
    const s = STYLES[style] || STYLES.plain;
    let t = String(text);
    const L = lang || 'en';
    if (style === 'urgent') t = (s.prefix[L] || s.prefix.en) + t;
    else if (style === 'gentle') t = t + (s.suffix[L] || s.suffix.en);
    else if (style === 'excited') t = /[.।]$/.test(t) ? t.replace(/[.।]$/, '!') : (/[!?]$/.test(t) ? t : t + '!');
    return { text: t, style: STYLES[style] ? style : 'plain', rate: s.rate, pitch: s.pitch };
  }

  // Translation only where we can stand behind it (saved phrases). No guessing.
  function translate(text, to, phrases) {
    const p = findPhrase(text, phrases);
    if (p && p[to]) return { ok: true, text: p[to], from: p };
    return { ok: false, reason: 'No offline translation for this sentence. A translation service such as Bhashini or Sarvam can be plugged in here.' };
  }

  // ======================================================================
  // Drafts (Recovery, Feature 09): confirmed sentences are kept.
  // ======================================================================
  function assembleDraft(d) {
    const lang = d.lang || 'en';
    const body = (d.segments || []).map((s) => s.text).join(' ').trim();
    const to = recipientLabel(d.recipient, lang);
    if (d.task === 'email') {
      const subject = body.split(/\s+/).slice(0, 8).join(' ').replace(/[.,!?।]+$/, '');
      const greet = lang === 'hi' ? `${to},` : lang === 'ml' ? `${to},` : `Dear ${to},`;
      const sign = d.name ? d.name : '';
      return { to, subject, text: body, full: `${greet}\n\n${body}\n\n${lang === 'en' ? 'Regards' : lang === 'hi' ? 'धन्यवाद' : 'നന്ദി'}${sign ? ',\n' + sign : ''}`.trim() };
    }
    return { to, text: body, full: body };
  }

  // ======================================================================
  // Passport (Feature 08): portable, consented, validated on the way in.
  // ======================================================================
  function passportFor(profile, target) {
    if (!TARGETS[target] || !profile.consents || profile.consents[target] !== true) return null;
    const sh = profile.share || {};
    const out = { schema: 'vaagartha.passport', version: 1, createdAt: new Date().toISOString(), for: target };
    const eff = effective(profile);
    if (sh.basics) out.basics = { lang: profile.lang, rate: profile.rate, output: eff.output, clarify: eff.clarify };
    if (sh.vocabulary) out.vocabulary = profile.memory.filter((m) => m.kind !== 'preference').map((m) => ({ kind: m.kind, key: m.key, value: m.value }));
    if (sh.phrases) out.phrases = profile.phrases.map((p) => ({ cat: p.cat, en: p.en, hi: p.hi, ml: p.ml }));
    if (sh.contexts) out.contexts = clone(profile.contexts);
    if (sh.preferences) out.preferences = profile.memory.filter((m) => m.kind === 'preference').map((m) => ({ key: m.key, value: m.value }));
    return out;
  }

  function importPassport(json, profile, mode) {
    let data;
    try { data = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return { ok: false, reason: 'That is not valid JSON.' }; }
    if (!data || data.schema !== 'vaagartha.passport' || data.version !== 1) return { ok: false, reason: 'This is not a Vaagartha passport.' };
    const next = mode === 'replace' ? defaultProfile() : clone(profile);
    const report = { added: 0, skipped: 0, notes: [] };
    if (mode === 'replace') { next.consents = clone(profile.consents); next.share = clone(profile.share); }
    if (data.basics) {
      next.lang = pick(data.basics.lang, ['en', 'hi', 'ml'], next.lang);
      const r = Number(data.basics.rate); if (r >= 0.5 && r <= 1.5) next.rate = r;
      const ctx = next.contexts[next.context];
      ctx.output = pick(data.basics.output, Object.keys(OUTPUTS), ctx.output);
      ctx.clarify = pick(data.basics.clarify, Object.keys(CLARIFY_STYLES), ctx.clarify);
    }
    if (data.contexts && typeof data.contexts === 'object') {
      for (const id of Object.keys(CONTEXTS)) {
        const c = data.contexts[id]; if (!c) continue;
        next.contexts[id] = {
          output: pick(c.output, Object.keys(OUTPUTS), next.contexts[id].output),
          clarify: pick(c.clarify, Object.keys(CLARIFY_STYLES), next.contexts[id].clarify),
          careful: typeof c.careful === 'boolean' ? c.careful : next.contexts[id].careful
        };
      }
    }
    for (const v of Array.isArray(data.vocabulary) ? data.vocabulary.slice(0, 500) : []) {
      const r = memoryAdd(next, { kind: v.kind, key: v.key, value: v.value, approved: true, source: 'passport' });
      if (r.ok) report.added++; else report.skipped++;
    }
    for (const p of Array.isArray(data.preferences) ? data.preferences.slice(0, 50) : []) {
      const r = memoryAdd(next, { kind: 'preference', key: p.key, value: p.value, approved: true, source: 'passport' });
      if (r.ok) report.added++; else report.skipped++;
    }
    for (const p of Array.isArray(data.phrases) ? data.phrases.slice(0, 200) : []) {
      const c = normalizeProfile({ phrases: [p] }).phrases[0];
      if (!c) { report.skipped++; continue; }
      if (!next.phrases.some((x) => x.en === c.en && x.hi === c.hi && x.ml === c.ml)) { next.phrases.push(c); report.added++; } else report.skipped++;
    }
    return { ok: true, profile: normalizeProfile(next), report };
  }

  // ======================================================================
  // What Vaagartha says in the new flows (English, Hindi, Malayalam)
  // ======================================================================
  const S = {
    en: {
      askMessage: 'Who is the message for, and what should it say?',
      askEmail: 'Who is the email for, and what should it say?',
      askSearch: 'What would you like to find?',
      askSay: 'Say what you want to tell them, or pick a phrase.',
      whoFor: 'Who is this for: {options}?',
      whichTask: 'What would you like to do: {options}?',
      whatBody: 'What should it say?',
      whoIs: 'Who is this for?',
      didYouMean: 'Did you mean: {text}?',
      whichOne: 'Which one did you mean: {options}?',
      or: ' or ',
      neither: 'None of these',
      sayThatPart: 'Please say just that part again.',
      pickCard: 'Please pick the closest card.',
      kept: 'I kept the parts you already confirmed.',
      readMessage: 'Message to {to}: {text}. Shall I send it?',
      readEmail: 'Email to {to}: {text}. Shall I send it?',
      readSearch: 'Search for {query}. Shall I go ahead?',
      sendAgain: 'Sending cannot be taken back. Say yes again only if you are sure.',
      sentMessage: 'Done. The message to {to} is sent.',
      sentEmail: 'Done. The email to {to} is sent.',
      searchDone: 'Here is what I found.',
      notSent: 'Okay, nothing was sent. Tell me again what you want.',
      notSearched: 'Okay, I did not search.',
      shown: 'Here is your message. Choose how to show it.',
      noTask: 'I could not tell what you want to do. Pick one below.',
      readSay: 'You want to say: {text}. Is that right?',
      aboutAppt: 'Is this about your appointment?',
      whatToDo: 'What do you want to do: change, cancel or book?',
      learnCorr: 'Remember “{heard}” as “{meant}”?',
      yes: 'Yes', no: 'No'
    },
    hi: {
      askMessage: 'संदेश किसके लिए है, और उसमें क्या लिखना है?',
      askEmail: 'ईमेल किसके लिए है, और उसमें क्या लिखना है?',
      askSearch: 'आप क्या ढूँढना चाहते हैं?',
      askSay: 'जो कहना है वह बोलिए, या कोई वाक्य चुनिए।',
      whoFor: 'यह किसके लिए है: {options}?',
      whichTask: 'आप क्या करना चाहते हैं: {options}?',
      whatBody: 'उसमें क्या लिखना है?',
      whoIs: 'यह किसके लिए है?',
      didYouMean: 'क्या आपका मतलब था: {text}?',
      whichOne: 'आपका मतलब कौन सा था: {options}?',
      or: ' या ',
      neither: 'इनमें से कोई नहीं',
      sayThatPart: 'कृपया बस वही हिस्सा फिर से बोलिए।',
      pickCard: 'कृपया सबसे पास वाला कार्ड चुनिए।',
      kept: 'जो हिस्से आप पहले पक्के कर चुके हैं, वे मैंने रख लिए हैं।',
      readMessage: '{to} के लिए संदेश: {text}। क्या भेज दूँ?',
      readEmail: '{to} के लिए ईमेल: {text}। क्या भेज दूँ?',
      readSearch: '{query} खोजना है। क्या आगे बढ़ूँ?',
      sendAgain: 'भेजने के बाद वापस नहीं हो सकता। पक्का हो तभी दोबारा हाँ बोलिए।',
      sentMessage: 'हो गया। {to} को संदेश भेज दिया।',
      sentEmail: 'हो गया। {to} को ईमेल भेज दिया।',
      searchDone: 'यह मिला।',
      notSent: 'ठीक है, कुछ नहीं भेजा। कृपया फिर से बताइए।',
      notSearched: 'ठीक है, मैंने नहीं खोजा।',
      shown: 'यह आपका संदेश है। चुनिए कि कैसे दिखाना है।',
      noTask: 'मैं समझ नहीं पाया कि आप क्या करना चाहते हैं। नीचे से चुनिए।',
      readSay: 'आप यह कहना चाहते हैं: {text}। क्या यह सही है?',
      aboutAppt: 'क्या यह आपके अपॉइंटमेंट के बारे में है?',
      whatToDo: 'आप क्या करना चाहते हैं: बदलना, रद्द करना या बुक करना?',
      learnCorr: '“{heard}” को “{meant}” याद रखूँ?',
      yes: 'हाँ', no: 'नहीं'
    },
    ml: {
      askMessage: 'സന്ദേശം ആർക്കാണ്, എന്താണ് എഴുതേണ്ടത്?',
      askEmail: 'ഇമെയിൽ ആർക്കാണ്, എന്താണ് എഴുതേണ്ടത്?',
      askSearch: 'എന്താണ് കണ്ടെത്തേണ്ടത്?',
      askSay: 'പറയാനുള്ളത് പറയൂ, അല്ലെങ്കിൽ ഒരു വാചകം തിരഞ്ഞെടുക്കൂ.',
      whoFor: 'ഇത് ആർക്കാണ്: {options}?',
      whichTask: 'എന്താണ് ചെയ്യേണ്ടത്: {options}?',
      whatBody: 'എന്താണ് എഴുതേണ്ടത്?',
      whoIs: 'ഇത് ആർക്കാണ്?',
      didYouMean: 'ഉദ്ദേശിച്ചത് ഇതാണോ: {text}?',
      whichOne: 'ഏതാണ് ഉദ്ദേശിച്ചത്: {options}?',
      or: ', അല്ലെങ്കിൽ ',
      neither: 'ഇതൊന്നുമല്ല',
      sayThatPart: 'ദയവായി ആ ഭാഗം മാത്രം വീണ്ടും പറയൂ.',
      pickCard: 'ഏറ്റവും അടുത്ത കാർഡ് തിരഞ്ഞെടുക്കൂ.',
      kept: 'നിങ്ങൾ ഉറപ്പിച്ച ഭാഗങ്ങൾ ഞാൻ സൂക്ഷിച്ചിട്ടുണ്ട്.',
      readMessage: '{to} ക്കുള്ള സന്ദേശം: {text}. അയക്കട്ടെ?',
      readEmail: '{to} ക്കുള്ള ഇമെയിൽ: {text}. അയക്കട്ടെ?',
      readSearch: '{query} തിരയണം. തുടരട്ടെ?',
      sendAgain: 'അയച്ചാൽ തിരികെ എടുക്കാനാവില്ല. ഉറപ്പാണെങ്കിൽ മാത്രം വീണ്ടും ശരി എന്ന് പറയൂ.',
      sentMessage: 'ശരി. {to} ക്ക് സന്ദേശം അയച്ചു.',
      sentEmail: 'ശരി. {to} ക്ക് ഇമെയിൽ അയച്ചു.',
      searchDone: 'ഇതാ കണ്ടെത്തിയത്.',
      notSent: 'ശരി, ഒന്നും അയച്ചിട്ടില്ല. എന്താണ് വേണ്ടതെന്ന് വീണ്ടും പറയൂ.',
      notSearched: 'ശരി, ഞാൻ തിരഞ്ഞില്ല.',
      shown: 'ഇതാണ് നിങ്ങളുടെ സന്ദേശം. എങ്ങനെ കാണിക്കണമെന്ന് തിരഞ്ഞെടുക്കൂ.',
      noTask: 'എന്താണ് വേണ്ടതെന്ന് മനസ്സിലായില്ല. താഴെ നിന്ന് തിരഞ്ഞെടുക്കൂ.',
      readSay: 'നിങ്ങൾക്ക് പറയേണ്ടത്: {text}. ശരിയാണോ?',
      aboutAppt: 'ഇത് നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റിനെക്കുറിച്ചാണോ?',
      whatToDo: 'എന്താണ് ചെയ്യേണ്ടത്: മാറ്റണോ, റദ്ദാക്കണോ, ബുക്ക് ചെയ്യണോ?',
      learnCorr: '“{heard}” എന്നത് “{meant}” എന്ന് ഓർക്കണോ?',
      yes: 'ശരി', no: 'അല്ല'
    }
  };
  function ft(lang, key, vars) {
    const s = (S[lang] && S[lang][key]) || S.en[key] || key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  }

  return {
    CATEGORIES, PHRASES, CONTEXTS, CLARIFY_STYLES, OUTPUTS, TARGETS, SHARE_SECTIONS, STYLES, MEMORY_KINDS, PREF_KEYS, RISK, SEARCH_RESULTS,
    scriptsOf, langOfText,
    defaultProfile, normalizeProfile, effective,
    memoryAdd, memoryUpdate, memoryRemove, memoryWords, memoryApply, prefMap,
    classifyTask, extractBody, searchQuery, recipientLabel, recipientName, topicLabel, topicName,
    shieldPlan,
    sameMeaning, assessSegment, assessUtterance, splitSentences, alignSentences,
    clarifyPlan, startLevel, pickByWords, diffToken,
    allPhrases, phraseText, cardsFor, matchPhrases, findPhrase,
    versions, express, translate, assembleDraft,
    passportFor, importPassport,
    ft, S
  };
});
