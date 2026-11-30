/*
 * Vaagartha app: the voice conversation, built on the engine in engine.js.
 * Flow: greet -> listen -> decide -> (ask only if it matters) -> read back
 *       -> yes/no (twice for cancel) -> act -> meaning receipt.
 * Inputs can come from the microphone, a scripted demo case, typing or taps;
 * all of them go through the same decision code.
 */
(function () {
  'use strict';
  const V = window.Vaag, I = window.VaagI18n, F = window.VaagFeatures;
  const CASES = (window.VaagCases || []).concat(window.VaagCasesMore || []);
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const PKEY = 'vaagartha.profile.v2';
  const OLD_WORDS = 'vaagartha.words.v1';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canListen = !!SR && window.isSecureContext;
  const ABORT = { abort: true };

  let profile = F.defaultProfile();
  const state = {
    lang: 'en', mode: 'digital', task: 'appointment',
    appt: Object.assign({}, V.START_APPOINTMENT),
    noisy: false, forcedNoisy: false,
    sound: true, voiceOn: false,
    tmp: null,               // settings that apply only while a demo case runs; never saved
    stage: 'idle', say: '', heard: '', choices: [], choiceMode: '', draftText: '',
    receipts: [], how: null, followups: []
  };
  const X = () => window.VaagExtras; // the layer in extras.js, loaded after this file
  let sessionId = 0, pending = null, script = null, recog = null, audioCtx = null;
  const warnedNoVoice = {};

  const tr = (key, vars) => I.t(state.lang, key, vars);
  const label = (slotOrAppt) => slotOrAppt ? I.slotLabel(V.slotFor(slotOrAppt.day, slotOrAppt.time), state.lang) : '';
  function vars(o) {
    return {
      to: o.to ? I.slotLabel(o.to, state.lang) : '',
      from: o.from ? I.slotLabel(o.from, state.lang) : label(state.appt),
      slot: o.slot ? I.slotLabel(o.slot, state.lang) : '',
      day: o.day ? I.DAY[state.lang][o.day] : ''
    };
  }

  // ---------------- Profile and memory (approved by the person, on this device only) ----------------
  function saveProfile() {
    try { localStorage.setItem(PKEY, JSON.stringify(profile)); } catch (e) { /* storage blocked */ }
  }
  function syncWords() { // the engine knows exactly the words in memory
    V.learnedWords().forEach((w) => V.forget(w.word));
    F.memoryWords(profile.memory).forEach((w) => V.learn(w.word, w.type, w.value));
  }
  function loadProfile() {
    try { const raw = localStorage.getItem(PKEY); if (raw) profile = F.normalizeProfile(JSON.parse(raw)); } catch (e) { /* storage blocked or corrupt: start fresh */ }
    try { // words taught before profiles existed
      const old = JSON.parse(localStorage.getItem(OLD_WORDS) || '[]');
      old.forEach((w) => F.memoryAdd(profile, { kind: 'word', key: w.word, value: w.value, approved: true, source: 'earlier version' }));
      if (old.length) { localStorage.removeItem(OLD_WORDS); saveProfile(); }
    } catch (e) { /* ignore */ }
    syncWords();
    state.lang = profile.lang;
  }
  const activeCtx = () => (state.tmp && state.tmp.ctx) || profile.context;
  function eff() {
    const e = F.effective(profile, activeCtx());
    if (state.tmp && state.tmp.style) e.clarify = state.tmp.style;
    return e;
  }
  function applyEffective() {
    const e = eff();
    state.sound = e.speakReplies;
    const box = $('#sound'); if (box) box.checked = state.sound;
  }

  // ---------------- Sessions and inputs ----------------
  function guard(sid) { if (sid !== sessionId) throw ABORT; }

  function newSession() {
    sessionId++;
    if (pending) { const p = pending; pending = null; p.reject(ABORT); }
    stopListening();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    return sessionId;
  }

  function getInput(sid, kind) {
    guard(sid);
    return new Promise((resolve, reject) => {
      pending = { kind, resolve, reject };
      const mine = pending;
      renderHelper();
      if (script && script.items.length) {
        const item = script.items.shift();
        if (!script.items.length && !script.keep) script = null;
        setMic(item.via === 'demo' ? 'demo' : 'waiting');
        setTimeout(() => { if (pending === mine) deliver(item); }, item.via === 'demo' ? 1100 : 60);
        return;
      }
      if (script && script.keep) { setMic('tap'); return; }
      if (kind !== 'tap' && state.voiceOn && canListen) startVoice(mine);
      else setMic(kind === 'tap' ? 'tap' : 'waiting');
    });
  }

  function deliver(input) {
    if (!pending) return false;
    const p = pending;
    pending = null;
    stopListening();
    p.resolve(input);
    return true;
  }

  // ---------------- Speech out ----------------
  function pickVoice(tag) {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices();
    const want = tag.slice(0, 2).toLowerCase();
    // the voice the person chose, if it can speak this language
    const chosen = profile.voiceURI && vs.find((v) => v.voiceURI === profile.voiceURI && (v.lang || '').toLowerCase().startsWith(want));
    return chosen || vs.find((v) => v.lang === tag) || vs.find((v) => (v.lang || '').toLowerCase().startsWith(want)) || null;
  }

  // o.force speaks even when replies are set to text only (the person pressed "Speak it").
  function speak(text, o) {
    o = o || {};
    return new Promise((resolve) => {
      const quiet = () => setTimeout(resolve, Math.min(2600, 500 + text.length * 16));
      if (!(o.force || state.sound) || !('speechSynthesis' in window)) return quiet();
      const lang = o.lang || state.lang;
      const tag = I.TAG[lang];
      const voice = pickVoice(tag);
      if (!voice) {
        if (!warnedNoVoice[lang] && lang !== 'en') {
          warnedNoVoice[lang] = true;
          showNotice(`This browser has no ${lang === 'hi' ? 'Hindi' : 'Malayalam'} voice installed, so replies are shown as text.`);
        }
        return quiet();
      }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = tag; u.voice = voice; u.rate = (o.rate || 1) * profile.rate; u.pitch = o.pitch || 1;
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      u.onend = fin; u.onerror = fin;
      setTimeout(fin, 4000 + text.length * 90);
      speechSynthesis.speak(u);
    });
  }

  async function say(sid, text) {
    guard(sid);
    setSay(text);
    await speak(text);
    guard(sid);
  }

  function beep() {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 660; g.gain.value = 0.0001;
      o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime;
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.start(t); o.stop(t + 0.18);
    } catch (e) { /* no audio, fine */ }
  }

  // ---------------- Speech in ----------------
  function collect(segs) {
    if (!segs.length) return [];
    if (segs.length === 1) return segs[0];
    const n = Math.max(...segs.map((s) => s.length));
    const out = [];
    for (let k = 0; k < n; k++) {
      const parts = segs.map((s) => s[Math.min(k, s.length - 1)]);
      out.push({ text: parts.map((p) => p.text).join(' '), conf: parts.reduce((a, p) => a + p.conf, 0) / parts.length });
    }
    return out;
  }

  function listen() {
    return new Promise((resolve, reject) => {
      const r = new SR();
      recog = r;
      r.lang = I.TAG[state.lang];
      r.continuous = true; r.interimResults = true; r.maxAlternatives = 5;
      const segs = [];
      let timer = null, finished = false;
      const finish = () => {
        if (finished) return;
        finished = true; clearTimeout(timer);
        try { r.stop(); } catch (e) { /* already stopped */ }
        if (recog === r) recog = null;
        resolve(collect(segs));
      };
      const arm = (ms) => { clearTimeout(timer); timer = setTimeout(finish, ms); };
      r.onstart = () => { setMic('listening'); arm(7000); };
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) {
            const alts = [];
            for (let k = 0; k < res.length; k++) {
              const c = res[k].confidence > 0 ? res[k].confidence : 0.7 * Math.pow(0.5, k);
              alts.push({ text: res[k].transcript.trim(), conf: c });
            }
            segs.push(alts);
          } else interim += res[0].transcript;
        }
        const sofar = (segs.map((s) => s[0].text).join(' ') + ' ' + interim).trim();
        showInterim(sofar);
        // own silence timer: a short fragment gets more time, the person may still be talking
        arm(sofar.split(/\s+/).length < 2 ? 3500 : 1800);
      };
      r.onerror = (e) => {
        if (finished) return;
        finished = true; clearTimeout(timer);
        if (recog === r) recog = null;
        if (e.error === 'no-speech' || e.error === 'aborted') resolve(collect(segs));
        else reject(e.error || 'error');
      };
      r.onend = () => { if (!finished) finish(); };
      try { r.start(); } catch (err) { finished = true; recog = null; reject('start-failed'); }
    });
  }

  function stopListening() {
    if (recog) { const r = recog; recog = null; try { r.abort(); } catch (e) { /* ignore */ } }
  }

  async function startVoice(mine) {
    if (mine.kind === 'utterance') await checkNoise();
    if (pending !== mine) return;
    beep();
    listen().then((alts) => {
      if (pending === mine) deliver({ alts, via: 'voice' });
    }).catch((err) => {
      if (pending !== mine) return;
      state.voiceOn = false;
      setMic('waiting');
      const why = {
        'not-allowed': 'Microphone permission was blocked.',
        'service-not-allowed': 'This browser does not allow speech recognition here.',
        network: 'Speech recognition could not reach the browser’s speech service (it needs internet in Chrome).',
        'audio-capture': 'No microphone was found.',
        'language-not-supported': 'This browser cannot recognise this language.'
      }[err] || 'Voice input stopped.';
      showNotice(why + ' You can still type, tap the big buttons, or try a case.');
    });
  }

  async function measureNoise() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
    let stream = null, ctx = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let sum = 0, n = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < 500) {
        await sleep(50);
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        sum += s / buf.length; n++;
      }
      return 20 * Math.log10(Math.max(Math.sqrt(sum / Math.max(n, 1)), 1e-8));
    } catch (e) {
      return null;
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close();
    }
  }

  async function checkNoise() {
    if (state.forcedNoisy) return setNoisy(true);
    const db = await measureNoise();
    if (db != null) setNoisy(db > -40);
  }

  // ---------------- The conversation ----------------
  async function converse() {
    const sid = newSession();
    state.stage = 'talking';
    state.followups = [];
    $('#restart').hidden = false;
    clearChoices(); hideLearn();
    try {
      await say(sid, state.appt ? tr('greet', { slot: label(state.appt) }) : tr('greetNone'));
      let fails = 0;
      for (;;) {
        const input = await getInput(sid, 'utterance');
        let outcome = null, said = '';
        if (input.tile) {
          said = 'Tapped: ' + tileText(input.tile);
          outcome = await fromTile(sid, input.tile);
        } else if (input.alts) {
          said = input.alts[0] ? input.alts[0].text : '';
          showHeard(input.alts);
          const other = routeAway(input.alts);
          if (other) { handOff(other, input); return; }  // "find a hospital" is not an appointment request
          const mem = F.memoryApply(input.alts, profile.memory, input.via);
          input.used = mem.used;
          const res = V.decide(mem.alts, { appt: state.appt, noisy: state.noisy });
          renderHow(res, input);
          if (res.decision === 'notunderstood') {
            fails++;
            if (fails === 1 && mentionsAppt(input.alts)) {
              // progressive clarification: simplest question first, then three choices
              await say(sid, F.ft(state.lang, 'aboutAppt'));
              const a = await askYesNo(sid);
              if (a.answer !== 'yes') { await say(sid, tr('notUnderstood')); continue; }
              await say(sid, F.ft(state.lang, 'whatToDo'));
              const tile = await askIntent(sid);
              said = (said ? said + ' · ' : '') + 'Chose: ' + tileText(tile);
              outcome = await fromTile(sid, tile);
            } else if (fails < 2) { await say(sid, tr('notUnderstood')); continue; }
            else {
              await say(sid, tr('tiles'));
              const tile = await askTiles(sid);
              said = (said ? said + ' · ' : '') + 'Tapped: ' + tileText(tile);
              outcome = await fromTile(sid, tile);
            }
          } else if (res.decision === 'ask') {
            outcome = await askBetween(sid, res, input.alts);
          } else if (res.decision === 'need') {
            outcome = await askDay(sid, res.readings[0].parsed, input.alts);
          } else {
            outcome = Object.assign({}, res.readings[0].outcome, { uncertain: res.decision === 'verify' });
          }
        } else continue;
        if (!outcome) continue;

        const result = await confirm(sid, outcome);
        if (result.status === 'again') { fails = 0; continue; }
        if (result.status === 'done') await finish(sid, said, result.outcome, result.confirms);
        break;
      }
      state.stage = 'done';
      setMic('done');
    } catch (e) {
      if (e !== ABORT) { console.error(e); setSay('Something went wrong. Tap Start over.'); }
    } finally {
      if (sid === sessionId) { script = null; clearChoices(); renderHelper(); }
    }
  }

  async function confirm(sid, o) {
    const v = vars(o);
    if (o.action === 'none') { await say(sid, tr('noAppt')); return { status: 'end' }; }
    if (o.action === 'same') { await say(sid, tr('same', v)); return { status: 'end' }; }
    if (o.noSlots) { await say(sid, tr('noSlots', v)); return { status: 'again' }; }

    const confirms = [];
    if (o.mismatch) {
      await say(sid, tr('mismatch', v));
      const a = await askYesNo(sid);
      if (a.answer !== 'yes') { await say(sid, tr('tryAgain')); return { status: 'again' }; }
      confirms.push(a);
      o = V.outcomeFor('cancel', null, state.appt);
    } else {
      let text = (o.uncertain ? tr('misheard') : '') + (o.fallback ? tr('closest', v) : '');
      const key = o.action === 'cancel' ? 'readCancel' : o.action === 'book' ? 'readBook' : o.fromBook ? 'readBookOver' : 'readMove';
      text += tr(key, v);
      await say(sid, text);
      const a = await askYesNo(sid);
      if (a.answer !== 'yes') { await say(sid, tr('tryAgain')); return { status: 'again' }; }
      confirms.push(a);
    }
    if (o.action === 'cancel') {
      await say(sid, tr('confirmCancel'));
      const a2 = await askYesNo(sid, true);
      if (a2.answer !== 'yes') { await say(sid, tr('tryAgain')); return { status: 'again' }; }
      confirms.push(a2);
    }
    return { status: 'done', outcome: o, confirms };
  }

  async function askYesNo(sid, danger) {
    let tries = 0;
    for (;;) {
      renderChoices([
        { label: tr('yes'), value: { yes: true }, tone: danger ? 'danger' : 'yes' },
        { label: tr('no'), value: { no: true }, tone: 'no' }
      ], 'yesno');
      const input = await getInput(sid, tries >= 2 ? 'tap' : 'yesno');
      if (input.yes || input.no) { clearChoices(); return { answer: input.yes ? 'yes' : 'no', via: 'tap' }; }
      if (!input.alts) continue;
      showHeard(input.alts);
      const r = V.yesNo(input.alts, { noisy: state.noisy });
      noteFollowup('Yes or no?', input.alts, r.answer, r.answer === 'unclear' && state.noisy ? 'A weak “yes” does not count in a noisy room.' : '');
      if (r.answer === 'yes' || r.answer === 'no') {
        clearChoices();
        const top = input.alts[0] || {};
        return { answer: r.answer, via: input.via, heard: top.text, conf: top.conf };
      }
      tries++;
      await say(sid, tr(r.answer === 'conflict' ? 'conflict' : 'yesNoRetry'));
    }
  }

  // Which task does this sentence belong to? Only used to leave the appointment flow.
  function routeAway(alts) {
    if (state.task !== 'appointment' || !alts || !alts[0]) return null;
    const c = F.classifyTask(alts[0].text);
    return c.task === 'message' || c.task === 'email' || c.task === 'search' ? c.task : null;
  }
  function mentionsAppt(alts) {
    const t = (alts && alts[0] && alts[0].text) || '';
    return F.classifyTask(t).task === 'appointment' || /appoint|अपॉइंट|അപ്പോയിന്റ്/i.test(t);
  }
  function handOff(task, input) {
    setTask(task);
    state.heard = ''; hideLearn();
    if (X() && X().run) X().run(task, input);
  }

  function pickIntent(alts) {
    for (const a of alts || []) {
      const p = V.interpret(a.text);
      if (p.intent) return p.intent === 'cancel' ? 'cancel' : p.intent === 'book' ? 'book' : 'change';
    }
    return null;
  }
  async function askIntent(sid) {
    let tries = 0;
    for (;;) {
      renderChoices([
        { label: tileText('change'), value: { tile: 'change' }, tone: 'pick', icon: '📅' },
        { label: tileText('cancel'), value: { tile: 'cancel' }, tone: 'danger', icon: '✖' },
        { label: tileText('book'), value: { tile: 'book' }, tone: 'pick', icon: '➕' }
      ], 'intent');
      const input = await getInput(sid, tries >= 2 ? 'tap' : 'choice');
      if (input.tile) { clearChoices(); return input.tile; }
      if (input.alts) {
        showHeard(input.alts);
        const it = pickIntent(input.alts);
        if (it) { clearChoices(); return it; }
      }
      tries++;
      await say(sid, tr('choiceRetry'));
    }
  }

  async function askBetween(sid, res, alts) {
    const opts = res.options;
    if (eff().clarify === 'yesno' && opts.length > 1) {
      // this person prefers one yes-or-no question at a time
      for (const o of opts) {
        await say(sid, F.ft(state.lang, 'didYouMean', { text: I.option(o.outcome, state.lang) }));
        const a = await askYesNo(sid, o.outcome.action === 'cancel');
        if (a.answer === 'yes') { offerLearn(alts, o.outcome); return o.outcome; }
      }
      await say(sid, tr('tryAgain'));
      return null;
    }
    await say(sid, tr('ask', { options: opts.map((o) => I.option(o.outcome, state.lang)).join(tr('or')) }));
    let tries = 0;
    for (;;) {
      renderChoices(opts.map((o, i) => ({
        label: cap(I.option(o.outcome, state.lang)), value: { pick: i },
        tone: o.outcome.action === 'cancel' ? 'danger' : 'pick', note: I.summary(o.outcome)
      })), 'ask');
      const input = await getInput(sid, tries >= 2 ? 'tap' : 'choice');
      let idx = -1;
      if (input.pick != null) idx = input.pick;
      else if (input.alts) {
        showHeard(input.alts);
        idx = V.pickChoice(input.alts, opts);
        noteFollowup('Which one?', input.alts, idx >= 0 ? I.summary(opts[idx].outcome) : 'unclear', '');
      }
      if (idx >= 0) { clearChoices(); offerLearn(alts, opts[idx].outcome); return opts[idx].outcome; }
      tries++;
      await say(sid, tr('choiceRetry'));
    }
  }

  function dayOptions() {
    const seen = new Set();
    return V.SLOTS.filter((s) => !seen.has(s.day) && seen.add(s.day));
  }

  async function askDay(sid, parsed, alts) {
    await say(sid, tr('needDay'));
    let tries = 0;
    for (;;) {
      renderChoices(dayOptions().map((s) => ({ label: I.slotLabel(s, state.lang), value: { day: s.day }, tone: 'pick' })), 'day');
      const input = await getInput(sid, tries >= 2 ? 'tap' : 'day');
      let day = input.day || null;
      if (!day && input.alts) {
        showHeard(input.alts);
        day = V.pickDay(input.alts);
        noteFollowup('Which day?', input.alts, day ? I.DAY.en[day] : 'unclear', '');
      }
      if (day) {
        clearChoices();
        if (alts) offerLearn(alts, { day });
        return parsed ? V.withDay(parsed, day, state.appt) : day;
      }
      tries++;
      await say(sid, tr('choiceRetry'));
    }
  }

  async function askTiles(sid) {
    $('#tiles').classList.add('is-focus');
    for (;;) {
      const input = await getInput(sid, 'tap');
      if (input.tile) { $('#tiles').classList.remove('is-focus'); return input.tile; }
    }
  }

  async function fromTile(sid, tile) {
    if (tile === 'cancel') return V.outcomeFor('cancel', null, state.appt);
    const day = await askDay(sid, null, null);
    return V.outcomeFor(tile === 'book' ? 'book' : 'reschedule', day, state.appt);
  }

  async function finish(sid, said, o, confirms) {
    const v = vars(o);
    if (o.action === 'cancel') state.appt = null;
    else if (o.to) state.appt = { day: o.to.day, time: o.to.time };
    renderAppt();
    await say(sid, tr(o.action === 'cancel' ? 'doneCancel' : o.action === 'book' ? 'doneBook' : 'doneMove', v));
    const how = confirms.map((c) => c.via === 'tap' ? 'tapped Yes'
      : `${c.via === 'typed' ? 'typed' : 'said'} “${c.heard}”${c.via !== 'typed' && c.conf != null ? ` (${Math.round(c.conf * 100)}%)` : ''}`);
    const source = confirms.some((c) => c.via === 'demo') ? ' · demo case' : '';
    pushReceipt({
      kind: 'appointment', said, understood: I.summary(o),
      confirmed: cap(how.join(', then ')) + source,
      at: new Date(), lang: state.lang, cancel: o.action === 'cancel'
    });
  }

  function pushReceipt(r) {
    state.receipts.unshift(Object.assign({ at: new Date(), lang: state.lang }, r));
    renderReceipt();
    selectTab('receipt');
  }

  // ---------------- Learning, only with consent ----------------
  // One card for every kind of memory: it says what will be remembered, and nothing is saved on "Not now".
  function offerMemory(entry, question, detail) {
    const box = $('#learn');
    box.hidden = false;
    box.innerHTML = `<p>${esc(question)}${detail ? `<small>${esc(detail)}</small>` : ''}</p>
      <div class="learn-row"><button type="button" class="btn" data-learn="yes">${esc(tr('learnYes'))}</button>
      <button type="button" class="btn btn-quiet" data-learn="no">${esc(tr('learnNo'))}</button></div>`;
    box.querySelector('[data-learn="yes"]').onclick = () => {
      const r = F.memoryAdd(profile, Object.assign({}, entry, { approved: true }));
      if (r.ok) { saveProfile(); syncWords(); renderWords(); }
      box.innerHTML = `<p>${r.ok ? `Saved. You can edit or delete it in Memory.` : esc(r.reason)}</p>`;
      setTimeout(hideLearn, 4000);
    };
    box.querySelector('[data-learn="no"]').onclick = hideLearn;
  }

  function offerLearn(alts, chosen) {
    const day = chosen.day || (chosen.to && chosen.to.day) || (chosen.slot && chosen.slot.day) || null;
    if (!day || !alts || !alts[0]) return;
    const unknown = V.interpret(alts[0].text).unknown;
    if (unknown.length !== 1) return;
    const word = unknown[0];
    offerMemory({ kind: 'word', key: word, value: day },
      tr('learnOffer', { word, meaning: I.DAY[state.lang][day] }), 'Stays on this device. You can delete it any time.');
  }
  function hideLearn() { const b = $('#learn'); b.hidden = true; b.innerHTML = ''; }

  // ---------------- Rendering ----------------
  function setSay(text) { state.say = text; const el = $('#say'); el.textContent = text; el.lang = state.lang; renderHelper(); }
  function showInterim(text) { const h = $('#heard'); h.hidden = false; h.innerHTML = `<span class="heard-label">Hearing</span> ${esc(text)}`; }
  function showHeard(alts) {
    const h = $('#heard');
    if (!alts || !alts.length) { h.hidden = false; h.innerHTML = '<span class="heard-label">Heard</span> nothing'; state.heard = ''; renderHelper(); return; }
    state.heard = alts[0].text;
    h.hidden = false;
    h.innerHTML = `<span class="heard-label">Heard</span> “${esc(alts[0].text)}”` +
      (alts.length > 1 ? ` <span class="heard-more">and ${alts.length - 1} other guess${alts.length > 2 ? 'es' : ''}</span>` : '');
    renderHelper();
  }

  function setMic(mode) {
    const mic = $('#mic');
    mic.classList.toggle('is-listening', mode === 'listening');
    const text = {
      listening: tr('listening'), demo: 'Playing a demo case', tap: 'Tap a button',
      waiting: canListen ? (state.voiceOn ? 'Waiting' : 'Tap the mic to talk, or tap or type') : 'Type or tap to answer',
      done: 'Done. Tap the mic to start again', idle: 'Tap to start'
    }[mode] || '';
    $('#micState').textContent = text;
  }

  function setNoisy(on) { state.noisy = !!on; $('#noise').hidden = !on; }

  function renderAppt() {
    $('#apptSlot').textContent = state.appt ? label(state.appt) : 'None booked';
    $('#apptSlot').lang = state.lang;
    $('#appt').classList.toggle('is-empty', !state.appt);
    renderHelper();
  }

  const TONE_ICON = { yes: '✔', no: '✖', danger: '⚠', pick: '👉' };
  // The person chooses how they are asked: buttons, large text, yes/no, or picture cards.
  function renderChoices(items, mode) {
    state.choices = items; state.choiceMode = mode;
    const style = eff().clarify;
    const box = $('#choices');
    box.className = 'choices is-' + mode + ' style-' + style;
    box.lang = state.lang;
    box.innerHTML = '';
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice tone-' + (it.tone || 'pick');
      if (style === 'cards') {
        b.innerHTML = `<span class="ic" aria-hidden="true">${esc(it.icon || TONE_ICON[it.tone || 'pick'])}</span><span>${esc(it.label)}</span>` +
          (it.note ? `<small>${esc(it.note)}</small>` : '');
      } else b.textContent = it.label;
      b.onclick = () => deliver(it.value);
      box.appendChild(b);
    });
    renderHelper();
  }
  function clearChoices() { state.choices = []; state.choiceMode = ''; const b = $('#choices'); b.innerHTML = ''; b.className = 'choices'; renderHelper(); }

  function tileText(tile) { return tr(tile === 'cancel' ? 'tileCancel' : tile === 'book' ? 'tileBook' : 'tileChange'); }

  // The tap buttons always match the task: appointment actions, people to write to, or things to find.
  const TILE_ICON = { cancel: '✖', change: '📅', book: '➕', teacher: '🧑‍🏫', doctor: '🩺', clinic: '🏥', family: '👪', manager: '💼', hospital: '🏥', pharmacy: '💊', lab: '🧪' };
  function tileDefs() {
    const rec = (k) => ({ key: k, label: F.recipientName(k, state.lang) });
    const top = (k) => ({ key: k, label: cap(F.topicName(k, state.lang)) });
    switch (state.task) {
      case 'message': return ['teacher', 'doctor', 'clinic', 'family'].map(rec);
      case 'email': return ['doctor', 'teacher', 'manager', 'clinic'].map(rec);
      case 'search': return ['hospital', 'pharmacy', 'clinic', 'lab'].map(top);
      case 'say': return [];
      default: return ['cancel', 'change', 'book'].map((k) => ({ key: k, label: tileText(k) }));
    }
  }
  function renderTiles() {
    const box = $('#tiles');
    box.hidden = state.task === 'say';
    box.innerHTML = '';
    tileDefs().forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.tile = d.key; b.lang = state.lang;
      b.innerHTML = `<span class="ic" aria-hidden="true">${TILE_ICON[d.key] || ''}</span> ${esc(d.label)}`;
      b.onclick = () => {
        const item = { tile: d.key };
        if (pending && (pending.kind === 'utterance' || pending.kind === 'tap')) deliver(item);
        else if (!pending && state.stage !== 'talking') queueOrDeliver(item);
      };
      box.appendChild(b);
    });
  }

  const DECISION = {
    proceed: ['Read back once, then act', 'is-proceed'],
    verify: ['Read back carefully', 'is-verify'],
    ask: ['Asked which one', 'is-ask'],
    need: ['Asked for the day', 'is-need'],
    notunderstood: ['Asked to say it again', 'is-retry']
  };

  function renderHow(res, input) {
    state.followups = [];
    const [title, cls] = DECISION[res.decision];
    const guesses = res.items.map((i) => {
      const o = i.parseable ? V.buildOutcome(i.p, state.appt) : null;
      return `<li><span class="g-text">“${esc(i.alt.text)}”</span><span class="g-num">${V.pct(i.w)}</span>
        <span class="g-read">${o ? esc(I.summary(o)) : 'no meaning found'}${i.p.learnedHit ? ' · uses a word you taught' : ''}</span></li>`;
    }).join('');
    const groups = res.readings.map((r) => `<li><span class="bar"><i style="width:${Math.round(r.p * 100)}%"></i></span>
        <span class="g-num">${V.pct(r.p)}</span><span>${esc(I.summary(r.outcome))}</span></li>`).join('');
    const used = (input.used || []).map((u) => `<li>“${esc(u.heard)}” → “${esc(u.meant)}”</li>`).join('');
    $('#how').innerHTML = `
      <div class="decision ${cls}"><strong>${title}</strong><p>${esc(res.reason)}</p></div>
      ${used ? `<h3>Used your saved corrections</h3><ul class="follow">${used}</ul>` : ''}
      <h3>What the recogniser heard <small>(${input.via === 'demo' ? 'demo case' : input.via})</small></h3>
      <ol class="guesses">${guesses || '<li>Nothing</li>'}</ol>
      ${groups ? `<h3>Grouped by what would happen</h3><ul class="groups">${groups}</ul>` : ''}
      <p class="rules">Asks when a second result has ${V.pct(V.RULES.askRunnerUp)} or more. Reads back with a warning below
        ${V.pct(res.noisy ? V.RULES.minTopNoisy : V.RULES.minTop)} certainty${res.noisy ? ' (noisy room)' : ''}. Needs ${V.pct(V.RULES.minParseable)} of the guesses to make sense.</p>
      <div id="followups"></div>`;
    state.how = true;
  }

  function noteFollowup(q, alts, answer, note) {
    state.followups.push({ q, heard: alts[0] ? alts[0].text : '', conf: alts[0] ? alts[0].conf : null, answer, note });
    const box = $('#followups');
    if (!box) return;
    box.innerHTML = '<h3>Follow-up answers</h3><ul class="follow">' + state.followups.map((f) =>
      `<li><span>${esc(f.q)}</span> “${esc(f.heard)}”${f.conf != null ? ` <span class="g-num">${V.pct(f.conf)}</span>` : ''} = <strong>${esc(f.answer)}</strong>${f.note ? `<em>${esc(f.note)}</em>` : ''}</li>`).join('') + '</ul>';
  }

  function renderReceipt() {
    const r = state.receipts[0];
    if (!r) return;
    const time = r.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const footer = r.footer || 'Sneha Clinic (sample data) · nothing changed until you said yes';
    $('#receipt').innerHTML = `
      <article class="slip ${r.cancel ? 'is-cancel' : ''}" aria-label="Meaning receipt">
        <header><span class="slip-title">Meaning receipt</span><span class="slip-time">${esc(time)}</span></header>
        <dl>
          <div><dt>You said</dt><dd lang="${esc(r.lang)}">“${esc(r.said)}”</dd></div>
          <div class="slip-key"><dt>It understood</dt><dd><mark>${esc(r.understood)}</mark></dd></div>
          ${r.detail ? `<div><dt>${esc(r.detailLabel || 'Details')}</dt><dd lang="${esc(r.lang)}">${esc(r.detail)}</dd></div>` : ''}
          <div><dt>You confirmed</dt><dd>${esc(r.confirmed)}</dd></div>
        </dl>
        <footer>${esc(footer)}</footer>
      </article>`;
    $('#history').innerHTML = state.receipts.slice(1).map((x) =>
      `<li><span>${esc(x.understood)}</span><small>${esc(x.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</small></li>`).join('');
  }

  function renderWords() { if (X() && X().renderMemory) X().renderMemory($('#words')); }

  function renderHelper() {
    const box = $('#helper');
    if (!box) return;
    const waiting = pending ? ({ utterance: 'Waiting for the patient to say what they need', yesno: 'Waiting for the patient to say yes or no',
      choice: 'Waiting for the patient to choose', day: 'Waiting for the patient to pick a day', tap: 'Waiting for the patient to tap' }[pending.kind]) : (state.stage === 'done' ? 'Finished' : 'Not started');
    box.innerHTML = `
      <p class="h-status">${esc(waiting)}</p>
      ${state.task === 'appointment' ? `<p class="h-line"><span>Appointment</span> ${esc(state.appt ? I.slotLabel(V.slotFor(state.appt.day, state.appt.time), 'en') : 'None booked')}</p>` : ''}
      ${state.draftText ? `<p class="h-line"><span>Draft, not sent until the patient confirms</span> <span lang="${esc(state.lang)}">${esc(state.draftText)}</span></p>` : ''}
      ${state.say ? `<p class="h-line"><span>Vaagartha said</span> <span lang="${esc(state.lang)}">${esc(state.say)}</span></p>` : ''}
      ${state.heard ? `<p class="h-line"><span>It heard</span> “${esc(state.heard)}”</p>` : ''}
      ${state.choices.length ? `<div class="h-choices">${state.choices.map((c) => `<button type="button" disabled lang="${esc(state.lang)}">${esc(c.label)}</button>`).join('')}</div>` : ''}
      <p class="h-note">Only the patient can confirm. A helper can read along and help them hear it again.</p>`;
  }

  let noticeTimer = null;
  function showNotice(text, sticky) {
    const n = $('#notice');
    n.hidden = false; n.textContent = text;
    clearTimeout(noticeTimer);
    if (!sticky) noticeTimer = setTimeout(() => { n.hidden = true; }, 9000);
  }

  function selectTab(name) {
    $$('.tabs [role="tab"]').forEach((t) => {
      const on = t.id === 't-' + name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $('#' + t.getAttribute('aria-controls')).hidden = !on;
    });
  }

  function renderCases() {
    const groups = [];
    CASES.forEach((c) => {
      const g = c.group || 'Digital: appointment';
      let grp = groups.find((x) => x.name === g);
      if (!grp) { grp = { name: g, list: [] }; groups.push(grp); }
      grp.list.push(c);
    });
    $('#cases').innerHTML = groups.map((g) => `<h3 class="case-group">${esc(g.name)}</h3><ol class="cases">${g.list.map((c) => `<li><button type="button" class="case" data-case="${esc(c.id)}">
      <span class="case-title">${esc(c.title)}</span><span class="case-shows">${esc(c.shows)}</span>
      <span class="case-lang">${c.lang === 'hi' ? 'Hindi' : c.lang === 'ml' ? 'Malayalam' : 'English'}${c.noisy ? ', noisy room' : ''}</span></button></li>`).join('')}</ol>`).join('');
    $$('#cases [data-case]').forEach((b) => { b.onclick = () => playCase(CASES.find((c) => c.id === b.dataset.case)); });
  }

  // persist = the person chose it (not a demo case), so it becomes their preferred language
  function setLang(lang, persist) {
    state.lang = lang;
    if (persist) { profile.lang = lang; saveProfile(); }
    $$('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    renderTiles(); renderAppt();
    if (X() && X().onLang) X().onLang();
    if (state.choices.length && state.choiceMode === 'yesno') renderChoices([
      { label: tr('yes'), value: { yes: true }, tone: state.choices[0].tone }, { label: tr('no'), value: { no: true }, tone: 'no' }], 'yesno');
  }

  // ---------------- Modes, tasks and context ----------------
  const IDLE = {
    appointment: 'Tap the microphone and say what you need. For example: “move my appointment to Tuesday afternoon”.',
    message: 'Say who it is for and what it should say. For example: “send my teacher a message that I will be late”.',
    email: 'Say who it is for and what it should say. For example: “write an email to Dr Nair saying I need to move my visit”.',
    search: 'Say what you want to find. For example: “find a nearby hospital”.',
    say: 'Say what you want to tell someone, or tap a saved phrase below. You choose how it is shown.'
  };
  const PLACEHOLDER = { appointment: 'e.g. kal dopahar ko badal do', message: 'e.g. send my teacher a message that I will be late', email: 'e.g. email Dr Nair that I need to move my visit',
    search: 'e.g. find a nearby hospital', say: 'e.g. I need help with my appointment' };

  function resetStage() {
    newSession();
    script = null; state.stage = 'idle'; state.heard = ''; state.say = IDLE[state.task]; state.draftText = '';
    state.forcedNoisy = false; setNoisy(false);
    clearChoices(); hideLearn();
    $('#say').textContent = IDLE[state.task];
    $('#heard').hidden = true; $('#restart').hidden = true;
    $('#tiles').classList.remove('is-focus');
    setMic('idle'); renderHelper();
  }

  function setTask(task) {
    state.task = task;
    $('#stage').dataset.task = task;
    $$('#taskbar [data-task]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.task === task)));
    $('#appt').hidden = task !== 'appointment';
    $('#draft').hidden = !(task === 'message' || task === 'email' || task === 'search');
    $('#person').hidden = task !== 'say';
    $('#phrases').hidden = task !== 'say';
    $('#typeInput').placeholder = PLACEHOLDER[task];
    renderTiles();
    if (X() && X().renderCard) X().renderCard();
    renderHelper();
  }

  function setMode(mode) {
    newSession(); script = null; state.tmp = null;
    state.mode = mode; document.body.dataset.mode = mode;
    $$('.mode-tabs [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    applyEffective(); renderCtx();
    if (mode === 'profile') { if (X() && X().renderProfile) X().renderProfile(); return; }
    setTask(mode === 'person' ? 'say' : (state.task === 'say' ? 'appointment' : state.task));
    resetStage();
  }

  function setContext(id) {
    profile.context = id; state.tmp = null; saveProfile();
    applyEffective(); renderCtx();
    if (X() && X().onContext) X().onContext();
    renderChoicesAgain();
  }
  function renderChoicesAgain() { if (state.choices.length) renderChoices(state.choices, state.choiceMode); }

  function renderCtx() {
    const box = $('#ctxBar');
    if (!box) return;
    const active = activeCtx();
    box.innerHTML = '';
    Object.entries(F.CONTEXTS).forEach(([id, c]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('aria-pressed', String(id === active));
      b.title = c.blurb; b.textContent = `${c.icon} ${c.label}`;
      b.onclick = () => setContext(id);
      box.appendChild(b);
    });
  }

  // ---------------- Demo cases and typed input ----------------
  function startFlow(first) {
    if (state.task === 'appointment') return converse();
    if (X()) return state.task === 'say' ? X().runPerson(first) : X().run(state.task, first);
  }

  function playCase(c) {
    const mode = c.task === 'say' ? 'person' : 'digital';
    setMode(mode);
    state.tmp = { ctx: c.ctx || null, style: c.style || null, present: c.present || null };
    setLang(c.lang);
    setTask(c.task || 'appointment');
    resetStage();
    state.appt = Object.assign({}, V.START_APPOINTMENT);
    renderAppt(); applyEffective(); renderCtx();
    state.forcedNoisy = !!c.noisy;
    setNoisy(!!c.noisy);
    script = { keep: true, items: c.turns.map((t) => (Array.isArray(t) ? { alts: t.slice(), via: 'demo' } : Object.assign({ via: 'demo' }, t))) };
    selectTab('how');
    startFlow();
  }

  function queueOrDeliver(item) {
    if (pending) return deliver(item);
    if (state.stage === 'talking') { script = { items: [item] }; return true; }
    script = { items: [item] };
    startFlow();
    return true;
  }

  // ---------------- Wiring ----------------
  function wire() {
    $$('.lang button').forEach((b) => { b.onclick = () => setLang(b.dataset.lang, true); });
    $('#sound').onchange = (e) => {
      const on = e.target.checked;
      const c = profile.contexts[profile.context];
      c.output = on ? (c.output === 'text' ? 'both' : c.output) : 'text';
      state.tmp = null; saveProfile(); applyEffective(); renderCtx();
      if (!on && 'speechSynthesis' in window) speechSynthesis.cancel();
    };

    $$('.mode-tabs [data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
    $$('#taskbar [data-task]').forEach((b) => { b.onclick = () => { setTask(b.dataset.task); resetStage(); }; });

    $('#mic').onclick = () => {
      if (!canListen) {
        showNotice(SR ? 'The microphone works only on localhost or HTTPS. You can type, tap the big buttons, or try a case.'
          : 'This browser has no speech recognition (Chrome or Edge do). You can type, tap the big buttons, or try a case.');
      }
      if (script && script.keep) { script = null; state.forcedNoisy = false; setNoisy(false); }
      if (state.tmp) { state.tmp = null; applyEffective(); renderCtx(); renderChoicesAgain(); } // live use: the person's own settings
      state.voiceOn = canListen;
      if (state.stage === 'talking' && pending) {
        if (canListen && !recog && pending.kind !== 'tap') startVoice(pending);
        return;
      }
      if (state.stage !== 'talking') startFlow();
    };
    $('#restart').onclick = () => { script = null; state.forcedNoisy = false; setNoisy(false); state.tmp = null; applyEffective(); renderCtx(); startFlow(); };

    $('#typeForm').onsubmit = (e) => {
      e.preventDefault();
      const input = $('#typeInput');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      if (script && script.keep && !script.items.length) script = null;
      queueOrDeliver({ alts: [{ text, conf: 1 }], via: 'typed' });
    };

    $$('.tabs [role="tab"]').forEach((t, i, all) => {
      t.onclick = () => selectTab(t.id.slice(2));
      t.onkeydown = (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        const next = all[(i + d + all.length) % all.length];
        selectTab(next.id.slice(2)); next.focus();
      };
    });

    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { if (X() && X().onVoices) X().onVoices(); };
  }

  // What extras.js needs from this file. extras.js loads after app.js and builds on it.
  const Core = {
    state, V, I, F, CASES, $, $$, esc, sleep, cap, tr, ABORT,
    ft: (k, v) => F.ft(state.lang, k, v),
    say, speak, getInput, deliver, newSession, guard, setMic, setSay, showHeard, showNotice,
    renderChoices, clearChoices, askYesNo, renderHow, renderHelper, renderReceipt, selectTab, pushReceipt,
    offerMemory, hideLearn, noteFollowup, renderCases, renderWords, renderCtx, renderTiles,
    eff, applyEffective, activeCtx,
    profile: () => profile,
    setProfile(p) { profile = p; saveProfile(); syncWords(); state.tmp = null; setLang(profile.lang); applyEffective(); renderCtx(); renderWords(); },
    saveProfile, syncWords,
    setMode, setTask, setLang, setContext, resetStage, startFlow, playCase,
    queue: queueOrDeliver, pendingKind: () => (pending ? pending.kind : null), current: () => sessionId
  };

  function init() {
    loadProfile();
    wire();
    document.body.dataset.mode = 'digital';
    applyEffective(); renderCtx();
    setLang(state.lang);
    setTask('appointment');
    renderAppt(); renderCases(); renderHelper();
    setMic('idle');
    if (!SR) showNotice('This browser has no speech recognition, so use typing, the big buttons, or a demo case. For voice, open in Chrome or Edge.', true);
    else if (!window.isSecureContext) showNotice('Voice needs localhost or HTTPS. Here you can type, tap, or try a demo case.', true);
    window.VaagCore = Core;
    window.__vaag = { state, playCase, cases: CASES, core: Core }; // handy for testing in the console
  }

  init();
})();
