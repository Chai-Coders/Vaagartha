// Run with: node test/features.test.js   (no dependencies)
'use strict';
const assert = require('assert');
const F = require('../web/features.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
const say = (text, conf) => ({ text, conf });

console.log('Vaagartha feature tests');

// ---------- Profile, contexts ----------
test('default profile is valid and normalises to itself', () => {
  const p = F.defaultProfile();
  assert.deepStrictEqual(F.normalizeProfile(p), p);
});

test('normalizeProfile rejects junk and clamps values', () => {
  const p = F.normalizeProfile({ lang: 'fr', rate: 9, context: 'space', contexts: { home: { clarify: 'nope', output: 'x' } }, memory: [{ kind: 'word', key: 'a', value: 'b' }] });
  assert.strictEqual(p.lang, 'en');
  assert.strictEqual(p.rate, 0.95);
  assert.strictEqual(p.context, 'healthcare');
  assert.strictEqual(p.contexts.home.clarify, 'cards');
  assert.strictEqual(p.memory.length, 0, 'unapproved memory is dropped');
});

test('each context gives its own settings', () => {
  const p = F.defaultProfile();
  assert.strictEqual(F.effective(p, 'home').output, 'speech');
  assert.strictEqual(F.effective(p, 'healthcare').output, 'text');
  assert.strictEqual(F.effective(p, 'healthcare').careful, true);
  assert.strictEqual(F.effective(p, 'education').speakReplies, true);
  assert.strictEqual(F.effective(p, 'work').speakReplies, false);
});

test('approved preferences change the effective settings', () => {
  const p = F.defaultProfile();
  F.memoryAdd(p, { kind: 'preference', key: 'short-messages', value: 'on', approved: true });
  F.memoryAdd(p, { kind: 'preference', key: 'public-output', value: 'both', approved: true });
  F.memoryAdd(p, { kind: 'preference', key: 'visual-clarification', value: 'on', approved: true });
  assert.strictEqual(F.effective(p, 'work').version, 'shorter');
  assert.strictEqual(F.effective(p, 'work').output, 'both');
  assert.strictEqual(F.effective(p, 'work').clarify, 'cards');
  assert.strictEqual(F.effective(p, 'home').output, 'speech', 'public-output does not touch home');
});

// ---------- Memory ----------
test('nothing is remembered without approval', () => {
  const p = F.defaultProfile();
  assert.strictEqual(F.memoryAdd(p, { kind: 'word', key: 'chowa', value: 'tue' }).ok, false);
  assert.strictEqual(p.memory.length, 0);
});

test('memory refuses assumptions about feelings, intentions or health', () => {
  const p = F.defaultProfile();
  for (const key of ['emotion', 'user-mood', 'diagnosis', 'mental-health', 'intention']) {
    assert.strictEqual(F.memoryAdd(p, { kind: 'preference', key, value: 'on', approved: true }).ok, false, key);
  }
  assert.strictEqual(F.memoryAdd(p, { kind: 'preference', key: 'unknown-key', value: 'on', approved: true }).ok, false);
  assert.strictEqual(p.memory.length, 0);
});

test('memory can be added, edited, replaced and deleted by the person', () => {
  const p = F.defaultProfile();
  const a = F.memoryAdd(p, { kind: 'correction', key: 'Chowa Day', value: 'Tuesday', approved: true });
  assert.ok(a.ok);
  assert.strictEqual(p.memory[0].key, 'chowa day');
  assert.ok(F.memoryUpdate(p, a.id, { value: 'Tuesday afternoon' }).ok);
  assert.strictEqual(p.memory[0].value, 'Tuesday afternoon');
  const again = F.memoryAdd(p, { kind: 'correction', key: 'chowa day', value: 'Tuesday', approved: true });
  assert.strictEqual(p.memory.length, 1, 'same key replaces, no duplicate');
  assert.strictEqual(again.id, a.id);
  assert.ok(F.memoryRemove(p, a.id));
  assert.strictEqual(p.memory.length, 0);
});

test('a saved correction adds a corrected guess and says which rule it used', () => {
  const p = F.defaultProfile();
  F.memoryAdd(p, { kind: 'correction', key: 'a point men', value: 'appointment', approved: true });
  const r = F.memoryApply([say('move my a point men to friday', 0.5)], p.memory);
  assert.strictEqual(r.alts.length, 2);
  assert.strictEqual(r.alts[1].text, 'move my appointment to friday');
  assert.ok(r.alts[1].memory);
  assert.ok(r.alts[1].conf > r.alts[0].conf * 3, 'the corrected reading leads, the original is demoted');
  const seg = F.assessSegment(F.memoryApply([say('I will be lake', 0.6)], [{ kind: 'correction', key: 'lake', value: 'late' }]).alts);
  assert.strictEqual(seg.status, 'clear', 'a saved correction settles it, so it does not ask again');
  assert.strictEqual(seg.best, 'I will be late');
  const typed = F.memoryApply([say('I will be lake', 1)], [{ kind: 'correction', key: 'lake', value: 'late' }], 'typed');
  assert.strictEqual(typed.alts.length, 1, 'typed text is never corrected');
  assert.deepStrictEqual(r.used, [{ heard: 'a point men', meant: 'appointment' }]);
  assert.strictEqual(F.memoryApply([say('hello', 0.9)], p.memory).alts.length, 1, 'no match, no change');
});

// ---------- Digital tasks ----------
test('classifies message, email, search and appointment requests', () => {
  assert.strictEqual(F.classifyTask('Find a nearby hospital').task, 'search');
  assert.strictEqual(F.classifyTask('Find a nearby hospital').topic, 'hospital');
  assert.strictEqual(F.classifyTask('Send my teacher a message that I will be late').task, 'message');
  assert.strictEqual(F.classifyTask('Send my teacher a message that I will be late').recipient, 'teacher');
  assert.strictEqual(F.classifyTask('Write an email to Dr Nair asking to change my appointment').task, 'email');
  assert.strictEqual(F.classifyTask('Write an email to Dr Nair asking to change my appointment').recipient, 'doctor');
  assert.strictEqual(F.classifyTask('move my appointment to Tuesday').task, 'appointment');
  assert.strictEqual(F.classifyTask('banana').task, 'unknown');
});

test('classifies in Hindi and Malayalam', () => {
  assert.strictEqual(F.classifyTask('शिक्षक को मैसेज भेजो कि मुझे देर होगी').task, 'message');
  assert.strictEqual(F.classifyTask('शिक्षक को मैसेज भेजो कि मुझे देर होगी').recipient, 'teacher');
  assert.strictEqual(F.classifyTask('पास का अस्पताल ढूंढो').task, 'search');
  assert.strictEqual(F.classifyTask('ടീച്ചർക്ക് ഞാൻ വൈകും എന്ന് മെസേജ് അയക്കൂ').recipient, 'teacher');
  assert.strictEqual(F.classifyTask('അടുത്തുള്ള ആശുപത്രി കണ്ടുപിടിക്കൂ').topic, 'hospital');
});

test('extracts the message body in three languages', () => {
  assert.strictEqual(F.extractBody('Send my teacher a message that I will be late'), 'I will be late');
  assert.strictEqual(F.extractBody('Tell the clinic saying I need to move my visit'), 'I need to move my visit');
  assert.strictEqual(F.extractBody('शिक्षक को मैसेज भेजो कि मुझे देर होगी'), 'मुझे देर होगी');
  assert.strictEqual(F.extractBody('ടീച്ചർക്ക് ഞാൻ വൈകും എന്ന് മെസേജ് അയക്കൂ'), 'ഞാൻ വൈകും');
  assert.strictEqual(F.extractBody('find a hospital'), '');
});

// ---------- Guardian: grouping by meaning ----------
test('harmless variations are one meaning, so no question is needed', () => {
  const seg = F.assessSegment([say('I will be late', 0.6), say('I will be late.', 0.3), say('I will be late I will be late', 0.1)]);
  assert.strictEqual(seg.status, 'clear', JSON.stringify(seg.groups));
  const seg2 = F.assessSegment([say('cancel my apointment', 0.6), say('cancel my appointments', 0.4)]);
  assert.strictEqual(seg2.status, 'clear');
  const seg3 = F.assessSegment([say('please explain the prescripton', 0.6), say('please explain the prescription', 0.4)]);
  assert.strictEqual(seg3.status, 'clear', 'a one-letter slip in a long word is the same word');
});

test('short words must match exactly, so late and lake are never merged', () => {
  assert.strictEqual(F.assessSegment([say('I will be late', 0.5), say('I will be lait', 0.4)]).status, 'ambiguous');
  assert.strictEqual(F.sameMeaning('take the pill', 'take the pall'), false);
});

test('memory survives being saved and loaded again', () => {
  const p = F.defaultProfile();
  F.memoryAdd(p, { kind: 'correction', key: 'chowa', value: 'Tuesday', approved: true });
  const reloaded = F.normalizeProfile(JSON.parse(JSON.stringify(p)));
  assert.strictEqual(reloaded.memory.length, 1);
  assert.strictEqual(reloaded.memory[0].value, 'Tuesday');
});

test('different meanings are asked about, even when each looks plausible', () => {
  const a = F.assessSegment([say('I will be late', 0.55), say('I will be lake', 0.4)]);
  assert.strictEqual(a.status, 'ambiguous');
  const b = F.assessSegment([say('meet me on Tuesday', 0.5), say('meet me on Thursday', 0.45)]);
  assert.strictEqual(b.status, 'ambiguous');
  const c = F.assessSegment([say('come at 10', 0.5), say('come at 11', 0.45)]);
  assert.strictEqual(c.status, 'ambiguous');
  const d = F.assessSegment([say('please change my visit', 0.5), say('please cancel my visit', 0.4)]);
  assert.strictEqual(d.status, 'ambiguous');
});

test('a single low-confidence reading is weak, a noisy room is stricter', () => {
  assert.strictEqual(F.assessSegment([say('I need help', 0.4)]).status, 'weak');
  assert.strictEqual(F.assessSegment([say('I need help', 0.6)]).status, 'clear');
  assert.strictEqual(F.assessSegment([say('I need help', 0.6)], { noisy: true }).status, 'weak');
  assert.strictEqual(F.assessSegment([say('I need help', 1)]).status, 'clear', 'typed text is trusted');
  assert.strictEqual(F.assessSegment([]).status, 'empty');
});

test('guardian finds ambiguity in the recipient, the task, and only the unclear sentence', () => {
  const r = F.assessUtterance([say('send my teacher a message that I will be late', 0.5), say('send my doctor a message that I will be late', 0.45)]);
  assert.strictEqual(r.task, 'message');
  assert.strictEqual(r.recipients.length, 2);
  assert.ok(r.recipients.every((x) => x.p >= 0.2));
  const t = F.assessUtterance([say('send a message that I am late', 0.5), say('send an email that I am late', 0.45)]);
  assert.strictEqual(t.taskOptions.length, 2);
});

test('recovery: sentences align, and only the uncertain one is flagged', () => {
  const alts = [
    say('Tell my teacher that I am unwell. I will be late. Please do not mark me absent.', 0.5),
    say('Tell my teacher that I am unwell. I will be lake. Please do not mark me absent.', 0.4)
  ];
  const r = F.assessUtterance(alts);
  // body begins after "that", so the first sentence is the unwell one
  assert.strictEqual(r.segments.length, 3);
  assert.deepStrictEqual(r.segments.map((s) => s.status), ['clear', 'ambiguous', 'clear']);
  assert.strictEqual(r.segments[0].best, 'I am unwell.');
});

// ---------- Progressive clarification ----------
test('clarification starts simple and gets more visual, never repeating the same ask', () => {
  const weak = F.assessSegment([say('I need help', 0.4)]);
  assert.strictEqual(F.startLevel(weak), 0);
  assert.strictEqual(F.clarifyPlan(0, weak).kind, 'yesno');
  const amb = F.assessSegment([say('meet me on Tuesday', 0.5), say('meet me on Thursday', 0.45)]);
  assert.strictEqual(F.startLevel(amb), 1);
  const p1 = F.clarifyPlan(1, amb);
  assert.strictEqual(p1.kind, 'options');
  assert.strictEqual(p1.options.length, 2);
  const p2 = F.clarifyPlan(2, amb, { cats: ['healthcare'], lang: 'en' });
  assert.strictEqual(p2.kind, 'cards');
  assert.ok(p2.cards.length > 0 && p2.cards.every((c) => c.cat === 'healthcare'));
});

test('an answer picks one of the offered sentences by a few words or by position', () => {
  const opts = ['I will be late.', 'I will be lake.'];
  assert.strictEqual(F.pickByWords([say('late', 0.8)], opts), 0);
  assert.strictEqual(F.pickByWords([say('the second one', 0.8)], opts), 1);
  assert.strictEqual(F.pickByWords([say('1', 1)], opts), 0);
  assert.strictEqual(F.pickByWords([say('banana', 0.8)], opts), -1);
  assert.strictEqual(F.pickByWords([say('I will be', 0.8)], opts), -1, 'words in both options are not an answer');
  assert.strictEqual(F.pickByWords([say('doctor', 0.8)], ['I need to speak to the doctor', 'I need to speak to the dentist']), 0);
  assert.strictEqual(F.pickByWords([say('teacher', 0.9)], ['your teacher', 'Dr. Nair']), 0);
});

test('a correction is offered only when exactly one word differs', () => {
  assert.deepStrictEqual(F.diffToken('I will be lake', 'I will be late'), { heard: 'lake', meant: 'late' });
  assert.strictEqual(F.diffToken('I will be lake', 'I shall be late'), null);
  assert.strictEqual(F.diffToken('one two', 'one two three'), null);
  assert.strictEqual(F.diffToken('go to it', 'go to at'), null, 'words under three letters are not worth remembering');
});

// ---------- Shield ----------
test('the shield never skips showing and confirming; risk raises the bar', () => {
  assert.deepStrictEqual(F.shieldPlan('search').stages, ['prepared', 'shown', 'confirmed', 'done']);
  assert.deepStrictEqual(F.shieldPlan('message').stages, ['prepared', 'shown', 'confirmed', 'done']);
  assert.deepStrictEqual(F.shieldPlan('email').stages, ['prepared', 'shown', 'confirmed', 'confirmed-again', 'done']);
  assert.deepStrictEqual(F.shieldPlan('message', { careful: true }).stages, ['prepared', 'shown', 'confirmed', 'confirmed-again', 'done']);
  for (const k of ['search', 'message', 'email', 'cancel']) assert.ok(F.shieldPlan(k).stages.includes('confirmed'), k);
  assert.deepStrictEqual(F.shieldPlan('say').stages, ['prepared', 'shown', 'delivered'], 'saying it to a person is already the confirmed text');
});

// ---------- Expression ----------
test('the original wording is never rewritten', () => {
  const text = "I'm really uncomfortable. Please help me.";
  const v = F.versions(text);
  assert.strictEqual(v.original, text);
  assert.strictEqual(F.express(text, 'plain').text, text);
});

test('shorter versions only remove words, never add or change them', () => {
  const text = 'Hello, I basically just really need to speak to the doctor about my appointment.';
  const v = F.versions(text);
  const tok = (s) => s.toLowerCase().replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean);
  const orig = tok(text);
  assert.ok(tok(v.shorter).length < orig.length);
  for (const w of tok(v.shorter)) assert.ok(orig.includes(w), w);
});

test('saved phrases carry their own authored short and long versions', () => {
  const ph = F.PHRASES.find((p) => p.id === 'uncomfortable');
  const v = F.versions(ph.en, { phrase: ph });
  assert.strictEqual(v.shorter, 'Please help me.');
  assert.ok(v.detailed.startsWith(ph.en));
});

test('detailed adds an opener and a closer in the right language, around the unchanged original', () => {
  const v = F.versions('मुझे मदद चाहिए।', { ctx: 'healthcare' });
  assert.strictEqual(v.lang, 'hi');
  assert.ok(v.detailed.includes('मुझे मदद चाहिए।'));
  assert.ok(v.detailed.startsWith('नमस्ते।'));
});

test('detailed never adds a request, and reads properly when the original has no full stop', () => {
  const v = F.versions('I will be late', { ctx: 'education' });
  assert.strictEqual(v.original, 'I will be late', 'the original is untouched');
  assert.strictEqual(v.detailed, 'Hello. I will be late. Thank you for your time.');
  for (const ctx of ['home', 'healthcare', 'education', 'work', 'def']) {
    for (const lang of ['en', 'hi', 'ml']) {
      const text = { en: 'I will be late.', hi: 'मुझे देर होगी।', ml: 'എനിക്ക് വൈകും.' }[lang];
      const d = F.versions(text, { ctx, lang }).detailed;
      assert.ok(!/[?]/.test(d), 'no question added: ' + d);
      assert.ok(d.includes(text), 'original is inside: ' + d);
    }
  }
});

test('expressive style is chosen by the person and only changes delivery, never meaning words', () => {
  assert.strictEqual(F.express('I need help.', 'urgent').text, 'Urgent: I need help.');
  assert.strictEqual(F.express('I am happy.', 'excited').text, 'I am happy!');
  assert.strictEqual(F.express('I need help.', 'gentle').text, 'I need help. Thank you.');
  assert.strictEqual(F.express('x', 'nonsense').style, 'plain');
  assert.ok(F.express('x', 'urgent').rate > F.express('x', 'gentle').rate);
});

// ---------- Languages, translation ----------
test('mixed scripts are detected and preserved', () => {
  assert.strictEqual(F.scriptsOf('Please ചൊവ്വാഴ്ച cancel').mixed, true);
  assert.deepStrictEqual(F.scriptsOf('hello').used, ['latin']);
  assert.strictEqual(F.langOfText('എനിക്ക് സഹായം വേണം'), 'ml');
  assert.strictEqual(F.langOfText('मुझे मदद चाहिए'), 'hi');
  assert.strictEqual(F.langOfText('help me', 'en'), 'en');
});

test('translation only for sentences it truly knows, and says so otherwise', () => {
  const phr = F.PHRASES;
  const r = F.translate('I will be late.', 'hi', phr);
  assert.ok(r.ok);
  assert.strictEqual(r.text, 'मुझे देर होगी।');
  assert.strictEqual(F.translate('मुझे देर होगी।', 'ml', phr).text, 'എനിക്ക് വൈകും.');
  const none = F.translate('The bus broke down near the bridge.', 'hi', phr);
  assert.strictEqual(none.ok, false);
  assert.ok(/Bhashini|Sarvam/.test(none.reason));
});

test('every saved phrase has all three languages', () => {
  for (const p of F.PHRASES) for (const l of ['en', 'hi', 'ml']) assert.ok(p[l] && p[l].length > 2, p.id + ' ' + l);
  assert.deepStrictEqual(Object.keys(F.CATEGORIES).sort(), ['daily', 'education', 'healthcare', 'work']);
});

test('spoken phrases are matched across languages, with spelling slack', () => {
  const m = F.matchPhrases('i need help with my apointment', F.PHRASES);
  assert.strictEqual(m[0].phrase.id, 'appt-help');
  assert.strictEqual(F.matchPhrases('मुझे पानी चाहिए', F.PHRASES)[0].phrase.id, 'water');
  assert.strictEqual(F.matchPhrases('zebra quantum', F.PHRASES).length, 0);
  assert.strictEqual(F.findPhrase('please give me a moment', F.PHRASES).id, 'moment');
});

test('people can add, hide and keep their own phrases', () => {
  const p = F.normalizeProfile({ phrases: [{ cat: 'home', en: 'Call my daughter.' }, { cat: 'daily', en: 'Call my daughter.', ml: 'എന്റെ മകളെ വിളിക്കൂ.' }], hidden: ['water'] });
  const all = F.allPhrases(p);
  assert.ok(all.some((x) => x.en === 'Call my daughter.'));
  assert.ok(!all.some((x) => x.id === 'water'));
});

// ---------- Drafts ----------
test('drafts keep order and build an email with a greeting and sign-off', () => {
  const d = F.assembleDraft({ task: 'email', recipient: 'doctor', lang: 'en', name: 'Asha', segments: [{ text: 'I need to move my visit.' }, { text: 'Thursday is difficult.' }] });
  assert.ok(d.full.startsWith('Dear Dr. Nair,'));
  assert.ok(d.full.includes('I need to move my visit. Thursday is difficult.'));
  assert.ok(d.full.endsWith('Regards,\nAsha'));
  assert.strictEqual(d.subject, 'I need to move my visit. Thursday is');
});

// ---------- Passport ----------
test('the passport is never produced without consent for that target', () => {
  const p = F.defaultProfile();
  assert.strictEqual(F.passportFor(p, 'kiosk'), null);
  assert.strictEqual(F.passportFor(p, 'nowhere'), null);
  p.consents.kiosk = true;
  assert.ok(F.passportFor(p, 'kiosk'));
});

test('the passport shares only the sections the person chose, never receipts or history', () => {
  const p = F.defaultProfile();
  F.memoryAdd(p, { kind: 'correction', key: 'chowa', value: 'Tuesday', approved: true });
  F.memoryAdd(p, { kind: 'preference', key: 'short-messages', value: 'on', approved: true });
  p.consents.messaging = true;
  p.share.vocabulary = false;
  const pass = F.passportFor(p, 'messaging');
  assert.strictEqual(pass.vocabulary, undefined);
  assert.strictEqual(pass.preferences.length, 1);
  assert.strictEqual(pass.schema, 'vaagartha.passport');
  assert.ok(!JSON.stringify(pass).includes('Sneha'));
  assert.strictEqual(pass.name, undefined, 'name is not shared');
});

test('importing validates, never lets in unapproved or sensitive data, and merges safely', () => {
  const src = F.defaultProfile();
  F.memoryAdd(src, { kind: 'correction', key: 'chowa', value: 'Tuesday', approved: true });
  src.phrases.push({ id: 'x', cat: 'daily', en: 'Call my daughter.', hi: '', ml: '', custom: true });
  src.consents.messaging = true;
  const pass = F.passportFor(src, 'messaging');
  pass.vocabulary.push({ kind: 'preference', key: 'emotion', value: 'sad' });
  pass.preferences.push({ key: 'mood', value: 'on' });
  const dest = F.defaultProfile();
  const res = F.importPassport(JSON.stringify(pass), dest, 'merge');
  assert.ok(res.ok);
  assert.strictEqual(res.profile.memory.length, 1, 'only the valid correction came in');
  assert.strictEqual(res.profile.phrases.length, 1);
  assert.ok(res.report.skipped >= 2);
  // idempotent
  const again = F.importPassport(pass, res.profile, 'merge');
  assert.strictEqual(again.profile.memory.length, 1);
  assert.strictEqual(again.profile.phrases.length, 1);
  assert.strictEqual(F.importPassport('{nope', dest).ok, false);
  assert.strictEqual(F.importPassport({ schema: 'other', version: 1 }, dest).ok, false);
});

test('import never changes who has access (consents stay the person’s own)', () => {
  const dest = F.defaultProfile();
  const res = F.importPassport({ schema: 'vaagartha.passport', version: 1, consents: { kiosk: true }, share: { basics: false } }, dest, 'replace');
  assert.ok(res.ok);
  assert.strictEqual(res.profile.consents.kiosk, false);
});

// ---------- Words that the app speaks ----------
test('every spoken line exists in all three languages', () => {
  for (const k of Object.keys(F.S.en)) for (const l of ['hi', 'ml']) assert.ok(F.S[l][k], k + ' ' + l);
  assert.strictEqual(F.ft('en', 'whoFor', { options: 'a or b' }), 'Who is this for: a or b?');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ', all good'}`);
