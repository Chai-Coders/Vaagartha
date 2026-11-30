/*
 * Vaagartha extras: the parts of the product beyond the appointment flow.
 *
 *   run(task)          digital mode: message, email, search. Intent Guardian, progressive
 *                      clarification, sentence recovery, Action Confirmation Shield.
 *   runPerson()        person-to-person mode: confirm, then show or speak it.
 *   phrase grid, "show to someone" screen, expression and language choices.
 *   profile screens    basics, places (contexts), phrases, memory, passport.
 *
 * Built on the same conversation machinery as the appointment flow (VaagCore from app.js),
 * with the pure logic in features.js. The clinic is only the demo: nothing here is clinic-specific.
 */
(function () {
  'use strict';
  const C = window.VaagCore;
  if (!C) return;
  const { state, V, I, F, $, $$, esc, cap } = C;
  const P = () => C.profile();
  const L = () => state.lang;
  const ft = (k, v) => F.ft(state.lang, k, v);
  const pct = V.pct;

  let D = null;   // the digital draft being built (message, email, search)
  let O = null;   // the output being chosen: version, style, language (message, email, person)
  let PERSON = null;
  const SIM_NOTE = 'Demo: nothing is really sent. Nothing leaves this device.';

  // ======================================================================
  // Small helpers
  // ======================================================================
  const NEITHER = new Set(['none', 'neither', 'nahi', 'nahin', 'नहीं', 'नही', 'ഒന്നുമല്ല', 'അല്ല', 'no', 'nope']);
  const isNeither = (alts) => alts.some((a) => V.tokenize(a.text).some((t) => NEITHER.has(t))) || V.yesNo(alts).answer === 'no';

  // Pick one of several labelled options by tap, voice (any words from the option, or "second") or typing.
  // Returns an index, -2 for "none of these", or { typed } when the person typed their own words.
  async function chooseOne(sid, labels, opts) {
    opts = opts || {};
    let tries = 0;
    for (;;) {
      const items = labels.map((l, i) => ({ label: cap(l), value: { pick: i }, tone: 'pick', icon: opts.icons && opts.icons[i] }));
      if (opts.neither) items.push({ label: ft('neither'), value: { neither: true }, tone: 'no', icon: '↺' });
      C.renderChoices(items, 'ask');
      const input = await C.getInput(sid, tries >= 2 ? 'tap' : 'choice');
      if (input.pick != null) { C.clearChoices(); return input.pick; }
      if (input.neither) { C.clearChoices(); return -2; }
      if (input.alts) {
        C.showHeard(input.alts);
        if (opts.neither && isNeither(input.alts)) { C.clearChoices(); return -2; }
        const idx = F.pickByWords(input.alts, labels);
        if (idx >= 0) { C.clearChoices(); return idx; }
        if (input.via === 'typed' && opts.typedOk) { C.clearChoices(); return { typed: input.alts[0].text }; }
      }
      tries++;
      await C.say(sid, C.tr('choiceRetry'));
    }
  }

  function howPanel(banner, blocks) {
    $('#how').innerHTML = `<div class="decision ${banner[1]}"><strong>${esc(banner[0])}</strong><p>${esc(banner[2])}</p></div>${blocks.join('')}`;
  }
  const heardHTML = (alts, via) => `<h3>What the recogniser heard <small>(${via === 'demo' ? 'demo case' : via || 'voice'})</small></h3><ol class="guesses">${(alts || []).map((a) =>
    `<li><span class="g-text">“${esc(a.text)}”</span><span class="g-num">${pct(Number(a.conf) || 0)}</span>${a.memory ? '<span class="g-read">from your saved correction</span>' : ''}</li>`).join('') || '<li>Nothing</li>'}</ol>`;
  const groupsHTML = (title, seg) => !seg || !seg.groups || !seg.groups.length ? '' : `<h3>${esc(title)}</h3><ul class="groups">${seg.groups.map((g) =>
    `<li><span class="bar"><i style="width:${Math.round(g.p * 100)}%"></i></span><span class="g-num">${pct(g.p)}</span><span>“${esc(g.text)}”</span></li>`).join('')}</ul>`;
  const usedHTML = (used) => (used && used.length ? `<h3>Used your saved corrections</h3><ul class="follow">${used.map((u) => `<li>“${esc(u.heard)}” → “${esc(u.meant)}”</li>`).join('')}</ul>` : '');

  const hows = (outcome, via) => (via === 'tap' ? 'tapped Yes' : `${via === 'typed' ? 'typed' : 'said'} “${outcome.heard || 'yes'}”${via !== 'typed' && outcome.conf != null ? ` (${Math.round(outcome.conf * 100)}%)` : ''}`);

  // ======================================================================
  // Output choices: the person decides which version is them (Features 07, 10, 11)
  // ======================================================================
  function newOut(text, o) {
    o = o || {};
    return { original: text, phrase: o.phrase || null, version: o.version || 'original', style: 'plain', target: null, both: false,
      lang: F.langOfText(text, L()), ctx: o.ctx || C.eff().ctx };
  }
  function viewOf(out) {
    const v = F.versions(out.original, { lang: out.lang, ctx: out.ctx, phrase: out.phrase });
    const chosen = v[out.version] || v.original;
    const ex = F.express(chosen, out.style, v.lang);
    const res = { main: ex.text, alt: null, note: '', lang: v.lang, versions: v, rate: ex.rate, pitch: ex.pitch, translated: false };
    if (out.target && out.target !== v.lang) {
      const t = F.translate(chosen, out.target, F.allPhrases(P()));
      if (t.ok) {
        const tex = F.express(t.text, out.style, out.target);
        if (out.both) res.alt = { text: tex.text, lang: out.target };
        else { res.main = tex.text; res.lang = out.target; res.translated = true; }
      } else res.note = t.reason;
    }
    return res;
  }

  function outHTML(out) {
    const v = viewOf(out);
    const ver = (key, label, text, sub) => `<button type="button" class="version" data-ver="${key}" aria-pressed="${out.version === key}">
      <span class="version-l">${label}</span><span class="version-t" lang="${esc(v.versions.lang)}">${esc(text)}</span>${sub ? `<span class="version-sub">${esc(sub)}</span>` : ''}</button>`;
    const langs = [['', 'As I said'], ['en', 'English'], ['hi', 'हिंदी'], ['ml', 'മലയാളം']];
    return `
      <div class="row-l">Which one is you?</div>
      <div class="versions">
        ${ver('original', 'What I said', v.versions.original, 'Exactly my words, never rewritten')}
        ${ver('shorter', 'Shorter', v.versions.shorter, v.versions.shorterSame ? 'Already short' : 'Only words taken out')}
        ${ver('detailed', 'More detailed', v.versions.detailed, 'My words, with an opening and a closing added')}
      </div>
      <div class="row-l">How should it come across? You choose, it never guesses your feelings.</div>
      <div class="chips" role="group" aria-label="Style">${Object.entries(F.STYLES).map(([k, s]) =>
        `<button type="button" data-style="${k}" aria-pressed="${out.style === k}">${esc(s.label)}</button>`).join('')}</div>
      <div class="row-l">Language for the other person</div>
      <div class="chips" role="group" aria-label="Language">${langs.map(([k, l]) =>
        `<button type="button" data-target="${k}" aria-pressed="${(out.target || '') === k}"${k && k === v.versions.lang ? ' disabled' : ''}>${l}</button>`).join('')}
        <button type="button" data-both="1" aria-pressed="${out.both}">Show both</button></div>
      ${v.note ? `<p class="chips-note">${esc(v.note)}</p>` : (v.translated ? '<p class="chips-note">Translated from your original. Your original is kept.</p>' : '')}`;
  }
  function wireOut(root, rerender) {
    root.querySelectorAll('[data-ver]').forEach((b) => { b.onclick = () => { O.version = b.dataset.ver; rerender(); }; });
    root.querySelectorAll('[data-style]').forEach((b) => { b.onclick = () => { O.style = b.dataset.style; rerender(); }; });
    root.querySelectorAll('[data-target]').forEach((b) => { b.onclick = () => { O.target = b.dataset.target || null; rerender(); }; });
    root.querySelectorAll('[data-both]').forEach((b) => { b.onclick = () => { O.both = !O.both; rerender(); }; });
  }
  const bilingualHTML = (v) => `<div class="bilingual"><p lang="${esc(v.lang)}"><small>As you said it</small>${esc(v.main)}</p>${v.alt ? `<p lang="${esc(v.alt.lang)}"><small>${{ en: 'English', hi: 'हिंदी', ml: 'മലയാളം' }[v.alt.lang]}</small>${esc(v.alt.text)}</p>` : ''}</div>`;
  const speakView = (v) => C.speak(v.main, { lang: v.lang, force: true, rate: v.rate, pitch: v.pitch });

  // ======================================================================
  // The draft card (digital mode)
  // ======================================================================
  const STAGE_LABEL = { prepared: 'Prepared', shown: 'Shown to you', confirmed: 'You confirmed', 'confirmed-again': 'You confirmed again', done: 'Done', delivered: 'Delivered' };
  const TASK_TITLE = { message: 'Message', email: 'Email', search: 'Search' };

  function emptyDraft(task) {
    const t = { message: 'Your message will appear here. Nothing is sent until you confirm it.', email: 'Your email will appear here. Nothing is sent until you confirm it, twice.', search: 'What you ask for will appear here. Nothing runs until you confirm it.' }[task];
    const plan = F.shieldPlan(task, { careful: C.eff().careful });
    return `<div class="draft-head"><span class="draft-title">${TASK_TITLE[task]}</span></div><p class="draft-empty">${esc(t)}</p>
      <ol class="shield">${plan.stages.map((s) => `<li>${STAGE_LABEL[s] || s}</li>`).join('')}</ol>`;
  }

  function shieldHTML() {
    if (!D || !D.shield) return '';
    const done = D.task === 'search' ? 'Search run' : 'Sent';
    return `<ol class="shield" aria-label="What has happened so far">${D.shield.stages.map((s, i) => {
      const cls = i <= D.now ? 'is-done' : i === D.now + 1 ? 'is-now' : '';
      return `<li class="${cls}">${i <= D.now ? '✓ ' : ''}${s === 'done' ? done : STAGE_LABEL[s] || s}</li>`;
    }).join('')}</ol><p class="shield-note">${esc(SIM_NOTE)}</p>`;
  }

  function renderDraft() {
    const el = $('#draft');
    if (!el || state.task === 'appointment' || state.task === 'say') return;
    if (!D || D.task !== state.task) { el.innerHTML = emptyDraft(state.task); return; }
    const to = D.task === 'search' ? (D.topic ? F.topicLabel(D.topic, L()) : '') : (D.rec ? F.recipientLabel(D.rec, L()) : '');
    let body = '';
    if (D.task === 'search') {
      body = D.topic ? `<p class="draft-body" lang="${esc(L())}">${esc(F.topicLabel(D.topic, L()))}</p>` : '<p class="draft-empty">Waiting for what you want to find…</p>';
      if (D.results) {
        body += `<ul class="results">${D.results.map((r) => `<li><strong>${esc(r.name)}</strong><span>${esc(r.note)}</span></li>`).join('')}</ul>
          <p class="results-note">Sample results. This demo does not search the internet.</p>
          <a class="results-link" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(D.topic || 'hospital')}">Open a real map search</a>`;
      }
    } else if (D.stage === 'review' && O) {
      const v = viewOf(O);
      const full = F.assembleDraft({ task: D.task, recipient: D.rec, lang: v.lang, name: P().name, segments: [{ text: v.main }] }).full;
      body = `<p class="draft-body" lang="${esc(v.lang)}">${esc(full)}</p>${v.alt ? bilingualHTML(v) : ''}${D.sent ? '' : outHTML(O)}`;
    } else if (D.segs.length) {
      body = `<p class="draft-body" lang="${esc(L())}">${D.segs.map((s) => `<span class="seg is-${s.status}">${esc(s.text)}</span>`).join(' ')}</p>
        ${D.segs.length > 1 ? '<div class="seg-key"><span><i style="background:#DDEFE4"></i>Heard clearly or confirmed</span><span><i style="background:var(--turmeric-wash);outline:2px solid var(--turmeric)"></i>Asking about this one</span></div>' : ''}
        ${D.keptNote ? `<p class="kept-note">✓ ${esc(ft('kept'))}</p>` : ''}`;
    } else body = '<p class="draft-empty">Listening for what it should say…</p>';
    el.innerHTML = `<div class="draft-head"><span class="draft-title">${TASK_TITLE[D.task]}${D.sent ? ' · sent (demo)' : ''}</span>${to ? `<span class="draft-to">${D.task === 'search' ? 'Looking for' : 'To'}: ${esc(to)}</span>` : ''}</div>${body}${shieldHTML()}`;
    if (D.stage === 'review' && O && !D.sent) wireOut(el, () => { renderDraft(); if (state.sound) speakView(viewOf(O)); updateHelper(); });
  }
  const finalText = () => {
    if (!D || D.task === 'search') return '';
    const v = viewOf(O);
    return F.assembleDraft({ task: D.task, recipient: D.rec, lang: v.lang, name: P().name, segments: [{ text: v.main }] }).full;
  };
  function updateHelper() { state.draftText = D && D.stage === 'review' && O ? finalText() : (D && D.task === 'search' && D.topic ? F.topicLabel(D.topic, 'en') : ''); C.renderHelper(); }

  // ======================================================================
  // Progressive clarification for one sentence (Feature 04) and recovery (Feature 09)
  // ======================================================================
  async function retell(sid) {
    await C.say(sid, ft('sayThatPart'));
    const inp = await C.getInput(sid, 'utterance');
    if (!inp.alts) return null;
    C.showHeard(inp.alts);
    const mem = F.memoryApply(inp.alts, P().memory, inp.via);
    return F.assessSegment(mem.alts, { noisy: state.noisy });
  }

  async function clarifySegment(sid, seg) {
    const e = C.eff();
    const top = seg.groups[0].text;
    let cur = seg, level = F.startLevel(seg), retries = 0;
    for (let guard = 0; guard < 10; guard++) {
      const plan = F.clarifyPlan(level, cur, { cats: e.cats, lang: L(), phrases: F.allPhrases(P()) });
      if (plan.kind === 'yesno') {
        await C.say(sid, ft('didYouMean', { text: plan.candidate }));
        const a = await C.askYesNo(sid);
        if (a.answer === 'yes') return { text: plan.candidate, how: 'confirmed', top };
        const again = await retell(sid);
        if (again) { if (again.status === 'clear') return { text: again.best, how: 'retold', top }; cur = again; level = F.startLevel(again); retries++; if (retries >= 2) level = 2; } else level = 2;
        continue;
      }
      if (plan.kind === 'options') {
        await C.say(sid, ft('whichOne', { options: plan.options.map((o) => '“' + o + '”').join(ft('or')) }));
        const r = await chooseOne(sid, plan.options, { neither: true });
        if (typeof r === 'number' && r >= 0) return { text: plan.options[r], how: 'picked', top };
        const again = await retell(sid);
        if (again) { if (again.status === 'clear') return { text: again.best, how: 'retold', top }; cur = again; level = F.startLevel(again); retries++; if (retries >= 2) level = 2; } else level = 2;
        continue;
      }
      // picture cards: the last resort, still never asking the same thing again
      await C.say(sid, ft('pickCard'));
      const cards = plan.cards;
      const r = await chooseOne(sid, cards.map((p) => F.phraseText(p, L())), { icons: cards.map((p) => F.CATEGORIES[p.cat].icon), typedOk: true });
      if (r && r.typed) return { text: r.typed, how: 'typed', top };
      if (typeof r === 'number' && r >= 0) return { text: F.phraseText(cards[r], L()), how: 'card', top };
    }
    return { text: top, how: 'confirmed', top };
  }

  async function resolveSegments(sid, assessed) {
    const out = [];
    D.segs = assessed.map((s) => ({ text: s.best || '…', status: s.status === 'clear' ? 'confirmed' : 'pending' }));
    renderDraft();
    for (let i = 0; i < assessed.length; i++) {
      const s = assessed[i];
      if (s.status === 'empty') continue;
      if (s.status === 'clear') { out.push({ text: s.best, how: 'clear', top: s.best }); continue; }
      D.segs[i].status = 'asking';
      D.keptNote = D.segs.some((x) => x.status === 'confirmed');
      renderDraft();
      if (D.keptNote) await C.say(sid, ft('kept'));
      const r = await clarifySegment(sid, s);
      D.segs[i] = { text: r.text, status: 'confirmed' };
      out.push(r);
      renderDraft();
    }
    D.keptNote = false;
    D.segs = D.segs.filter((x) => x.text && x.text !== '…');
    renderDraft();
    return out;
  }

  // ======================================================================
  // Digital flow: message, email, search
  // ======================================================================
  const freshDraft = (task) => ({ task, rec: null, topic: null, segs: [], pendingSegs: null, bodyDone: false, keptNote: false, stage: 'collect',
    shield: null, now: -1, results: null, sent: false, corrections: [], said: '', confirms: [] });
  const haveAll = () => (D.task === 'search' ? !!D.topic : !!(D.rec && D.bodyDone));

  async function maybeResolve(sid) {
    if (D.rec && D.pendingSegs && !D.bodyDone) {
      const segs = D.pendingSegs; D.pendingSegs = null;
      const res = await resolveSegments(sid, segs);
      D.bodyDone = D.segs.length > 0;
      res.forEach((r) => { if (r.how !== 'clear' && r.how !== 'confirmed' && r.top !== r.text) { const d = F.diffToken(r.top, r.text); if (d) D.corrections.push(d); } });
    }
  }

  async function absorb(sid, input, expectBody) {
    const task = D.task;
    if (input.tile) {
      if (task === 'search') D.topic = input.tile; else D.rec = input.tile;
      renderDraft(); await maybeResolve(sid); return;
    }
    if (!input.alts) return;
    C.showHeard(input.alts);
    const mem = F.memoryApply(input.alts, P().memory, input.via);
    const a = F.assessUtterance(mem.alts, { noisy: state.noisy, task });
    D.said = D.said || (input.alts[0] ? input.alts[0].text : '');
    const blocks = [usedHTML(mem.used), heardHTML(mem.alts, input.via)];
    const notes = [];

    if (task === 'search') {
      if (!D.topic) {
        const t = a.topics;
        if (t.length > 1 && t[1].p >= V.RULES.askRunnerUp) {
          const cand = t.filter((x) => x.p >= V.RULES.askRunnerUp).slice(0, 3);
          const labels = cand.map((x) => F.topicName(x.value, L()));
          howPanel(['Asked what to look for', 'is-ask', `The guesses disagree about what you want to find (${cand.map((x) => pct(x.p)).join(' vs ')}), so it asks.`], blocks);
          await C.say(sid, ft('whichOne', { options: labels.join(ft('or')) }));
          const r = await chooseOne(sid, labels, { neither: true });
          if (typeof r === 'number' && r >= 0) D.topic = cand[r].value;
        } else if (t.length) {
          D.topic = t[0].value;
          howPanel(['Understood without a question', 'is-proceed', 'All the guesses point to the same thing to look for.'], blocks);
        } else howPanel(['Asked what to look for', 'is-need', 'Nothing to look for was found in what was said.'], blocks);
      }
      renderDraft(); updateHelper();
      return;
    }

    // message / email: who, then what
    let banner = ['Understood without a question', 'is-proceed', 'Every guess leads to the same person and the same words.'];
    if (!D.rec) {
      const r = a.recipients;
      if (r.length > 1 && r[1].p >= V.RULES.askRunnerUp) {
        const cand = r.filter((x) => x.p >= V.RULES.askRunnerUp).slice(0, 3);
        const labels = cand.map((x) => F.recipientLabel(x.value, L()));
        banner = ['Asked who it is for', 'is-ask', `The guesses disagree about the person (${cand.map((x) => pct(x.p)).join(' vs ')}). It never picks one silently.`];
        howPanel(banner, blocks);
        await C.say(sid, ft('whoFor', { options: labels.join(ft('or')) }));
        const k = await chooseOne(sid, labels, { neither: true });
        if (typeof k === 'number' && k >= 0) D.rec = cand[k].value;
      } else if (r.length) D.rec = r[0].value;
      renderDraft();
    }
    if (!D.bodyDone && !D.pendingSegs) {
      let segs = a.segments;
      if (!segs.length && expectBody) segs = F.alignSentences(mem.alts).map((s) => F.assessSegment(s, { noisy: state.noisy }));
      if (segs.length) {
        D.pendingSegs = segs;
        blocks.push(...segs.map((s, i) => groupsHTML(segs.length > 1 ? `Sentence ${i + 1}: ${s.status}` : `The message: ${s.status}`, s)));
        const unclear = segs.filter((s) => s.status === 'ambiguous' || s.status === 'weak').length;
        if (unclear) banner = [segs.length > 1 ? 'Asking only about the unclear sentence' : 'Asked to check the words', 'is-ask',
          segs.length > 1 ? `${segs.length - unclear} of ${segs.length} sentences were clear and are kept. Only ${unclear} needs a question.` : 'The guesses mean different things, so it checks before preparing the message.'];
      }
    }
    if (!D.rec && !banner[2].includes('person')) { notes.push('<p class="rules">Nobody to send it to was heard yet.</p>'); }
    howPanel(banner, blocks.concat(notes));
    await maybeResolve(sid);
    updateHelper();
  }

  async function reviewAndAct(sid) {
    const task = D.task, e = C.eff(), lang = L();
    let query = '';
    if (task === 'search') query = F.topicLabel(D.topic, lang);
    else {
      const body = D.segs.map((s) => s.text).join(' ');
      O = newOut(body, { phrase: F.findPhrase(body, F.allPhrases(P())), version: e.version, ctx: e.ctx });
    }
    D.stage = 'review';
    D.shield = F.shieldPlan(task, { careful: e.careful });
    D.now = 0;                       // prepared
    renderDraft(); updateHelper();
    const to = task === 'search' ? '' : F.recipientLabel(D.rec, lang);
    const line = task === 'search' ? ft('readSearch', { query }) : ft(task === 'email' ? 'readEmail' : 'readMessage', { to, text: viewOf(O).main });
    await C.say(sid, line);
    D.now = 1; renderDraft();        // shown to you

    for (let k = 0; k < D.shield.confirms; k++) {
      if (k === 1) await C.say(sid, ft('sendAgain'));
      const a = await C.askYesNo(sid, k === 1 || task === 'email');
      if (a.answer !== 'yes') { await C.say(sid, ft(task === 'search' ? 'notSearched' : 'notSent')); return false; }
      D.confirms.push(a); D.now++; renderDraft();
    }

    // only now does anything happen
    D.now = D.shield.stages.length - 1;
    const how = D.confirms.map((c) => hows(c, c.via));
    const confirmed = cap(how.join(', then ')) + (D.confirms.some((c) => c.via === 'demo') ? ' · demo case' : '');
    if (task === 'search') {
      D.results = F.SEARCH_RESULTS[D.topic] || [];
      renderDraft();
      await C.say(sid, ft('searchDone'));
      C.pushReceipt({ kind: 'search', said: D.said, understood: `Search for ${F.topicLabel(D.topic, 'en')}`, detail: D.results.map((r) => r.name).join(' · '), detailLabel: 'Sample results',
        confirmed, footer: 'Nothing was searched until you said yes. ' + SIM_NOTE });
    } else {
      const text = finalText();
      D.sent = true;
      renderDraft();
      await C.say(sid, ft(task === 'email' ? 'sentEmail' : 'sentMessage', { to }));
      C.pushReceipt({ kind: task, said: D.said, understood: `${cap(task)} to ${F.recipientLabel(D.rec, 'en')}`, detail: text, detailLabel: cap(task),
        confirmed, footer: `Nothing was sent until you confirmed${D.shield.confirms > 1 ? ' twice' : ''}. ${SIM_NOTE}` });
    }
    // the learning loop: a correction is only ever offered, never saved on its own
    const c = D.corrections[0];
    if (c) C.offerMemory({ kind: 'correction', key: c.heard, value: c.meant }, ft('learnCorr', c),
      'Next time, if it hears the first word it will also try the second. Stays on this device. You can edit or delete it in Memory.');
    return true;
  }

  async function run(task, first) {
    const sid = C.newSession();       // synchronous, so a hand-off from another flow ends that flow
    state.stage = 'talking'; state.draftText = '';
    $('#restart').hidden = false; C.clearChoices(); C.hideLearn();
    O = null; D = freshDraft(task);
    renderDraft();
    try {
      if (!first) await C.say(sid, ft(task === 'search' ? 'askSearch' : task === 'email' ? 'askEmail' : 'askMessage'));
      let input = first || null, expectBody = false;
      for (;;) {
        while (!haveAll()) {
          if (!input) input = await C.getInput(sid, 'utterance');
          await absorb(sid, input, expectBody);
          input = null;
          if (!haveAll()) {
            if (task === 'search') await C.say(sid, ft('askSearch'));
            else if (!D.rec) await C.say(sid, ft('whoIs'));
            else { await C.say(sid, ft('whatBody')); expectBody = true; }
          }
        }
        if (await reviewAndAct(sid)) break;
        D = freshDraft(task); O = null; renderDraft(); expectBody = false; input = null;
      }
      state.stage = 'done'; C.setMic('done');
    } catch (e) {
      if (e !== C.ABORT) { console.error(e); C.setSay('Something went wrong. Tap Start over.'); }
    } finally {
      if (sid === C.current()) { C.clearChoices(); C.renderHelper(); }
    }
  }

  // ======================================================================
  // Person to person (Feature 03, mode B)
  // ======================================================================
  function renderPerson() {
    const el = $('#person');
    if (!el || state.task !== 'say') return;
    if (!PERSON || !O) {
      el.innerHTML = `<div class="person-head"><span class="person-title">Message to show or speak</span></div>
        <p class="draft-empty">Say something, type it, or tap a saved phrase. You check it first, then choose how the other person gets it.</p>`;
      return;
    }
    const v = viewOf(O);
    const shown = PERSON.stage === 'shown';
    el.innerHTML = `<div class="person-head"><span class="person-title">${shown ? 'Ready for the other person' : 'Check your message'}</span>
        <span class="person-note">${esc(C.eff().label)} · ${esc(F.OUTPUTS[C.eff().output])}</span></div>
      <p class="draft-body" lang="${esc(v.lang)}" style="font-size:1.5rem;font-weight:700">${esc(v.main)}</p>
      ${v.alt ? bilingualHTML(v) : ''}
      ${shown ? outHTML(O) : ''}
      ${shown ? `<div class="out-actions"><button type="button" class="btn" id="pShow">Show in large text</button><button type="button" class="btn btn-quiet" id="pSpeak">Speak it</button></div>` : ''}`;
    if (shown) {
      wireOut(el, () => { renderPerson(); });
      $('#pShow').onclick = () => present(viewOf(O));
      $('#pSpeak').onclick = () => speakView(viewOf(O));
    }
  }

  function present(v) {
    $('#presentText').textContent = v.main; $('#presentText').lang = v.lang;
    $('#presentSub').textContent = v.alt ? v.alt.text : ''; $('#presentSub').lang = v.alt ? v.alt.lang : v.lang;
    $('#present').hidden = false;
    $('#presentClose').focus();
    $('#presentSpeak').onclick = () => speakView(v);
  }
  const closePresent = () => { $('#present').hidden = true; if (window.speechSynthesis) speechSynthesis.cancel(); };

  async function runPerson(first) {
    const sid = C.newSession();
    state.stage = 'talking'; state.draftText = '';
    $('#restart').hidden = false; C.clearChoices(); C.hideLearn();
    PERSON = { stage: 'collect' }; O = null;
    renderPerson(); renderPhrases();
    try {
      if (!first) await C.say(sid, ft('askSay'));
      for (;;) {
        const input = first || await C.getInput(sid, 'utterance');
        first = null;
        const all = F.allPhrases(P());
        let text = null, phrase = null, said = '', how = '', blocks = [];
        if (input.phrase) {
          phrase = all.find((p) => p.id === input.phrase);
          if (!phrase) continue;
          text = F.phraseText(phrase, L()); said = text; how = 'Chose a saved phrase';
          howPanel(['Saved phrase chosen', 'is-proceed', 'You picked your own wording. Nothing was guessed, so there is nothing to check.'], []);
        } else if (input.alts) {
          C.showHeard(input.alts);
          const mem = F.memoryApply(input.alts, P().memory, input.via);
          const seg = F.assessSegment(mem.alts, { noisy: state.noisy });
          said = input.alts[0] ? input.alts[0].text : '';
          blocks = [usedHTML(mem.used), heardHTML(mem.alts, input.via), groupsHTML('Grouped by meaning', seg)];
          if (seg.status === 'empty') { await C.say(sid, C.tr('notUnderstood')); continue; }
          if (seg.status === 'clear') {
            text = seg.best;
            howPanel(['Understood without a question', 'is-proceed', seg.groups.length === 1 && mem.alts.length > 1 ? `All ${mem.alts.length} guesses mean the same thing, so no question is needed.` : 'One clear reading.'], blocks);
          } else {
            howPanel([seg.status === 'ambiguous' ? 'Asked which one' : 'Asked to check', 'is-ask',
              seg.status === 'ambiguous' ? `The guesses mean different things (${seg.options.map((o) => pct(o.p)).join(' vs ')}). It will not show the wrong request to someone else.` : 'It heard one reading but is not sure, so it checks.'], blocks);
            const r = await clarifySegment(sid, seg);
            text = r.text;
            const d = r.top !== r.text && (r.how === 'picked' || r.how === 'retold') ? F.diffToken(r.top, r.text) : null;
            if (d) PERSON.correction = d;
          }
          const m = F.matchPhrases(text, all)[0];
          if (m && m.score >= 0.9) { phrase = m.phrase; text = F.phraseText(phrase, m.lang); }
        } else continue;

        O = newOut(text, { phrase, version: C.eff().version, ctx: C.eff().ctx });
        PERSON.stage = 'review'; renderPerson(); renderPhrases();
        let confirmedVia = null;
        if (!input.phrase) {
          await C.say(sid, ft('readSay', { text }));
          const a = await C.askYesNo(sid);
          if (a.answer !== 'yes') { await C.say(sid, ft('notSent')); O = null; PERSON.stage = 'collect'; renderPerson(); continue; }
          confirmedVia = a; how = cap(hows(a, a.via)) + (a.via === 'demo' ? ' · demo case' : '');
        }
        // delivered: text and/or speech, as this place and this person prefer
        const present0 = state.tmp && state.tmp.present;
        if (present0) { O.target = present0.target || null; O.both = present0.translate === 'both'; }
        PERSON.stage = 'shown'; renderPerson();
        const e = C.eff();
        await C.say(sid, ft('shown'));
        if (e.output !== 'text') await speakView(viewOf(O));
        const v = viewOf(O);
        C.pushReceipt({ kind: 'say', said: said || text, understood: 'Show to someone: ' + F.versions(text, { lang: L() }).original, detail: v.main + (v.alt ? ' / ' + v.alt.text : ''), detailLabel: 'Shown as',
          confirmed: how || 'You chose it', footer: 'Nothing is sent anywhere. It is shown or spoken only when you choose.' });
        if (PERSON.correction) C.offerMemory({ kind: 'correction', key: PERSON.correction.heard, value: PERSON.correction.meant }, ft('learnCorr', PERSON.correction),
          'Stays on this device. You can edit or delete it in Memory.');
        break;
      }
      state.stage = 'done'; C.setMic('done');
    } catch (e) {
      if (e !== C.ABORT) { console.error(e); C.setSay('Something went wrong. Tap Start over.'); }
    } finally {
      if (sid === C.current()) { C.clearChoices(); C.renderHelper(); }
    }
  }

  // ======================================================================
  // Phrase universe grid (Feature 06)
  // ======================================================================
  let phraseCat = null;
  function renderPhrases() {
    const el = $('#phrases');
    if (!el || state.task !== 'say') return;
    const e = C.eff();
    const order = e.cats.concat(Object.keys(F.CATEGORIES).filter((c) => !e.cats.includes(c)));
    if (!phraseCat || !order.includes(phraseCat)) phraseCat = order[0];
    const list = F.allPhrases(P()).filter((p) => p.cat === phraseCat && F.phraseText(p, L()));
    el.innerHTML = `<h3>Saved phrases <small style="font-weight:400;color:var(--mute)">· ${esc(e.label)} first</small></h3>
      <div class="cat-tabs" role="group" aria-label="Phrase categories">${order.map((c) => `<button type="button" data-cat="${c}" aria-pressed="${c === phraseCat}">${F.CATEGORIES[c].icon} ${F.CATEGORIES[c].label}</button>`).join('')}</div>
      <div class="phrase-grid">${list.map((p) => `<button type="button" class="phrase${p.custom ? ' is-mine' : ''}" data-phrase="${esc(p.id)}" lang="${esc(L())}">${esc(F.phraseText(p, L()))}</button>`).join('') || '<p class="empty">No phrases in this group yet. Add your own in My profile.</p>'}</div>`;
    el.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { phraseCat = b.dataset.cat; renderPhrases(); }; });
    el.querySelectorAll('[data-phrase]').forEach((b) => {
      b.onclick = () => {
        const item = { phrase: b.dataset.phrase };
        const k = C.pendingKind();
        if (k === 'utterance') C.deliver(item);
        else if (!k && state.stage !== 'talking') C.queue(item);
      };
    });
  }

  function renderCard() {
    renderDraft(); renderPerson(); renderPhrases();
  }

  // ======================================================================
  // Memory (Features 05 and the learning loop). Editable, approved, local.
  // ======================================================================
  const KIND_LABEL = { word: 'Word', correction: 'Correction', pronunciation: 'Pronunciation', preference: 'Preference' };
  const PREF_LABEL = { 'short-messages': 'Prefer short messages', 'visual-clarification': 'Prefer visual clarification', 'preserve-language': 'Keep my language as I said it',
    'public-output': 'In public places, deliver as', 'home-output': 'At home, deliver as' };
  let editing = null, memKind = 'correction';

  function memLine(m) {
    if (m.kind === 'word') return `<span class="mem-key">${esc(m.key)}</span> means <strong>${esc(I.DAY.en[m.value] || m.value)}</strong>`;
    if (m.kind === 'preference') return `<span class="mem-key">${esc(PREF_LABEL[m.key] || m.key)}</span>: <strong>${esc(m.value)}</strong>`;
    return `When it hears <span class="mem-key">“${esc(m.key)}”</span> I mean <strong>“${esc(m.value)}”</strong>`;
  }

  function renderMemory(el, opts) {
    if (!el) return;
    const p = P();
    const items = p.memory.slice().sort((a, b) => b.at - a.at);
    const rows = items.map((m) => {
      if (editing === m.id) {
        const valField = m.kind === 'preference'
          ? `<select data-f="value">${F.PREF_KEYS[m.key].map((v) => `<option${v === m.value ? ' selected' : ''}>${v}</option>`).join('')}</select>`
          : m.kind === 'word' ? `<select data-f="value">${V.DAYS.map((d) => `<option value="${d}"${d === m.value ? ' selected' : ''}>${I.DAY.en[d]}</option>`).join('')}</select>`
            : `<input data-f="value" type="text" value="${esc(m.value)}" aria-label="What it should mean">`;
        return `<li><div class="mem-row"><span class="mem-kind">${KIND_LABEL[m.kind]}</span>${m.kind === 'preference' ? `<span class="mem-key">${esc(PREF_LABEL[m.key] || m.key)}</span>` : `<input data-f="key" type="text" value="${esc(m.key)}" aria-label="What it hears">`}</div>
          <div class="mem-edit">${valField}<button type="button" class="btn" data-save="${esc(m.id)}">Save</button><button type="button" class="btn btn-quiet" data-cancel="1">Cancel</button></div></li>`;
      }
      return `<li><div class="mem-row"><span class="mem-kind">${KIND_LABEL[m.kind]}</span><span>${memLine(m)}</span>
        <span class="mem-actions"><button type="button" class="link" data-edit="${esc(m.id)}">Edit</button><button type="button" class="link" data-del="${esc(m.id)}">Delete</button></span></div></li>`;
    }).join('');

    const prefKeys = Object.keys(F.PREF_KEYS);
    const addFields = memKind === 'preference'
      ? `<select data-n="key">${prefKeys.map((k) => `<option value="${k}">${esc(PREF_LABEL[k])}</option>`).join('')}</select><select data-n="value" data-role="prefval"></select>`
      : memKind === 'word'
        ? `<input data-n="key" type="text" placeholder="a word it does not know, e.g. chowa" aria-label="Word"><select data-n="value">${V.DAYS.map((d) => `<option value="${d}">${I.DAY.en[d]}</option>`).join('')}</select>`
        : `<input data-n="key" type="text" placeholder="${memKind === 'pronunciation' ? 'how it hears me' : 'what it wrongly hears'}" aria-label="What it hears"><input data-n="value" type="text" placeholder="what I mean" aria-label="What I mean">`;

    el.innerHTML = `${items.length ? `<ul class="mem-list">${rows}</ul>` : '<p class="empty">Nothing yet. After you correct it, it will ask if you want it remembered. Nothing is saved without your yes.</p>'}
      <div class="mem-add"><div class="mem-add-row"><select data-role="kind" aria-label="What to add">${Object.keys(KIND_LABEL).map((k) => `<option value="${k}"${k === memKind ? ' selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select>${addFields}<button type="button" class="btn" data-role="add">Add</button></div>
        <p class="mem-tip" data-role="msg">Vaagartha never records guesses about your feelings, intentions or health. Only what you add or approve is kept.</p>
        ${items.length ? '<button type="button" class="link" data-role="clear">Forget everything</button>' : ''}</div>`;

    const sel = el.querySelector('[data-role="prefval"]');
    const fillPref = () => { const k = el.querySelector('[data-n="key"]').value; sel.innerHTML = F.PREF_KEYS[k].map((v) => `<option>${v}</option>`).join(''); };
    if (sel) { fillPref(); el.querySelector('[data-n="key"]').onchange = fillPref; }
    el.querySelector('[data-role="kind"]').onchange = (ev) => { memKind = ev.target.value; renderMemory(el, opts); };
    el.querySelector('[data-role="add"]').onclick = () => {
      const key = el.querySelector('[data-n="key"]').value, value = el.querySelector('[data-n="value"]').value;
      const r = F.memoryAdd(P(), { kind: memKind, key, value, approved: true });
      if (!r.ok) { el.querySelector('[data-role="msg"]').textContent = r.reason; return; }
      C.saveProfile(); C.syncWords(); renderMemory(el, opts); C.renderWords();
    };
    el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { editing = b.dataset.edit; renderMemory(el, opts); }; });
    el.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => { editing = null; renderMemory(el, opts); }; });
    el.querySelectorAll('[data-save]').forEach((b) => {
      b.onclick = () => {
        const li = b.closest('li');
        const patch = { value: li.querySelector('[data-f="value"]').value };
        const k = li.querySelector('[data-f="key"]'); if (k) patch.key = k.value;
        const r = F.memoryUpdate(P(), b.dataset.save, patch);
        if (r.ok) { editing = null; C.saveProfile(); C.syncWords(); }
        renderMemory(el, opts); C.renderWords();
      };
    });
    el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { F.memoryRemove(P(), b.dataset.del); C.saveProfile(); C.syncWords(); renderMemory(el, opts); C.renderWords(); }; });
    const clr = el.querySelector('[data-role="clear"]');
    if (clr) clr.onclick = () => {
      if (clr.dataset.sure) { P().memory = []; C.saveProfile(); C.syncWords(); renderMemory(el, opts); C.renderWords(); }
      else { clr.dataset.sure = '1'; clr.textContent = 'Tap again to forget everything. This cannot be undone.'; }
    };
  }

  // ======================================================================
  // Profile screens
  // ======================================================================
  const TABS = [['basics', 'Me'], ['places', 'Places'], ['phrases', 'Phrases'], ['memory', 'Memory'], ['passport', 'Passport']];
  let ptab = 'basics';

  function renderProfile() {
    const tabs = $('#profileTabs');
    tabs.innerHTML = TABS.map(([id, label]) => `<button type="button" role="tab" id="pt-${id}" aria-selected="${id === ptab}">${label}</button>`).join('');
    tabs.querySelectorAll('button').forEach((b) => { b.onclick = () => { ptab = b.id.slice(3); renderProfile(); }; });
    const body = $('#profileBody');
    ({ basics: basicsPanel, places: placesPanel, phrases: phrasesPanel, memory: memoryPanel, passport: passportPanel })[ptab](body);
  }

  const bindText = (el, sel, fn) => { const n = el.querySelector(sel); if (n) n.oninput = () => fn(n.value); };

  function basicsPanel(el) {
    const p = P();
    const voices = window.speechSynthesis ? speechSynthesis.getVoices().filter((v) => /^(en|hi|ml)/i.test(v.lang || '')) : [];
    el.innerHTML = `<h2>Me</h2><p class="lead">Your profile follows you across everything in Vaagartha. It stays on this device unless you choose to share it from Passport.</p>
      <div class="field"><label for="pName">My name (optional)</label><input id="pName" type="text" value="${esc(p.name)}" maxlength="60"><small>Used only to sign emails. Never shared unless you include it yourself.</small></div>
      <div class="field"><span class="lbl">My language</span></div>
      <div class="opt-grid">${[['en', 'English', 'Spoken and shown in English'], ['hi', 'हिंदी', 'Hindi'], ['ml', 'മലയാളം', 'Malayalam']].map(([k, a, b]) => `<button type="button" class="opt" data-lang="${k}" aria-pressed="${p.lang === k}"><strong lang="${k}">${a}</strong><small>${b}</small></button>`).join('')}</div>
      <p class="mem-tip">Mixing languages is fine. Your words are kept as you say them, and translated only when you ask.</p>
      <div class="field"><label for="pVoice">Voice for spoken replies</label>
        <select id="pVoice"><option value="">Automatic (best match for the language)</option>${voices.map((v) => `<option value="${esc(v.voiceURI)}"${v.voiceURI === p.voiceURI ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select>
        <small>${voices.length ? 'A chosen voice is used whenever it can speak the language. It is a synthetic voice, not a copy of yours.' : 'This browser has no voices to choose from, so replies will be shown as text.'}</small></div>
      <div class="field"><label for="pRate">Speaking speed: <span id="pRateV">${p.rate.toFixed(2)}</span></label><input id="pRate" type="range" min="0.6" max="1.4" step="0.05" value="${p.rate}"></div>
      <div class="btn-row"><button type="button" class="btn" id="pTest">Hear a sample</button></div>`;
    el.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { C.setLang(b.dataset.lang, true); basicsPanel(el); }; });
    bindText(el, '#pName', (v) => { p.name = v.slice(0, 60); C.saveProfile(); });
    el.querySelector('#pVoice').onchange = (ev) => { p.voiceURI = ev.target.value; C.saveProfile(); };
    el.querySelector('#pRate').oninput = (ev) => { p.rate = Number(ev.target.value); el.querySelector('#pRateV').textContent = p.rate.toFixed(2); C.saveProfile(); };
    el.querySelector('#pTest').onclick = () => C.speak({ en: 'This is how I will sound.', hi: 'मैं ऐसी सुनाई दूँगा।', ml: 'ഞാൻ ഇങ്ങനെയായിരിക്കും സംസാരിക്കുക.' }[L()], { force: true });
  }

  function placesPanel(el) {
    const p = P();
    el.innerHTML = `<h2>Places</h2><p class="lead">The same you, set up differently for different places. Pick where you are from the bar at the top of the page, and these settings follow.</p>
      <div class="ctx-cards">${Object.entries(F.CONTEXTS).map(([id, c]) => {
        const s = p.contexts[id];
        return `<div class="ctx-card${p.context === id ? ' is-active' : ''}"><h3>${c.icon} ${c.label}</h3><p>${c.blurb}</p>
          <label>How I get messages<select data-c="${id}" data-k="output">${Object.entries(F.OUTPUTS).map(([k, v]) => `<option value="${k}"${s.output === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>How I am asked to clarify<select data-c="${id}" data-k="clarify">${Object.entries(F.CLARIFY_STYLES).map(([k, v]) => `<option value="${k}"${s.clarify === k ? ' selected' : ''}>${v.label}: ${v.blurb}</option>`).join('')}</select></label>
          <label class="check" style="font-weight:400"><input type="checkbox" data-c="${id}" data-k="careful"${s.careful ? ' checked' : ''}><span>Extra careful: messages need a second yes<small>Emails always do.</small></span></label>
          <button type="button" class="btn${p.context === id ? '' : ' btn-quiet'}" data-use="${id}">${p.context === id ? 'In use now' : 'Use this place'}</button></div>`;
      }).join('')}</div>`;
    el.querySelectorAll('select[data-c]').forEach((s) => { s.onchange = () => { p.contexts[s.dataset.c][s.dataset.k] = s.value; C.saveProfile(); C.applyEffective(); }; });
    el.querySelectorAll('input[data-c]').forEach((s) => { s.onchange = () => { p.contexts[s.dataset.c][s.dataset.k] = s.checked; C.saveProfile(); }; });
    el.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => { C.setContext(b.dataset.use); placesPanel(el); }; });
  }

  function phrasesPanel(el) {
    const p = P();
    const hidden = new Set(p.hidden);
    el.innerHTML = `<h2>Phrases</h2><p class="lead">Your phrase library. Keep, hide or add your own, in any of the three languages. Your own wording is always shown exactly as you wrote it.</p>
      ${Object.entries(F.CATEGORIES).map(([cat, c]) => {
        const list = F.PHRASES.filter((x) => x.cat === cat).concat(p.phrases.filter((x) => x.cat === cat));
        return `<div class="pcat"><h3>${c.icon} ${c.label}</h3><ul class="plist">${list.map((x) => `<li><span class="pt">${esc(x.en || x.hi || x.ml)}<small lang="hi">${esc(x.hi || '')}</small><small lang="ml">${esc(x.ml || '')}</small></span>
          ${x.custom ? '<span class="tag">Mine</span>' : ''}
          ${x.custom ? `<button type="button" class="link" data-rm="${esc(x.id)}">Delete</button>` : `<button type="button" class="link" data-hide="${esc(x.id)}">${hidden.has(x.id) ? 'Show again' : 'Hide'}</button>`}</li>`).join('')}</ul></div>`;
      }).join('')}
      <form class="pform" id="phForm"><strong>Add my own phrase</strong>
        <select id="phCat" aria-label="Category">${Object.entries(F.CATEGORIES).map(([k, c]) => `<option value="${k}">${c.icon} ${c.label}</option>`).join('')}</select>
        <input id="phEn" type="text" placeholder="In English" aria-label="English" maxlength="300">
        <input id="phHi" type="text" lang="hi" placeholder="हिंदी में (optional)" aria-label="Hindi" maxlength="300">
        <input id="phMl" type="text" lang="ml" placeholder="മലയാളത്തിൽ (optional)" aria-label="Malayalam" maxlength="300">
        <p class="mem-tip" id="phMsg">Add at least one language. Translations you add are used for the other person's screen.</p>
        <button class="btn" type="submit">Add phrase</button></form>`;
    el.querySelectorAll('[data-hide]').forEach((b) => { b.onclick = () => { const id = b.dataset.hide; p.hidden = hidden.has(id) ? p.hidden.filter((x) => x !== id) : p.hidden.concat(id); C.saveProfile(); phrasesPanel(el); }; });
    el.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { p.phrases = p.phrases.filter((x) => x.id !== b.dataset.rm); C.saveProfile(); phrasesPanel(el); }; });
    el.querySelector('#phForm').onsubmit = (ev) => {
      ev.preventDefault();
      const en = el.querySelector('#phEn').value.trim(), hi = el.querySelector('#phHi').value.trim(), ml = el.querySelector('#phMl').value.trim();
      if (!en && !hi && !ml) { el.querySelector('#phMsg').textContent = 'Please type the phrase in at least one language.'; return; }
      p.phrases.push({ id: 'mine-' + Date.now().toString(36), cat: el.querySelector('#phCat').value, en, hi, ml, custom: true });
      C.saveProfile(); phrasesPanel(el);
    };
  }

  function memoryPanel(el) {
    el.innerHTML = `<h2>Memory</h2><p class="lead">What Vaagartha has learned about how you communicate. It only learns from corrections you approve, and you can change or delete any of it.</p><div id="memHost"></div>`;
    renderMemory(el.querySelector('#memHost'), { full: true });
  }

  function passportPanel(el) {
    const p = P();
    let target = 'messaging';
    const draw = () => {
      const pass = F.passportFor(p, target);
      el.querySelector('#ppPreview').textContent = pass ? JSON.stringify(pass, null, 2) : `Nothing is produced for ${F.TARGETS[target]}. You have not allowed it, so it cannot be exported.`;
      el.querySelector('#ppActions').hidden = !pass;
    };
    el.innerHTML = `<h2>Passport</h2><p class="lead">Carry your communication preferences to other places, so you do not have to set everything up again. It is a file you hold, shared only where and how you allow.</p>
      <h3>Where may my profile be used?</h3>
      ${Object.entries(F.TARGETS).map(([k, v]) => `<label class="check"><input type="checkbox" data-t="${k}"${p.consents[k] ? ' checked' : ''}${k === 'app' ? ' disabled' : ''}><span>${v}${k === 'app' ? '<small>Always on. This is your own device.</small>' : ''}</span></label>`).join('')}
      <h3>What is included?</h3>
      ${Object.entries(F.SHARE_SECTIONS).map(([k, v]) => `<label class="check"><input type="checkbox" data-s="${k}"${p.share[k] ? ' checked' : ''}><span>${v}</span></label>`).join('')}
      <h3>Preview: what a service would receive</h3>
      <div class="field"><label for="ppFor">Preview for</label><select id="ppFor">${Object.entries(F.TARGETS).filter(([k]) => k !== 'app').map(([k, v]) => `<option value="${k}"${k === target ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <pre class="json" id="ppPreview"></pre>
      <div class="btn-row" id="ppActions"><button type="button" class="btn" id="ppDl">Download my passport</button><button type="button" class="btn btn-quiet" id="ppCopy">Copy</button></div>
      <h3>Bring a passport in</h3>
      <div class="field"><label for="ppIn">Paste a passport, or choose a file</label><textarea id="ppIn" placeholder='{"schema":"vaagartha.passport", ...}'></textarea>
        <input id="ppFile" type="file" accept="application/json,.json" aria-label="Passport file"></div>
      <div class="btn-row"><button type="button" class="btn" id="ppMerge">Add to my profile</button><button type="button" class="btn btn-quiet" id="ppReplace">Replace my profile</button></div>
      <div class="status" id="ppStatus" hidden></div>
      <div class="privacy"><strong>How your privacy is protected</strong><ul>
        <li>Nothing is shared automatically. A service gets a passport only if you tick it above and hand it over yourself.</li>
        <li>Passports never include your receipts, history, or anything it guessed. Only what you approved.</li>
        <li>An imported passport is checked first. Anything not approved, or any guess about feelings, intentions or health, is left out.</li>
        <li>Importing never changes who is allowed to receive your profile.</li></ul></div>`;
    el.querySelectorAll('[data-t]').forEach((b) => { b.onchange = () => { p.consents[b.dataset.t] = b.checked; C.saveProfile(); draw(); }; });
    el.querySelectorAll('[data-s]').forEach((b) => { b.onchange = () => { p.share[b.dataset.s] = b.checked; C.saveProfile(); draw(); }; });
    el.querySelector('#ppFor').onchange = (ev) => { target = ev.target.value; draw(); };
    el.querySelector('#ppDl').onclick = () => {
      const pass = F.passportFor(p, target); if (!pass) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(pass, null, 2)], { type: 'application/json' }));
      a.download = `vaagartha-passport-${target}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    el.querySelector('#ppCopy').onclick = async () => {
      const pass = F.passportFor(p, target); if (!pass) return;
      try { await navigator.clipboard.writeText(JSON.stringify(pass, null, 2)); status('Copied.'); } catch (e) { status('Copying was blocked. Select the text above and copy it.', true); }
    };
    const status = (t, bad) => { const s = el.querySelector('#ppStatus'); s.hidden = false; s.className = 'status' + (bad ? ' is-bad' : ''); s.textContent = t; };
    el.querySelector('#ppFile').onchange = (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      if (f.size > 500000) return status('That file is too large to be a passport.', true);
      const r = new FileReader(); r.onload = () => { el.querySelector('#ppIn').value = String(r.result); }; r.readAsText(f);
    };
    const doImport = (mode) => {
      const res = F.importPassport(el.querySelector('#ppIn').value, P(), mode);
      if (!res.ok) return status(res.reason, true);
      C.setProfile(res.profile);
      status(`Done. Added ${res.report.added} item${res.report.added === 1 ? '' : 's'}, left out ${res.report.skipped} that were already there or not allowed.`);
      setTimeout(() => passportPanel(el), 1500);
    };
    el.querySelector('#ppMerge').onclick = () => doImport('merge');
    el.querySelector('#ppReplace').onclick = () => { if (window.confirm('Replace your profile with this passport? Your current words and phrases will be removed.')) doImport('replace'); };
    draw();
  }

  // ======================================================================
  // Hooks the core calls
  // ======================================================================
  const API = {
    run, runPerson, renderCard, renderMemory, renderProfile,
    onLang() { renderPhrases(); if (D) renderDraft(); },
    onContext() { renderPhrases(); renderDraft(); renderPerson(); if ($('#profileView') && !$('#profileView').hidden && ptab === 'places') renderProfile(); },
    onVoices() { if (state.mode === 'profile' && ptab === 'basics') renderProfile(); }
  };
  window.VaagExtras = API;

  // "Show to someone" screen
  $('#presentClose').onclick = closePresent;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#present').hidden) closePresent(); });

  // The core rendered before this file loaded: bring the new pieces up now.
  C.renderWords();
  C.setTask(state.task);
})();
