/*
 * Vaagartha decision engine.
 * Pure functions, no network, no keys. Runs in the browser (window.Vaag)
 * and in Node for tests (module.exports).
 *
 * Idea: a speech recogniser returns several guesses ("alternatives").
 * We turn each guess into a reading (intent + day + time), merge guesses
 * that lead to the SAME outcome, and only ask the person a question when
 * the remaining readings would lead to DIFFERENT outcomes.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Vaag = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Clinic data (mock, fixed so the demo is repeatable) ----------
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const TODAY = 'mon';
  const SLOTS = [
    { id: 'tue-1500', day: 'tue', time: '15:00' },
    { id: 'wed-1100', day: 'wed', time: '11:00' },
    { id: 'thu-1000', day: 'thu', time: '10:00' },
    { id: 'fri-1600', day: 'fri', time: '16:00' },
    { id: 'sat-0900', day: 'sat', time: '09:00' }
  ];
  const START_APPOINTMENT = { day: 'thu', time: '10:00' };

  // ---------- Thresholds ----------
  const RULES = {
    askRunnerUp: 0.20,     // a second outcome this likely -> ask which one
    minTop: 0.60,          // below this certainty -> read back with "I may have misheard"
    minTopNoisy: 0.75,     // stricter in a noisy room
    minParseable: 0.40,    // less than this understood -> "please say it again"
    learnedBoost: 0.30,    // weight added to guesses that use a word the person taught us
    inferredPenalty: 0.6,  // a guess with a day but no action word counts for less
    yesNeeded: 0.60,
    noWins: 0.50,
    conflict: 0.25,
    noisyYesConf: 0.70     // in noise, a "yes" must be heard with this confidence
  };

  // ---------- Lexicon: Roman, Devanagari and Malayalam forms ----------
  // Forms of 4+ characters also match as prefixes ("cancelled", "maattanam").
  const LEX = [
    ['intent', 'cancel', 'cancel cancelled canceled cancelling cancle radd raddh rad रद्द रद रद्दकरो ozhivakku ozhivaakku ozhivaakkanam റദ്ദ ഒഴിവാക്ക'],
    ['intent', 'reschedule', 'change changed move shift reschedule postpone prepone badal badlo badalna badalni बदल बदलो बदलना बदलिए बदलें शिफ्ट mattu maattu maatt maattanam മാറ്റ'],
    ['intent', 'book', 'book booking buk bukk fix chahiye chahta chahti lena venam veno vennam बुक चाहिए चाहता चाहती लेना ബുക്ക വേണം'],
    ['yes', true, 'yes yeah yep yup ok okay correct right sure haan haa han ha ji jee sahi theek thik हाँ हां हा जी सही ठीक athe aanu sheri sari ശരി അതെ ആണ് ഉവ്വ്'],
    ['no', true, 'no nope nah not nahi nahin nai mat dont don galat wrong stop नहीं नही नहि मत गलत alla illa venda അല്ല ഇല്ല വേണ്ട'],
    ['day', 'mon', 'mon monday somvar somwar somvaar सोमवार सोम thingal thinkal thingalazhcha തിങ്കൾ തിങ്കള'],
    ['day', 'tue', 'tue tues tuesday mangal mangalvar mangalwar मंगलवार मंगल chovva chovvazhcha ചൊവ്വ'],
    ['day', 'wed', 'wed weds wednesday budh budhvar budhwar बुधवार बुध budhan budhanazhcha ബുധൻ ബുധന'],
    ['day', 'thu', 'thu thur thurs thursday guru guruvar guruwar brihaspativar गुरुवार गुरु vyazham vyaazham വ്യാഴ'],
    ['day', 'fri', 'fri friday shukra shukravar shukrawar शुक्रवार शुक्र velli velliyazhcha വെള്ളി'],
    ['day', 'sat', 'sat saturday shani shanivar shaniyazhcha शनिवार शनि ശനി ശനിയാഴ്ച'],
    ['day', 'sun', 'sun sunday ravivar itwar रविवार रवि njayar njayarazhcha ഞായർ ഞായറ'],
    ['rel', 'today', 'today aaj आज innu ഇന്ന്'],
    ['rel', 'tomorrow', 'tomorrow tmrw kal कल naale nale നാളെ'],
    ['tod', 'morning', 'morning subah subha सुबह raavile ravile രാവിലെ'],
    ['tod', 'afternoon', 'afternoon noon dopahar dophar दोपहर uchcha ucha ഉച്ച ഉച്ചയ്ക്ക്'],
    ['tod', 'evening', 'evening shaam sham शाम vaikunneram vaikittu വൈകുന്നേരം വൈകിട്ട്'],
    ['tod', 'evening', 'night raat raath raathri रात രാത്രി']
  ];

  // Words that carry no meaning here (used only to spot unknown words worth learning).
  const STOP = new Set(('my the to please appointment appointments apointment a an on at for from is it and i want would like ' +
    'can you me mera meri mere ka ki ke ko kar karo kardo karna do de dena hai hain mein ye yeh wala wali hello doctor ' +
    'ente njan enikku oru aa appointmentinu ennu mathi ' +
    'मेरा मेरी मेरे को का की के कर करो करना दो दीजिए है हैं में यह अपॉइंटमेंट डॉक्टर ' +
    'എന്റെ ഞാൻ എനിക്ക് ഒരു അപ്പോയിന്റ്മെന്റ് ലേക്ക്').split(/\s+/));

  const TIME_WORDS = new Set(['am', 'pm', 'baje', 'बजे', 'മണി', 'മണിക്ക്', "o'clock", 'oclock']);

  const cpLen = (s) => Array.from(s).length;
  const ENTRIES = LEX.map(([type, value, forms]) => {
    const list = forms.split(/\s+/).filter(Boolean).map((f) => f.normalize('NFC').toLowerCase());
    return {
      type, value,
      exact: new Set(list),
      prefix: list.filter((f) => cpLen(f) >= 4)
    };
  });

  // Words the person taught us, with their consent: word -> {type, value}
  const learned = new Map();

  function lookup(tok) {
    const l = learned.get(tok);
    if (l) return [{ type: l.type, value: l.value, learned: true }];
    const out = [];
    for (const e of ENTRIES) {
      if (e.exact.has(tok) || e.prefix.some((f) => tok.startsWith(f))) out.push({ type: e.type, value: e.value });
    }
    return out;
  }

  // ---------- Text clean-up ----------
  function tokenize(text) {
    const clean = String(text || '').normalize('NFC').toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}:]+/gu, ' ')
      .replace(/(\p{L})\1{2,}/gu, '$1$1') // "cancellll" -> "cancell"
      .trim();
    if (!clean) return [];
    const raw = clean.split(/\s+/).filter((t, i, a) => i === 0 || a[i - 1] !== t); // "can can" -> "can"
    const toks = [];
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      const next = raw[i + 1];
      // stutter: "ca cancel", "can cancel" -> "cancel" (only when the fragment means nothing)
      if (next && next !== t && next.startsWith(t) && cpLen(t) < cpLen(next) && !lookup(t).length) continue;
      toks.push(t);
    }
    return toks;
  }

  // ---------- Time helpers ----------
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  function todOf(hhmm) {
    const h = Math.floor(toMin(hhmm) / 60);
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  }
  const nextDay = (d) => DAYS[(DAYS.indexOf(d) + 1) % 7];

  function parseTime(toks, tod) {
    for (let i = 0; i < toks.length; i++) {
      const m = toks[i].match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
      if (!m) continue;
      let h = Number(m[1]);
      const min = Number(m[2] || 0);
      const suffix = m[3] || (TIME_WORDS.has(toks[i + 1]) ? toks[i + 1] : '');
      if (h > 23 || min > 59) continue;
      if (suffix === 'pm' && h < 12) h += 12;
      else if (suffix === 'am' && h === 12) h = 0;
      else if (suffix !== 'am' && h < 12) {
        if (tod === 'afternoon' || tod === 'evening') h += 12;
        else if (!tod && h <= 7) h += 12; // clinic opens at 8; "3" means 3 PM
      }
      return h * 60 + min;
    }
    return null;
  }

  // ---------- One guess -> structured reading ----------
  function interpret(text) {
    const tokens = tokenize(text);
    const intents = [], days = [], rel = [], tod = [];
    let yes = 0, no = 0, learnedHit = false, known = 0;
    const unknown = [];
    for (const t of tokens) {
      const hits = lookup(t);
      const numeric = /^\d{1,2}(:\d{2})?(am|pm)?$/.test(t) || TIME_WORDS.has(t);
      if (hits.length || numeric) known++;
      else if (!STOP.has(t) && cpLen(t) >= 3) unknown.push(t);
      for (const h of hits) {
        if (h.learned) learnedHit = true;
        if (h.type === 'intent') intents.push(h.value);
        else if (h.type === 'day' && !days.includes(h.value)) days.push(h.value);
        else if (h.type === 'rel') rel.push(h.value);
        else if (h.type === 'tod') tod.push(h.value);
        else if (h.type === 'yes') yes++;
        else if (h.type === 'no') no++;
      }
    }
    const intent = intents.includes('cancel') ? 'cancel' : (intents[0] || null);
    return {
      text, tokens, intent, days, rel, tod,
      minutes: parseTime(tokens, tod[0]),
      negated: intent === 'cancel' && no > 0, // "cancel mat karo" = don't cancel
      yes, no, learnedHit, known, unknown
    };
  }

  const isParseable = (p) => !!(p.intent || p.days.length || p.rel.length || p.tod.length || p.minutes != null);

  function slotById(id) { return SLOTS.find((s) => s.id === id) || null; }
  function slotFor(day, time) { return SLOTS.find((s) => s.day === day && s.time === time) || { id: day + '-' + time.replace(':', ''), day, time }; }

  function resolveSlot(day, p) {
    const list = SLOTS.filter((s) => s.day === day);
    if (!list.length) return null;
    let match = list;
    if (p.minutes != null) match = list.filter((s) => Math.abs(toMin(s.time) - p.minutes) <= 30);
    else if (p.tod.length) match = list.filter((s) => todOf(s.time) === p.tod[0]);
    if (match.length) return { slot: match[0], fallback: false };
    return { slot: list[0], fallback: true }; // closest free time that day
  }

  // ---------- Reading -> what would actually happen ----------
  function buildOutcome(p, appt) {
    let intent = p.intent;
    const inferred = !intent;
    if (!intent) intent = appt ? 'reschedule' : 'book';
    const current = appt ? slotFor(appt.day, appt.time) : null;
    const relDay = p.rel[0] === 'today' ? TODAY : p.rel[0] === 'tomorrow' ? nextDay(TODAY) : null;

    if (intent === 'cancel') {
      if (!appt) return { action: 'none', reason: 'no-appointment' };
      if (p.negated) return { action: 'same', slot: current };
      const d = p.days[0] || relDay;
      if (d && d !== appt.day) return { action: 'cancel', mismatch: true, day: d, from: current };
      return { action: 'cancel', from: current };
    }

    // reschedule or book. With two days, the first is the old one ("Thursday to Tuesday").
    const action = appt ? 'reschedule' : 'book';
    const fromBook = intent === 'book' && !!appt;
    const target = p.days.length >= 2 ? p.days[1] : (p.days[0] || relDay);
    if (!target) return { action, need: 'day', from: current, fromBook, inferred };
    const r = resolveSlot(target, p);
    if (!r) return { action, noSlots: true, day: target, from: current, fromBook };
    if (current && r.slot.id === current.id) return { action: 'same', slot: current };
    return { action, to: r.slot, from: current, fallback: r.fallback, fromBook, inferred };
  }

  function keyOf(o) {
    const parts = [o.action];
    if (o.to) parts.push(o.to.id);
    else if (o.mismatch) parts.push('x-' + o.day);
    else if (o.slot) parts.push(o.slot.id);
    else if (o.from && o.action === 'cancel') parts.push(o.from.id);
    if (o.need) parts.push('need-' + o.need);
    if (o.noSlots) parts.push('none-' + o.day);
    if (o.reason) parts.push(o.reason);
    return parts.join('|');
  }

  // ---------- The core: merge guesses, then decide whether to ask ----------
  function weigh(alts) {
    const list = (alts || []).filter((a) => a && String(a.text || '').trim());
    if (!list.length) return [];
    const total = list.reduce((s, a) => s + Math.max(Number(a.conf) || 0, 0.01), 0);
    const items = list.map((a) => {
      const p = interpret(a.text);
      let w = Math.max(Number(a.conf) || 0, 0.01) / total;
      if (p.learnedHit) w += RULES.learnedBoost;
      if (isParseable(p) && !p.intent) w *= RULES.inferredPenalty;
      return { alt: a, p, w, parseable: isParseable(p) };
    });
    const sum = items.reduce((s, i) => s + i.w, 0);
    items.forEach((i) => { i.w = i.w / sum; });
    return items;
  }

  function decide(alts, ctx) {
    ctx = Object.assign({ appt: null, noisy: false }, ctx);
    const items = weigh(alts);
    const mass = items.filter((i) => i.parseable).reduce((s, i) => s + i.w, 0);
    const base = { items, mass, noisy: ctx.noisy, readings: [] };
    if (!items.length || mass < RULES.minParseable) {
      return Object.assign(base, {
        decision: 'notunderstood',
        reason: items.length ? `Only ${pct(mass)} of what was heard made sense (needs ${pct(RULES.minParseable)}).` : 'Nothing was heard.'
      });
    }
    const groups = new Map();
    for (const i of items.filter((x) => x.parseable)) {
      const outcome = buildOutcome(i.p, ctx.appt);
      const key = keyOf(outcome);
      if (!groups.has(key)) groups.set(key, { key, outcome, pAbs: 0, parsed: i.p, texts: [] });
      const g = groups.get(key);
      g.pAbs += i.w;
      g.texts.push(i.alt.text);
    }
    const readings = Array.from(groups.values())
      .map((g) => Object.assign(g, { p: g.pAbs / mass }))
      .sort((a, b) => b.p - a.p);
    const [r1, r2] = readings;
    const minTop = ctx.noisy ? RULES.minTopNoisy : RULES.minTop;
    let decision, reason;
    if (r2 && r2.p >= RULES.askRunnerUp) {
      decision = 'ask';
      reason = `Two readings lead to different results (${pct(r1.p)} vs ${pct(r2.p)}). The second is at least ${pct(RULES.askRunnerUp)}, so ask.`;
    } else if (r1.outcome.need) {
      decision = 'need';
      reason = 'The action is clear but the day is missing, so ask for the day.';
    } else if (r1.pAbs < minTop) {
      decision = 'verify';
      reason = `One reading, but certainty is ${pct(r1.pAbs)} (needs ${pct(minTop)}${ctx.noisy ? ' in a noisy room' : ''}). Read back with a warning.`;
    } else {
      decision = 'proceed';
      reason = readings.length === 1 && items.length > 1
        ? `All ${items.filter((x) => x.parseable).length} guesses lead to the same result, so no question is needed. Read back once.`
        : `One clear reading at ${pct(r1.pAbs)}. Read back once.`;
    }
    const options = decision === 'ask' ? readings.filter((r) => r.p >= RULES.askRunnerUp).slice(0, 3) : [];
    return Object.assign(base, { decision, reason, readings, options });
  }

  // ---------- Follow-up answers ----------
  function yesNo(alts, ctx) {
    ctx = Object.assign({ noisy: false }, ctx);
    const list = (alts || []).filter((a) => a && String(a.text || '').trim());
    if (!list.length) return { answer: 'unclear', yes: 0, no: 0, reason: 'Nothing was heard.' };
    const total = list.reduce((s, a) => s + Math.max(Number(a.conf) || 0, 0.01), 0);
    let yes = 0, no = 0;
    for (const a of list) {
      const p = interpret(a.text);
      const w = Math.max(Number(a.conf) || 0, 0.01) / total;
      if (p.no > 0) no += w;                    // "haan... nahi" counts as no
      else if (p.yes > 0) {
        if (ctx.noisy && (Number(a.conf) || 0) < RULES.noisyYesConf) continue; // a weak "yes" in noise is not enough
        yes += w;
      }
    }
    let answer;
    if (no >= RULES.noWins) answer = 'no';
    else if (no >= RULES.conflict) answer = 'conflict';
    else if (yes >= RULES.yesNeeded) answer = 'yes';
    else answer = 'unclear';
    return { answer, yes, no };
  }

  function pickChoice(alts, options) {
    const scores = options.map(() => 0);
    for (const a of alts || []) {
      const p = interpret(a.text);
      const w = Math.max(Number(a.conf) || 0, 0.01);
      options.forEach((o, i) => {
        const oc = o.outcome;
        const slot = oc.to || oc.slot || oc.from;
        const day = oc.mismatch ? oc.day : slot && slot.day;
        let s = 0;
        if (day && p.days.includes(day)) s += 2;
        if (slot && p.tod.length && p.tod.includes(todOf(slot.time))) s += 1;
        if (p.intent && p.intent === oc.action) s += 0.5;
        scores[i] += s * w;
      });
    }
    const order = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
    if (!order.length || order[0][0] <= 0) return -1;
    if (order[1] && order[1][0] === order[0][0]) return -1;
    return order[0][1];
  }

  function pickDay(alts) {
    const votes = {};
    let total = 0;
    for (const a of alts || []) {
      const p = interpret(a.text);
      const w = Math.max(Number(a.conf) || 0, 0.01);
      total += w;
      const d = p.days[0] || (p.rel[0] === 'today' ? TODAY : p.rel[0] === 'tomorrow' ? nextDay(TODAY) : null);
      if (d) votes[d] = (votes[d] || 0) + w;
    }
    const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    return best && best[1] / total >= 0.6 ? best[0] : null;
  }

  function withDay(parsed, day, appt) {
    return buildOutcome(Object.assign({}, parsed, { days: [day], rel: [] }), appt);
  }

  function outcomeFor(intent, day, appt) {
    const p = { intent, days: day ? [day] : [], rel: [], tod: [], minutes: null, negated: false };
    return buildOutcome(p, appt);
  }

  // ---------- Consented word memory ----------
  function learn(word, type, value) {
    const w = String(word).normalize('NFC').toLowerCase().trim();
    if (!w) return false;
    learned.set(w, { type, value });
    return true;
  }
  function forget(word) { return learned.delete(String(word).toLowerCase()); }
  function learnedWords() { return Array.from(learned.entries()).map(([word, v]) => ({ word, type: v.type, value: v.value })); }

  function pct(x) { return Math.round(x * 100) + '%'; }

  return {
    DAYS, TODAY, SLOTS, RULES, START_APPOINTMENT,
    tokenize, interpret, decide, yesNo, pickChoice, pickDay, withDay, outcomeFor,
    buildOutcome, keyOf, slotById, slotFor, todOf, nextDay,
    learn, forget, learnedWords, pct
  };
});
