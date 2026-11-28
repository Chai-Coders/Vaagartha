// Run with: node test/engine.test.js   (no dependencies)
'use strict';
const assert = require('assert');
const V = require('../web/engine.js');
const CASES = require('../web/cases.js');

const appt = { day: 'thu', time: '10:00' };
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

console.log('Vaagartha engine tests');

test('stutter and repeats collapse', () => {
  assert.deepStrictEqual(V.tokenize('can-can-cancel my appointment'), ['cancel', 'my', 'appointment']);
  assert.deepStrictEqual(V.tokenize('cancellllll'), ['cancell']);
});

test('prefix match handles suffixes in three scripts', () => {
  assert.strictEqual(V.interpret('cancelled').intent, 'cancel');
  assert.strictEqual(V.interpret('maattanam').intent, 'reschedule');
  assert.strictEqual(V.interpret('വ്യാഴാഴ്ച').days[0], 'thu');
  assert.strictEqual(V.interpret('गुरुवार').days[0], 'thu');
});

test('times: "3" means 3 PM at a clinic, "subah 10 baje" is 10 AM', () => {
  assert.strictEqual(V.interpret('tuesday 3').minutes, 15 * 60);
  assert.strictEqual(V.interpret('subah 10 baje').minutes, 10 * 60);
  assert.strictEqual(V.interpret('4pm').minutes, 16 * 60);
});

test('every demo case reaches the decision it is meant to show', () => {
  for (const c of CASES) {
    const r = V.decide(c.turns[0], { appt, noisy: !!c.noisy });
    assert.strictEqual(r.decision, c.expect, c.id + ': got ' + r.decision + ' (' + r.reason + ')');
  }
});

test('Hindi "kal dopahar" resolves to Tuesday 3 PM', () => {
  const r = V.decide(CASES[0].turns[0], { appt });
  assert.strictEqual(r.readings[0].outcome.to.id, 'tue-1500');
});

test('Tuesday vs Thursday: the Thursday guess means "nothing changes", so it is a real choice', () => {
  const r = V.decide(CASES[1].turns[0], { appt });
  const keys = r.options.map((o) => o.key).sort();
  assert.deepStrictEqual(keys, ['reschedule|tue-1500', 'same|thu-1000']);
  assert.strictEqual(V.pickChoice([{ text: 'Tuesday', conf: 0.9 }], r.options), r.options.findIndex((o) => o.key === 'reschedule|tue-1500'));
});

test('cancel on a day with no appointment is a different outcome', () => {
  const r = V.decide(CASES[3].turns[0], { appt });
  assert.ok(r.options.some((o) => o.outcome.mismatch && o.outcome.day === 'tue'));
});

test('noisy room: same words proceed when quiet, verify when noisy', () => {
  const turn = CASES[4].turns[0];
  assert.strictEqual(V.decide(turn, { appt, noisy: false }).decision, 'proceed');
  assert.strictEqual(V.decide(turn, { appt, noisy: true }).decision, 'verify');
});

test('yes/no: NO dominates, weak yes in noise is not enough', () => {
  assert.strictEqual(V.yesNo([{ text: 'haan nahi', conf: 0.9 }]).answer, 'no');
  assert.strictEqual(V.yesNo([{ text: 'yes', conf: 0.6 }], { noisy: true }).answer, 'unclear');
  assert.strictEqual(V.yesNo([{ text: 'yes', conf: 0.6 }], { noisy: false }).answer, 'yes');
  assert.strictEqual(V.yesNo([{ text: 'yes', conf: 0.6 }, { text: 'no', conf: 0.35 }]).answer, 'conflict');
});

test('"cancel mat karo" (do not cancel) changes nothing', () => {
  const r = V.decide([{ text: 'cancel mat karo', conf: 0.9 }], { appt });
  assert.strictEqual(r.readings[0].outcome.action, 'same');
});

test('learned word: unknown first, recognised after consent', () => {
  const first = V.decide([{ text: 'chowa maattanam', conf: 0.8 }], { appt });
  assert.strictEqual(first.decision, 'need');
  assert.deepStrictEqual(first.readings[0].parsed.unknown, ['chowa']);
  V.learn('chowa', 'day', 'tue');
  const after = V.decide([{ text: 'chowa maattanam', conf: 0.8 }, { text: 'chowa mattanam', conf: 0.1 }], { appt });
  assert.strictEqual(after.readings[0].outcome.to.id, 'tue-1500');
  V.forget('chowa');
});

test('gibberish is "not understood", never a guess', () => {
  assert.strictEqual(V.decide([{ text: 'hmm the uh', conf: 0.5 }], { appt }).decision, 'notunderstood');
  assert.strictEqual(V.decide([], { appt }).decision, 'notunderstood');
});

test('two days: old then new ("Thursday wala Friday ko")', () => {
  const r = V.decide([{ text: 'thursday wala appointment friday ko shift karo', conf: 0.9 }], { appt });
  assert.strictEqual(r.readings[0].outcome.to.id, 'fri-1600');
});

test('booking when an appointment exists becomes a visible change, not a silent double booking', () => {
  const o = V.outcomeFor('book', 'sat', appt);
  assert.strictEqual(o.action, 'reschedule');
  assert.ok(o.fromBook);
});

console.log(`\n${passed} passed` + (process.exitCode ? ', some FAILED' : ', all good'));
