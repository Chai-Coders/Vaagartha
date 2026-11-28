# Vaagartha (वागर्थ)

**Speak to your clinic. It checks it heard you right before it changes anything.**

A voice-first prototype for the Wispr Flow × Scaler *India Runs on Voice* hackathon, **healthcare access** theme.

One core flow, end to end: an older patient, or someone whose speech recognisers often mishear, changes, cancels or books a clinic appointment by speaking **Hindi, Malayalam or English** (mixing is fine).

## The idea in one line

Speech recognisers return several guesses. Vaagartha groups the guesses by **what would actually happen**, and asks a question **only when the guesses lead to different outcomes**. A harmless mishearing ("apointment") gets no extra question. A dangerous one (Tuesday vs Thursday, on a cancel) always does.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**.

- No API keys and no `.env` are needed. `.env.example` only lets you change the port (`PORT=3000`).
- Voice input works in **Chrome or Edge** on `localhost` or HTTPS. In other browsers, or over plain HTTP, the app still works fully through demo cases, typing and big tap buttons.

Without Docker: serve the `web/` folder with any static server, for example `npx serve web -l 3000`.

## What to try

1. **Cases tab** (no microphone needed): seven scripted cases feed recogniser-style guesses through the same engine as live speech.
   - Clear request in Hindi: one read-back, done.
   - Tuesday or Thursday?: the guesses lead to different results, so it asks.
   - A mishearing that changes nothing: a stutter and spelling slips, so no extra question.
   - Malayalam, which day to cancel?: a costly mistake, so it checks first.
   - Noisy waiting room: it reads back more carefully and rejects a weak "yes".
   - Teach it your word: an unknown word, then it asks for the day and offers to remember the word (only with your consent).
   - Cannot understand: after two failures it switches to big buttons. No dead end.
2. **Mic button**: say e.g. "move my appointment to Tuesday afternoon", "kal dopahar ko badal do", or "വ്യാഴാഴ്ച റദ്ദാക്കണം".
3. **How it decided**: shows every guess, how the guesses were grouped, and why it did or did not ask.
4. **Receipt**: a meaning receipt that records what you said, what it understood, and how you confirmed.
5. **Helper**: what a family member or ASHA worker sees: read-only. Only the patient can confirm.

## How it works

```
mic -> browser speech recogniser (up to 5 guesses + confidence)
    -> engine.js: clean up (stutter, repeats) -> lexicon in 3 scripts -> intent, day, time
    -> each guess -> outcome (move to Tue 3 PM / keep Thu / cancel Thu ...)
    -> merge guesses with the same outcome
    -> decide: ask | read back carefully | read back once | ask for the day | say again
    -> yes/no (twice for cancel; any "no" wins) -> act -> meaning receipt
```

Decision rules (in `web/engine.js`, `RULES`):

| Rule | Value |
|---|---|
| A second outcome is at least this likely, so ask which | 20% |
| Read back with "I may have misheard" below | 60% (75% in a noisy room) |
| Less than this of the guesses make sense, so ask again | 40% |
| In noise, a "yes" must be heard with at least | 70% confidence |
| Word you taught it (with consent) | +0.30 weight |

Background noise is measured for 0.5 s before each turn (Web Audio, over −40 dBFS counts as noisy).

## Project layout

```
docker-compose.yml   one service, port 3000
Dockerfile           nginx:alpine serving web/
nginx.conf           listens on 3000, allows the microphone
web/engine.js        decision engine (pure functions)
web/i18n.js          what it says in English, Hindi, Malayalam
web/app.js           conversation flow, speech in/out, UI
web/cases.js         scripted demo cases
web/index.html, styles.css
test/engine.test.js  14 tests, no dependencies: node test/engine.test.js
```

## What it depends on

- **Speech to text:** the browser's Web Speech API. In Chrome this is sent to Google's speech service and needs internet. It is free to the user. If it stops or becomes costly, the decision engine does not change: it takes guesses from any recogniser (on-device Whisper/IndicWhisper, Sarvam, Bhashini or AI4Bharat models). Typing and tap buttons always work.
- **Text to speech:** the browser's voices. Where no Hindi or Malayalam voice is installed, replies are shown as large text.
- **No server, no AI keys, no data leaves the page** except the browser's own speech recognition. Learned words stay in this browser (`localStorage`) and can be deleted.

## Honest limits

- The clinic, doctor and slots are sample data. There is no real booking system.
- The lexicon is small and hand-written. It covers this one flow, not open conversation.
- Hindi and Malayalam replies should be reviewed by native speakers before real use.
- Thresholds are set by hand. Real use needs tuning on recordings from older and atypical speakers.
