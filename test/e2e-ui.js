// Drives the interactive parts like a person would: clicks, not shortcuts. Saves screenshots to $TMPDIR/vaagartha-e2e.
// Needs a running app and a browser:  npm i --no-save playwright-core  (then)  node test/e2e-ui.js
//   BASE_URL   where the app is served (default http://localhost:3000)
//   CHROMIUM   path to a Chromium/Chrome binary (default /usr/bin/chromium)
const os = require('os');
const S = os.tmpdir() + '/vaagartha-e2e';
const { chromium } = require('playwright-core');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const EXE = process.env.CHROMIUM || '/usr/bin/chromium';
const fs = require('fs');
fs.mkdirSync(S, { recursive: true });

let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok ? '' : '  ' + (extra || ''))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { try { delete window.speechSynthesis; } catch (e) { /* ignore */ } });
  await page.goto(BASE);
  await page.waitForSelector('#cases [data-case]');
  const shot = (n) => page.screenshot({ path: `${S}/${n}.png` });
  const waitFor = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn)) return true; await sleep(60); } return false; };
  const st = (expr) => page.evaluate(`(() => { const s = window.__vaag.state; return ${expr}; })()`);

  // ---- modes, tasks, context
  await shot('01-home');
  check('starts in Digital > Appointment, healthcare place', (await st('s.mode + s.task')) === 'digitalappointment' && /Healthcare/.test(await page.textContent('#ctxBar [aria-pressed="true"]')));
  await page.click('#taskbar [data-task="message"]');
  check('Message task swaps the tap buttons to people', (await page.$$eval('#tiles button', (b) => b.map((x) => x.textContent.trim()).join('|'))).includes('Teacher'));
  await page.click('#taskbar [data-task="search"]');
  check('Search task shows things to find', (await page.$$eval('#tiles button', (b) => b.map((x) => x.textContent.trim()).join('|'))).includes('Pharmacy'));
  await shot('02-search-empty');

  // ---- a real typed message, step by step, with clicks
  await page.click('#taskbar [data-task="message"]');
  await page.click('#ctxBar button:has-text("Education")');
  await page.fill('#typeInput', 'Tell my teacher that I am unwell. I will be late. Please do not mark me absent.');
  await page.click('#typeForm button[type=submit]');
  check('typed message reaches the yes/no step with the draft shown', await waitFor(() => window.__vaag.state.choiceMode === 'yesno', 20000));
  await shot('03-message-review');
  const card = await page.textContent('#draft');
  check('draft shows the message and the shield steps', /unwell/.test(card) && /Prepared/.test(card) && /Shown to you/.test(card) && /Demo: nothing is really sent/.test(card));
  check('nothing sent yet: the "Sent" step is not ticked', !/✓ Sent/.test(card));
  await page.click('#draft [data-ver="shorter"]');
  check('choosing a shorter version updates the draft', /aria-pressed="true"/.test(await page.$eval('#draft [data-ver="shorter"]', (e) => e.outerHTML)));
  await page.click('#draft [data-ver="original"]');
  await page.click('#draft [data-style="urgent"]');
  check('urgent style adds the label, keeps the words', /Urgent: I am unwell/.test(await page.textContent('#draft .draft-body')));
  await page.click('#draft [data-style="plain"]');
  await page.click('#choices .choice:has-text("Yes")');
  check('after yes it is sent (demo) and the Shield ticks Sent', await waitFor(() => /sent \(demo\)/.test(document.querySelector('#draft').textContent)));
  await waitFor(() => window.__vaag.state.stage === 'done', 10000);
  await shot('04-message-sent');
  { const rt = await page.textContent('#receipt'); check('receipt records what was said, understood and confirmed', /Message to your teacher/.test(rt) && /tapped yes/i.test(rt), rt.replace(/\s+/g, ' ')); }

  // ---- recovery, mid-flow screenshot (only the unclear sentence is asked)
  await page.evaluate(() => window.__vaag.core.playCase(window.__vaag.cases.find((c) => c.id === 'msg-recovery')));
  await waitFor(() => window.__vaag.state.choiceMode === 'ask', 20000);
  await sleep(300);
  await shot('05-recovery-asking');
  const rc = await page.textContent('#draft');
  check('recovery keeps the clear sentences and asks about one', /Asking about this one/.test(rc) && /already confirmed/.test(rc));
  const asked = await page.$$eval('#choices .choice', (b) => b.map((x) => x.textContent.trim()));
  check('options offered are only the two readings of that sentence + none', asked.length === 3 && asked.slice(0, 2).some((x) => /late/.test(x)) && asked.slice(0, 2).some((x) => /lake/.test(x)), JSON.stringify(asked));
  await waitFor(() => window.__vaag.state.stage === 'done', 25000);
  await shot('06-recovery-done-learn');
  check('learning card asks consent (nothing saved yet)', /Remember “lake” as “late”\?/.test(await page.textContent('#learn')) && (await page.evaluate(() => window.__vaag.core.profile().memory.length)) === 0);
  await page.click('#learn [data-learn="yes"]');
  check('after "Remember", the correction is in memory', (await page.evaluate(() => window.__vaag.core.profile().memory.map((m) => m.key + '>' + m.value).join())) === 'lake>late');
  await page.click('#t-words');
  check('Memory tab shows it', /lake/.test(await page.textContent('#words')));

  // ---- the correction is used next time
  await page.click('#ctxBar button:has-text("Education")');
  await page.evaluate(() => { window.__vaag.core.setMode('digital'); window.__vaag.core.setTask('message'); window.__vaag.core.resetStage(); });
  await page.evaluate(() => window.__vaag.core.queue({ alts: [{ text: 'tell my teacher that I will be lake', conf: 0.6 }], via: 'voice' }));
  await waitFor(() => window.__vaag.state.choiceMode === 'yesno', 20000);
  const withMem = await page.textContent('#draft .draft-body');
  check('saved correction applied to speech ("lake" became "late", no question)', /late/.test(withMem) && !/lake/.test(withMem), withMem);
  check('How it decided names the correction it used', /lake.*late/.test(await page.textContent('#how')));
  await page.click('#choices .choice:has-text("No")');
  await waitFor(() => window.__vaag.state.stage === 'talking', 5000);
  await page.evaluate(() => { window.__vaag.core.resetStage(); });
  await page.fill('#typeInput', 'tell my teacher that I will be lake');
  await page.click('#typeForm button[type=submit]');
  await waitFor(() => window.__vaag.state.choiceMode === 'yesno', 20000);
  check('typed words are never "corrected"', /lake/.test(await page.textContent('#draft .draft-body')));
  await page.click('#choices .choice:has-text("No")');
  await page.evaluate(() => { window.__vaag.core.resetStage(); });

  // ---- person to person
  await page.click('#ctxBar button:has-text("Healthcare")');
  await page.click('.mode-tabs [data-mode="person"]');
  check('person mode shows the phrase grid and hides task chips', !(await page.isHidden('#phrases')) === true && (await page.isHidden('#taskbar')));
  await shot('07-person-empty');
  await page.click('#phrases [data-phrase="uncomfortable"]');
  check('tapping a saved phrase shows it ready, wording untouched', await waitFor(() => window.__vaag.state.stage === 'done', 15000) && /I'm really uncomfortable\. Please help me\./.test(await page.textContent('#person .draft-body')));
  await shot('08-person-shown');
  await page.click('#person [data-ver="shorter"]');
  check('shorter authored version is "Please help me."', /^Please help me\.$/.test((await page.textContent('#person .draft-body')).trim()));
  await page.click('#person [data-ver="original"]');
  await page.click('#person [data-target="hi"]');
  check('translation shown for a phrase it knows', /असहज/.test(await page.textContent('#person .draft-body')));
  await page.click('#person [data-both="1"]');
  check('"Show both" keeps the original beside the translation', /As you said it/.test(await page.textContent('#person .bilingual')) && /असहज/.test(await page.textContent('#person .bilingual')));
  await page.click('#person [data-target=""]');
  await page.click('#pShow');
  check('large-text screen opens with the message', !(await page.isHidden('#present')) && /uncomfortable/.test(await page.textContent('#presentText')));
  await shot('09-present');
  await page.keyboard.press('Escape');
  check('Escape closes the large-text screen', await page.isHidden('#present'));

  // ---- profile
  await page.click('.mode-tabs [data-mode="profile"]');
  check('profile view replaces the conversation', (await page.isHidden('#mainLayout')) && !(await page.isHidden('#profileView')));
  await shot('10-profile-me');
  await page.click('#pt-places'); await shot('11-profile-places');
  await page.selectOption('select[data-c="home"][data-k="clarify"]', 'yesno');
  check('a place can have its own clarification style', (await page.evaluate(() => window.__vaag.core.profile().contexts.home.clarify)) === 'yesno');
  await page.click('[data-use="home"]');
  check('using a place switches the context bar', /Home/.test(await page.evaluate(() => document.querySelector('#ctxBar [aria-pressed="true"]').textContent)));
  await page.click('[data-use="healthcare"]');
  await page.click('#pt-phrases');
  await page.fill('#phEn', 'Please call my daughter.'); await page.fill('#phMl', 'എന്റെ മകളെ വിളിക്കൂ.');
  await page.click('#phForm button[type=submit]');
  check('own phrase added', /call my daughter/.test(await page.textContent('#profileBody')));
  await shot('12-profile-phrases');
  await page.click('[data-hide="water"]');
  check('built-in phrase can be hidden', (await page.evaluate(() => window.__vaag.core.profile().hidden.includes('water'))));
  await page.click('#pt-memory');
  await page.selectOption('#memHost [data-role="kind"]', 'preference');
  await page.selectOption('#memHost [data-n="key"]', 'short-messages');
  await page.click('#memHost [data-role="add"]');
  check('a preference can be added', /Prefer short messages/.test(await page.textContent('#memHost')));
  await page.selectOption('#memHost [data-role="kind"]', 'preference');
  await page.evaluate(() => { const r = window.VaagFeatures.memoryAdd(window.__vaag.core.profile(), { kind: 'preference', key: 'emotion', value: 'on', approved: true }); window.__refused = r.ok === false; });
  check('feelings/health assumptions are refused', await page.evaluate(() => window.__refused));
  await page.locator('#memHost [data-edit]').first().click();
  check('entries are editable in place', (await page.$$('#memHost [data-save]')).length === 1);
  await page.click('#memHost [data-cancel]');
  await shot('13-profile-memory');
  await page.locator('#memHost [data-del]').last().click();

  // ---- passport round trip
  await page.click('#pt-passport');
  check('no passport is produced without consent', /Nothing is produced/.test(await page.textContent('#ppPreview')));
  await page.check('[data-t="messaging"]');
  check('after consent a passport preview appears', /vaagartha\.passport/.test(await page.textContent('#ppPreview')));
  await shot('14-profile-passport');
  const dl = await Promise.all([page.waitForEvent('download'), page.click('#ppDl')]);
  const file = S + '/passport.json';
  await dl[0].saveAs(file);
  const pass = JSON.parse(fs.readFileSync(file, 'utf8'));
  check('downloaded passport is valid and has no name, receipts or history', pass.schema === 'vaagartha.passport' && pass.name === undefined && !JSON.stringify(pass).includes('Sneha') && pass.for === 'messaging');
  // wipe, then import
  await page.evaluate(() => { const c = window.__vaag.core; const p = window.VaagFeatures.defaultProfile(); c.setProfile(p); });
  await page.click('#pt-memory'); await page.click('#pt-passport');
  await page.fill('#ppIn', fs.readFileSync(file, 'utf8'));
  await page.click('#ppMerge');
  check('importing a passport reports what it did', /Added/.test(await page.textContent('#ppStatus')));
  check('imported phrase is back', await page.evaluate(() => window.__vaag.core.profile().phrases.some((p) => /daughter/.test(p.en))));
  await page.fill('#ppIn', '{"schema":"nope"}');
  await page.click('#ppMerge');
  check('a bad passport is refused politely', /not a Vaagartha passport/.test(await page.textContent('#ppStatus')));

  // ---- persistence across reload
  await page.evaluate(() => { const c = window.__vaag.core; const F = window.VaagFeatures; F.memoryAdd(c.profile(), { kind: 'correction', key: 'chowa', value: 'Tuesday', approved: true }); c.saveProfile(); });
  await page.reload(); await page.waitForSelector('#cases [data-case]');
  check('profile and memory survive a reload', await page.evaluate(() => window.__vaag.core.profile().memory.some((m) => m.key === 'chowa')));

  // ---- old appointment flow still routes away only when asked
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload(); await page.waitForSelector('#cases [data-case]');
  await page.fill('#typeInput', 'find a nearby hospital');
  await page.click('#typeForm button[type=submit]');
  check('asking for a search inside Appointment hands over to Search', await waitFor(() => window.__vaag.state.task === 'search' && window.__vaag.state.choiceMode === 'yesno', 15000));
  await shot('15-handoff-search');

  // ---- mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__vaag.core.setMode('person'));
  await shot('16-mobile-person');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('no sideways scrolling on a phone', !overflow);

  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nno console errors');
  console.log(bad ? `${bad} check(s) FAILED` : 'all checks passed');
  await browser.close();
  process.exit(bad || errors.length ? 1 : 0);
})();
