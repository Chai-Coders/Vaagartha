# Vaagartha (वागर्थ)

**Your meaning, checked before anything happens.**

A voice-first communication layer for people whose speech technology often mishears them: older patients, people who stutter or have dysarthria, and people who mix Hindi, Malayalam and English in one sentence. Built for the Wispr Flow × Scaler *India Runs on Voice* hackathon.

The **clinic appointment** is the demo. The layer itself is not clinic-specific: it protects a person's meaning before a message is sent, a search is run, an appointment is changed, or something is shown to another person.

## The idea in one line

Speech recognisers return several guesses. Vaagartha groups the guesses by **what would actually happen**, and asks a question **only when the guesses lead to different outcomes**. A harmless mishearing ("apointment") gets no extra question. A dangerous one (Tuesday vs Thursday, on a cancel; "late" vs "lake" in a message) always does. Nothing consequential happens until the person says yes.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**.

- No API keys and no `.env` are needed. `.env.example` only lets you change the port.
- Voice input works in **Chrome or Edge** on `localhost` or HTTPS. Everywhere else the app still works fully through demo cases, typing and big tap buttons.
- Without Docker: serve the `web/` folder with any static server, for example `npx serve web -l 3000`.

## What it does

Three modes, one personal profile.

**Digital** (the clinic is the demo)

| Task | What happens |
|---|---|
| Appointment | Change, cancel or book. Cancel needs two yeses. |
| Message | "Send my teacher a message that I will be late". It prepares, shows, and sends only after you confirm. |
| Email | Same, with a second, separate yes, because it cannot be taken back. |
| Search | "Find a nearby hospital". It shows what it will look for and runs only after you confirm. |

Say the request in any task and it hands over to the right one ("find a hospital" inside Appointment moves to Search).

**Say it to someone**: say, type or tap a saved phrase, check it, then show it in large text or speak it. You choose which version is you (what you said, shorter, or fuller), how it comes across, and the other person's language.

**My profile**: your language, voice and speed; settings for each place (Home, Healthcare, Education, Professional); your phrase library; your memory; your passport.

## The features

| # | Feature | Where to see it |
|---|---|---|
| 01 | Personal speech identity: approved words, corrections, pronunciations, phrases, language, preferences | My profile > Me, Memory, Phrases |
| 02 | **Intent Guardian**: guesses grouped by meaning, a question only when meanings differ | Every flow. *How it decided* tab shows each guess and group |
| 03 | Two modes, one profile | Digital and Say it to someone |
| 04 | Adaptive and **progressive clarification**: yes/no, then options, then picture cards; the person chooses buttons, large text, yes/no or cards | Cases > Clarification; My profile > Places |
| 05 | Communication memory: editable, approved, local; never guesses feelings, intentions or health | My profile > Memory; side panel *Memory* |
| 06 | Phrase universe in 3 languages across daily life, healthcare, education, work; add, hide, delete | Say it to someone; My profile > Phrases |
| 07 | **Natural expression**: your original is never rewritten; shorter only removes words; style is chosen by you | Version cards and style chips |
| 08 | **Passport**: portable JSON, only for targets you allow, only the sections you choose, validated on import | My profile > Passport |
| 09 | **Recovery**: confirmed sentences are kept, only the unclear one is asked again | Cases > "Only the unclear sentence is asked again" |
| 10 | Output and voice choice: text, speech or both; pick a voice and speed | My profile > Me, Places |
| 11 | Code-switching: your words stay as you said them; translation and bilingual view where a translation is known | Language chips, *Show both* |
| 12 | Context profiles: Home, Healthcare, Education, Professional, each with its own output, clarification and care level | Bar at the top; My profile > Places |
| 13 | **Action Confirmation Shield**: prepared, shown, confirmed (again), done; nothing happens before the ticks | Draft card |
| | Learning loop: a correction is offered, never saved without a yes, always editable | After a correction is made |

## What to try

1. **Cases tab** (no microphone needed): twenty-two scripted cases run through the real flows, grouped by area. Good first ones: *Only the unclear sentence is asked again*, *Email to the doctor, extra careful*, *Speak Hindi, show it in English too*, *Asks the simplest question first*.
2. **Mic button**: say "send my teacher a message that I will be late", "move my appointment to Tuesday afternoon", "find a nearby hospital", or in Hindi "शिक्षक को मैसेज भेजो कि मुझे देर होगी".
3. **Say it to someone**: tap *I'm really uncomfortable. Please help me.* Pick *Shorter*, *Urgent* or *Hindi*, then *Show in large text*.
4. **My profile > Passport**: allow *Messaging apps*, download the passport, wipe your profile, import it back.
5. **Receipt**: a meaning receipt for everything that was confirmed. **Helper**: what a family member or ASHA worker sees, read-only; only the patient can confirm.

## How it works

```
mic -> browser speech recogniser (up to 5 guesses + confidence)
    -> saved corrections applied (never to typed text)
    -> guesses grouped by meaning (appointment engine, or message/sentence grouping)
    -> decide: ask | read back carefully | read back once | say again
    -> clarify, simplest first: yes/no -> options -> picture cards
    -> prepare -> show -> confirm (and again if risky) -> act -> meaning receipt
    -> offer to remember a correction (only with a yes)
```

Decision rules live in `RULES` in `web/engine.js`:

| Rule | Value |
|---|---|
| A second outcome is at least this likely, so ask which | 20% |
| Read back with "I may have misheard" below | 60% (75% in a noisy room) |
| Less than this of the guesses make sense, so ask again | 40% |
| In noise, a "yes" must be heard with at least | 70% confidence |
| Word you taught it (with consent) | +0.30 weight |

Short words must match exactly when guesses are compared, so *late* and *lake* are never treated as the same. Background noise is measured for 0.5 s before each turn.

## Project layout

```
docker-compose.yml, Dockerfile, nginx.conf   one container, port 3000
web/engine.js       appointment decision engine (pure functions)
web/features.js     everything else, pure: profile, memory, tasks, guardian, clarification,
                    expression, phrases, passport, spoken lines in 3 languages
web/app.js          conversation machinery, speech in and out, appointment flow, modes
web/extras.js       message / email / search / person flows, draft and person cards,
                    phrase grid, profile screens
web/cases.js        appointment demo cases (used by the engine tests)
web/cases-more.js   message, email, search, person and clarification demo cases
web/i18n.js         what the appointment flow says in English, Hindi, Malayalam
web/index.html, styles.css, features.css
test/engine.test.js     14 tests   node test/engine.test.js
test/features.test.js   38 tests   node test/features.test.js
test/e2e-cases.js       plays every demo case in a real browser
test/e2e-ui.js          clicks through modes, profile, memory, passport
```

The two browser tests need a browser and `playwright-core` (`npm i --no-save playwright-core`), and use `BASE_URL` (default `http://localhost:3000`) and `CHROMIUM` (default `/usr/bin/chromium`).

## What it depends on

- **Speech to text:** the browser's Web Speech API. In Chrome this is sent to Google's speech service and needs internet. If it stops or becomes costly, nothing else changes: the engine takes guesses from any recogniser (on-device Whisper or IndicWhisper, Sarvam, Bhashini, AI4Bharat). Typing and tap buttons always work.
- **Text to speech:** the browser's voices. Where no Hindi or Malayalam voice is installed, replies are shown as large text.
- **No server, no AI keys.** Your profile, memory and phrases live in this browser (`localStorage`). A passport leaves the device only when you download or copy it.

## Honest limits

- The clinic, doctor, slots and search results are sample data. Nothing is really booked, sent or searched.
- Digital tasks cover appointments, messages, email and search. Navigating other apps and filling forms are not built.
- The lexicon is small and hand-written. Message recipients, search topics and the 19 starter phrases are a starting set, not open conversation.
- Translation works only for sentences it knows (the saved phrases). For anything else it says so instead of guessing. A service such as Bhashini or Sarvam is the natural next step.
- The passport is a file you carry. Other apps and kiosks would need to read it; none do yet.
- Voices are synthetic, from the browser. There is no voice cloning.
- Hindi and Malayalam replies should be reviewed by native speakers before real use.
- Thresholds are set by hand. Real use needs tuning on recordings from older and atypical speakers.
- Tested here with scripted guesses, not with real users who have dysarthria or other speech differences. That research is the next step.
