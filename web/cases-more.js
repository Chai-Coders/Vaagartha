/*
 * More scripted demo cases: messages, email, search, saying it to a person,
 * clarification styles. Same idea as cases.js: each turn is the list of guesses a
 * recogniser would return, run through the real flow. `ctx` and `style` apply only
 * while the case runs; they never change the person's saved profile.
 * (Kept apart from cases.js, whose cases are all appointment cases.)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VaagCasesMore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const say = (text, conf) => ({ text, conf });
  return [
    // ---- Appointment, with progressive clarification and clarification styles
    {
      id: 'ladder', group: 'Clarification', task: 'appointment', ctx: 'healthcare', lang: 'en',
      title: 'Asks the simplest question first',
      shows: '“Is this about your appointment?”, then three choices, then the day. It never makes you repeat the same unclear phrase.',
      turns: [[say('um my appointment please', 0.5)], [say('yes', 0.9)], [say('change', 0.9)], [say('Tuesday', 0.9)], [say('yes', 0.9)]]
    },
    {
      id: 'style-yesno', group: 'Clarification', task: 'appointment', ctx: 'healthcare', lang: 'en', style: 'yesno',
      title: 'Yes or no, one question at a time',
      shows: 'For people who prefer the simplest confirmation: no list of options, just one question.',
      turns: [[say('move my appointment to Tuesday afternoon', 0.5), say('move my appointment to Thursday afternoon', 0.42)], [say('yes', 0.9)], [say('yes', 0.9)]]
    },
    {
      id: 'style-cards', group: 'Clarification', task: 'appointment', ctx: 'home', lang: 'en', style: 'cards',
      title: 'Picture cards',
      shows: 'The same question as big cards with pictures, for people who prefer to point.',
      turns: [[say('move my appointment to Tuesday afternoon', 0.5), say('move my appointment to Thursday afternoon', 0.42)], [say('Tuesday', 0.9)], [say('yes', 0.9)]]
    },

    // ---- Digital: messages and email (the Intent Guardian and the Shield)
    {
      id: 'msg-clear', group: 'Digital: message', task: 'message', ctx: 'education', lang: 'en',
      title: 'Send my teacher a message',
      shows: 'It prepares the message, shows it, and sends only after you say yes.',
      turns: [[say('Send my teacher a message that I will be late', 0.6), say('send my teacher a message that I will be late.', 0.3)], [say('yes', 0.9)]]
    },
    {
      id: 'msg-who', group: 'Digital: message', task: 'message', ctx: 'education', lang: 'en',
      title: 'Who is it for?',
      shows: 'Teacher or doctor? The guesses disagree about the person, so it asks before preparing anything.',
      turns: [[say('send my teacher a message that I will be late', 0.5), say('send my doctor a message that I will be late', 0.45)], [say('teacher', 0.9)], [say('yes', 0.9)]]
    },
    {
      id: 'msg-recovery', group: 'Digital: message', task: 'message', ctx: 'education', lang: 'en',
      title: 'Only the unclear sentence is asked again',
      shows: 'Three sentences, one unclear. It keeps the two you confirmed, asks about “late” or “lake”, and offers to remember your correction.',
      turns: [[say('Tell my teacher that I am unwell. I will be lake. Please do not mark me absent.', 0.5), say('Tell my teacher that I am unwell. I will be late. Please do not mark me absent.', 0.42)], [say('late', 0.9)], [say('yes', 0.9)]]
    },
    {
      id: 'email-careful', group: 'Digital: email', task: 'email', ctx: 'healthcare', lang: 'en',
      title: 'Email to the doctor, extra careful',
      shows: 'An email cannot be taken back, so the Shield asks for a second, separate yes.',
      turns: [[say('Write an email to Dr Nair saying I need to move my visit to next week', 0.8), say('write an email to Dr Nair saying I need to move my visit to next week', 0.1)], [say('yes', 0.9)], [say('yes', 0.9)]]
    },
    {
      id: 'msg-hindi', group: 'Digital: message', task: 'message', ctx: 'home', lang: 'hi',
      title: 'Hindi message, shown in other languages',
      shows: 'Speak in Hindi. It keeps your words, and can show a translation where it knows one.',
      turns: [[say('शिक्षक को मैसेज भेजो कि मुझे देर होगी', 0.8)], [say('हाँ', 0.9)]]
    },
    {
      id: 'msg-malayalam', group: 'Digital: message', task: 'message', ctx: 'home', lang: 'ml',
      title: 'Malayalam message, no made-up translation',
      shows: 'It keeps your Malayalam as you said it. Where it has no translation it says so instead of guessing.',
      turns: [[say('ടീച്ചർക്ക് ഞാൻ വൈകും എന്ന് മെസേജ് അയക്കൂ', 0.8)], [say('ശരി', 0.9)]]
    },

    // ---- Digital: search
    {
      id: 'search-clear', group: 'Digital: search', task: 'search', ctx: 'home', lang: 'en',
      title: 'Find a nearby hospital',
      shows: 'It prepares the search and shows it first. Nothing runs until you confirm.',
      turns: [[say('Find a nearby hospital', 0.8), say('find a nearby hospital', 0.1)], [say('yes', 0.9)]]
    },
    {
      id: 'search-ambiguous', group: 'Digital: search', task: 'search', ctx: 'home', lang: 'en',
      title: 'Hospital or pharmacy?',
      shows: 'The guesses disagree about what you are looking for, so it asks.',
      turns: [[say('Find a nearby hospital', 0.5), say('Find a nearby pharmacy', 0.42)], [say('hospital', 0.9)], [say('yes', 0.9)]]
    },

    // ---- Person to person
    {
      id: 'person-phrase', group: 'Say it to someone', task: 'say', ctx: 'healthcare', lang: 'en',
      title: 'Tap a saved phrase, keep your own wording',
      shows: 'The original stays exactly as you wrote it. You choose the shorter or fuller version, or a style, only if you want one.',
      turns: [{ phrase: 'uncomfortable' }]
    },
    {
      id: 'person-spoken', group: 'Say it to someone', task: 'say', ctx: 'healthcare', lang: 'en',
      title: 'Say it, get it shown to the receptionist',
      shows: 'A spelling slip means the same thing, so no extra question. It matches your saved phrase and shows it in large text.',
      turns: [[say('I need help with my apointment', 0.55), say('I need help with my appointments', 0.25)], [say('yes', 0.9)]]
    },
    {
      id: 'person-hindi-english', group: 'Say it to someone', task: 'say', ctx: 'healthcare', lang: 'hi',
      title: 'Speak Hindi, show it in English too',
      shows: 'Speak in Hindi. The receptionist sees your Hindi and the English side by side.',
      present: { translate: 'both', target: 'en' },
      turns: [[say('मुझे डॉक्टर से बात करनी है', 0.8)], [say('हाँ', 0.9)]]
    },
    {
      id: 'person-two', group: 'Say it to someone', task: 'say', ctx: 'healthcare', lang: 'en',
      title: 'Doctor or dentist?',
      shows: 'Two different meanings, so it asks, instead of showing the wrong request to a stranger.',
      turns: [[say('I need to speak to the doctor', 0.5), say('I need to speak to the dentist', 0.42)], [say('doctor', 0.9)], [say('yes', 0.9)]]
    }
  ];
});
