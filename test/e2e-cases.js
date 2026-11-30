// Plays every demo case in the real app (headless Chromium) and checks the outcome.
// Needs a running app and a browser:  npm i --no-save playwright-core  (then)  node test/e2e-cases.js
//   BASE_URL   where the app is served (default http://localhost:3000)
//   CHROMIUM   path to a Chromium/Chrome binary (default /usr/bin/chromium)
const { chromium } = require('playwright-core');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const EXE = process.env.CHROMIUM || '/usr/bin/chromium';

const EXPECT = {
  // appointment cases (existing)
  'hindi-clear': (r) => /Tuesday 3 PM/.test(r.understood),
  'tue-thu': (r) => /Tuesday 3 PM/.test(r.understood),
  'harmless': (r) => /Cancel/.test(r.understood),
  'ml-cancel': (r) => /Cancel/.test(r.understood),
  'noisy': (r) => /Friday/.test(r.understood),
  // new
  'ladder': (r) => /Tuesday 3 PM/.test(r.understood),
  'style-yesno': (r) => /Tuesday 3 PM/.test(r.understood),
  'style-cards': (r) => /Tuesday 3 PM/.test(r.understood),
  'msg-clear': (r) => r.kind === 'message' && /I will be late/.test(r.detail) && /teacher/.test(r.understood),
  'msg-who': (r) => r.kind === 'message' && /your teacher/.test(r.understood),
  'msg-recovery': (r) => r.kind === 'message' && r.detail === 'I am unwell. I will be late. Please do not mark me absent.',
  'email-careful': (r) => r.kind === 'email' && /Dear Dr\. Nair/.test(r.detail) && / then /.test(r.confirmed),
  'msg-hindi': (r) => r.kind === 'message' && /मुझे देर होगी/.test(r.detail),
  'msg-malayalam': (r) => r.kind === 'message' && /ഞാൻ വൈകും/.test(r.detail),
  'search-clear': (r) => r.kind === 'search' && /hospitals near me/.test(r.understood),
  'search-ambiguous': (r) => r.kind === 'search' && /hospitals near me/.test(r.understood),
  'person-phrase': (r) => r.kind === 'say' && /uncomfortable\. Please help me\./.test(r.detail),
  'person-spoken': (r) => r.kind === 'say' && /I need help with my appointment\./.test(r.understood),
  'person-hindi-english': (r) => r.kind === 'say' && /मुझे डॉक्टर से बात करनी है/.test(r.detail) && /I need to speak to the doctor\./.test(r.detail),
  'person-two': (r) => r.kind === 'say' && /I need to speak to the doctor\./.test(r.understood)
};

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // run the demo quickly: shrink every timer, and make the voice instant
  await page.addInitScript(() => {
    const st = window.setTimeout.bind(window);
    window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * 0.03, ...a);
    try { delete window.speechSynthesis; } catch (e) { /* ignore */ }
  });
  await page.goto(BASE);
  await page.waitForSelector('#cases [data-case]');

  const ids = await page.evaluate(() => window.__vaag.cases.map((c) => c.id));
  let failed = 0;
  for (const id of ids) {
    await page.evaluate(() => { localStorage.clear(); });
    const res = await page.evaluate(async (id) => {
      const C = window.__vaag.core;
      const c = window.__vaag.cases.find((x) => x.id === id);
      C.state.receipts = [];
      C.playCase(c);
      const t0 = Date.now();
      while (Date.now() - t0 < 20000) {
        if (C.state.stage === 'done') break;
        await new Promise((r) => setTimeout(r, 20));
      }
      const r = C.state.receipts[0] || null;
      return { stage: C.state.stage, receipt: r, learn: !document.querySelector('#learn').hidden ? document.querySelector('#learn').innerText : '', task: C.state.task,
        say: document.querySelector('#say').textContent };
    }, id);
    // "Cannot understand, use buttons" ends by design waiting for a tap on a big button
    const ok = id === 'buttons' ? (res.stage === 'talking' && /big buttons/.test(res.say)) : (res.stage === 'done' && res.receipt && (EXPECT[id] ? EXPECT[id](res.receipt) : true));
    if (!ok) failed++;
    console.log((ok ? '  ok   ' : '  FAIL ') + id.padEnd(22) + (ok ? '' : JSON.stringify({ stage: res.stage, task: res.task, say: res.say, receipt: res.receipt })));
    if (id === 'msg-recovery') console.log('        learn card: ' + JSON.stringify(res.learn));
  }
  console.log(failed ? `\n${failed} case(s) FAILED` : '\nall cases completed');
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
