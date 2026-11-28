/*
 * Scripted demo cases. Each turn is a list of recogniser guesses
 * ("alternatives") with confidences, exactly what the browser's speech
 * recogniser would return. They run through the same engine as live speech.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VaagCases = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const say = (text, conf) => ({ text, conf });
  return [
    {
      id: 'hindi-clear',
      title: 'Clear request in Hindi',
      shows: 'One clear reading, so one read-back and done.',
      lang: 'hi',
      expect: 'proceed',
      turns: [
        [say('मेरा अपॉइंटमेंट कल दोपहर को बदल दो', 0.78), say('मेरा अपॉइंटमेंट कल दोपहर को बदल दो जी', 0.12)],
        [say('हाँ', 0.9)]
      ]
    },
    {
      id: 'tue-thu',
      title: 'Tuesday or Thursday?',
      shows: 'Two guesses change the result, so it asks which one.',
      lang: 'en',
      expect: 'ask',
      turns: [
        [say('move my appointment to Tuesday afternoon', 0.50), say('move my appointment to Thursday afternoon', 0.42)],
        [say('Tuesday', 0.9)],
        [say('yes', 0.92)]
      ]
    },
    {
      id: 'harmless',
      title: 'A mishearing that changes nothing',
      shows: 'Stutter and spelling slips, all meaning the same thing. No extra question.',
      lang: 'en',
      expect: 'proceed',
      turns: [
        [say('can can cancel my appointment', 0.6), say('cancel my apointment', 0.3), say('cancel my appointments', 0.1)],
        [say('yes', 0.9)],
        [say('yes', 0.95)]
      ]
    },
    {
      id: 'ml-cancel',
      title: 'Malayalam: which day to cancel?',
      shows: 'Cancelling the wrong day is costly, so it checks first.',
      lang: 'ml',
      expect: 'ask',
      turns: [
        [say('ചൊവ്വാഴ്ച റദ്ദാക്കണം', 0.52), say('വ്യാഴാഴ്ച റദ്ദാക്കണം', 0.40)],
        [say('വ്യാഴാഴ്ച', 0.88)],
        [say('ശരി', 0.9)],
        [say('ശരി', 0.93)]
      ]
    },
    {
      id: 'noisy',
      title: 'Noisy waiting room',
      shows: 'Same words as a quiet room, but it reads back more carefully and wants a clear "yes".',
      lang: 'en',
      noisy: true,
      expect: 'verify',
      turns: [
        [say('move my appointment to Friday', 0.62), say('moo my a point men too fry', 0.38)],
        [say('yes', 0.6)],
        [say('yes', 0.9)]
      ]
    },
    {
      id: 'learn',
      title: 'Teach it your word',
      shows: 'An unknown word for Tuesday. It asks for the day, then offers to remember the word.',
      lang: 'ml',
      expect: 'need',
      turns: [
        [say('appointment chowa maattanam', 0.8)],
        [say('ചൊവ്വാഴ്ച', 0.9)],
        [say('ശരി', 0.9)]
      ]
    },
    {
      id: 'buttons',
      title: 'Cannot understand, use buttons',
      shows: 'After two failed tries it switches to big buttons. No dead end.',
      lang: 'en',
      expect: 'notunderstood',
      turns: [
        [say('hmm the uh', 0.5)],
        [say('mm hm um', 0.4)]
      ]
    }
  ];
});
