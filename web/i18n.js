/*
 * What Vaagartha says, in English, Hindi and Malayalam.
 * Sentences avoid gluing grammar onto day/time phrases, so they stay
 * correct for every slot. Hindi and Malayalam should still get a native review.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VaagI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAG = { en: 'en-IN', hi: 'hi-IN', ml: 'ml-IN' };

  const DAY = {
    en: { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' },
    hi: { mon: 'सोमवार', tue: 'मंगलवार', wed: 'बुधवार', thu: 'गुरुवार', fri: 'शुक्रवार', sat: 'शनिवार', sun: 'रविवार' },
    ml: { mon: 'തിങ്കളാഴ്ച', tue: 'ചൊവ്വാഴ്ച', wed: 'ബുധനാഴ്ച', thu: 'വ്യാഴാഴ്ച', fri: 'വെള്ളിയാഴ്ച', sat: 'ശനിയാഴ്ച', sun: 'ഞായറാഴ്ച' }
  };
  const TOD = {
    hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
    ml: { morning: 'രാവിലെ', afternoon: 'ഉച്ചയ്ക്ക്', evening: 'വൈകുന്നേരം' }
  };

  function timeLabel(hhmm, lang) {
    const [h, m] = hhmm.split(':').map(Number);
    const h12 = h % 12 || 12;
    const mm = m ? ':' + String(m).padStart(2, '0') : '';
    const tod = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
    if (lang === 'hi') return `${TOD.hi[tod]} ${h12}${mm} बजे`;
    if (lang === 'ml') return `${TOD.ml[tod]} ${h12}${mm} മണി`;
    return `${h12}${mm} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function slotLabel(slot, lang) {
    if (!slot) return '';
    return `${DAY[lang][slot.day]} ${timeLabel(slot.time, lang)}`;
  }

  const S = {
    en: {
      greet: 'Hello. Your appointment with Dr. Nair is {slot}. What would you like to do?',
      greetNone: 'Hello. You have no appointment right now. Say book, and a day.',
      listening: 'Listening…',
      notUnderstood: 'Sorry, I did not catch that. Please say it again.',
      tiles: 'Let us use the big buttons instead.',
      ask: 'I want to be sure. Did you mean {options}?',
      or: ' or ',
      choiceRetry: 'Please tap one, or say the day again.',
      needDay: 'Which day would you like?',
      misheard: 'I may have misheard. ',
      readMove: 'Your appointment is {from}. Change it to {to}. Is that right?',
      readBookOver: 'You already have {from}. Move it to {to} instead. Is that right?',
      readBook: 'Book an appointment for {to}. Is that right?',
      readCancel: 'Cancel your appointment for {from}. Is that right?',
      confirmCancel: 'Cancelling cannot be undone here. Say yes again only if you are sure.',
      mismatch: 'You have no appointment on {day}. Your appointment is {from}. Do you want to cancel that one?',
      closest: 'There is no free time then. The closest is {to}. ',
      noSlots: 'There is no free time on {day}. Please pick another day.',
      same: 'That is already your appointment, {slot}. Nothing needs to change.',
      noAppt: 'You have no appointment to change. Say book, and a day.',
      yesNoRetry: 'Please say yes or no, or tap a button.',
      conflict: 'I heard both yes and no. Please tap one.',
      tryAgain: 'Okay, nothing was changed. Please tell me again what you want.',
      doneMove: 'Done. Your appointment is now {to}.',
      doneBook: 'Done. Booked for {to}.',
      doneCancel: 'Done. Your appointment for {from} is cancelled.',
      optMove: 'move to {to}',
      optBook: 'book {to}',
      optCancel: 'cancel {from}',
      optCancelDay: 'cancel on {day}',
      optSame: 'keep {slot}',
      yes: 'Yes', no: 'No',
      tileCancel: 'Cancel appointment', tileChange: 'Change the day', tileBook: 'Book new',
      learnOffer: 'Remember “{word}” as {meaning}?', learnYes: 'Remember', learnNo: 'Not now'
    },
    hi: {
      greet: 'नमस्ते। डॉ. नायर के साथ आपका अपॉइंटमेंट {slot} है। आप क्या करना चाहते हैं?',
      greetNone: 'नमस्ते। अभी आपका कोई अपॉइंटमेंट नहीं है। बुक और दिन बोलिए।',
      listening: 'सुन रहा हूँ…',
      notUnderstood: 'माफ़ कीजिए, मैं समझ नहीं पाया। कृपया फिर से बोलिए।',
      tiles: 'चलिए, बड़े बटन से करते हैं।',
      ask: 'मैं पक्का करना चाहता हूँ। आपका मतलब {options}?',
      or: ' या ',
      choiceRetry: 'कृपया एक बटन दबाइए, या दिन फिर से बोलिए।',
      needDay: 'आपको कौन सा दिन चाहिए?',
      misheard: 'शायद मैंने ठीक से नहीं सुना। ',
      readMove: 'आपका अपॉइंटमेंट अभी {from} है। इसे {to} करना है। क्या यह सही है?',
      readBookOver: 'आपका अपॉइंटमेंट पहले से {from} है। उसे {to} करना है। क्या यह सही है?',
      readBook: '{to} का अपॉइंटमेंट बुक करना है। क्या यह सही है?',
      readCancel: '{from} वाला अपॉइंटमेंट रद्द करना है। क्या यह सही है?',
      confirmCancel: 'रद्द करने के बाद यहाँ वापस नहीं हो सकता। पक्का हो तभी दोबारा हाँ बोलिए।',
      mismatch: '{day} को आपका कोई अपॉइंटमेंट नहीं है। आपका अपॉइंटमेंट {from} है। क्या वही रद्द करना है?',
      closest: 'उस समय जगह खाली नहीं है। सबसे पास का समय {to} है। ',
      noSlots: '{day} को कोई समय खाली नहीं है। कृपया दूसरा दिन चुनिए।',
      same: 'आपका अपॉइंटमेंट पहले से {slot} है। कुछ बदलने की ज़रूरत नहीं।',
      noAppt: 'बदलने के लिए कोई अपॉइंटमेंट नहीं है। बुक और दिन बोलिए।',
      yesNoRetry: 'कृपया हाँ या नहीं बोलिए, या बटन दबाइए।',
      conflict: 'मैंने हाँ और नहीं दोनों सुना। कृपया एक बटन दबाइए।',
      tryAgain: 'ठीक है, कुछ नहीं बदला। कृपया फिर से बताइए कि क्या करना है।',
      doneMove: 'हो गया। आपका अपॉइंटमेंट अब {to} है।',
      doneBook: 'हो गया। {to} का अपॉइंटमेंट बुक हो गया।',
      doneCancel: 'हो गया। {from} वाला अपॉइंटमेंट रद्द हो गया।',
      optMove: '{to} करना है',
      optBook: '{to} बुक करना है',
      optCancel: '{from} वाला रद्द करना है',
      optCancelDay: '{day} वाला रद्द करना है',
      optSame: '{slot} ही रखना है',
      yes: 'हाँ', no: 'नहीं',
      tileCancel: 'अपॉइंटमेंट रद्द करें', tileChange: 'दिन बदलें', tileBook: 'नया बुक करें',
      learnOffer: '“{word}” को {meaning} याद रखूँ?', learnYes: 'याद रखो', learnNo: 'अभी नहीं'
    },
    ml: {
      greet: 'നമസ്കാരം. ഡോ. നായരുമായുള്ള നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റ് {slot} ആണ്. എന്താണ് ചെയ്യേണ്ടത്?',
      greetNone: 'നമസ്കാരം. ഇപ്പോൾ അപ്പോയിന്റ്മെന്റ് ഒന്നുമില്ല. ബുക്ക് എന്നും ദിവസവും പറയൂ.',
      listening: 'കേൾക്കുന്നു…',
      notUnderstood: 'ക്ഷമിക്കണം, എനിക്ക് മനസ്സിലായില്ല. ദയവായി ഒന്നുകൂടി പറയൂ.',
      tiles: 'നമുക്ക് വലിയ ബട്ടണുകൾ ഉപയോഗിക്കാം.',
      ask: 'ഉറപ്പാക്കട്ടെ. {options}, ഏതാണ് ഉദ്ദേശിച്ചത്?',
      or: ', അല്ലെങ്കിൽ ',
      choiceRetry: 'ദയവായി ഒരു ബട്ടൺ അമർത്തൂ, അല്ലെങ്കിൽ ദിവസം വീണ്ടും പറയൂ.',
      needDay: 'ഏത് ദിവസമാണ് വേണ്ടത്?',
      misheard: 'ഞാൻ തെറ്റായി കേട്ടിരിക്കാം. ',
      readMove: 'നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റ് ഇപ്പോൾ {from} ആണ്. അത് {to} ആക്കി മാറ്റണം. ശരിയാണോ?',
      readBookOver: 'നിങ്ങൾക്ക് ഇപ്പോൾ തന്നെ {from} ഉണ്ട്. അത് {to} ആക്കി മാറ്റണം. ശരിയാണോ?',
      readBook: '{to} ന് അപ്പോയിന്റ്മെന്റ് ബുക്ക് ചെയ്യണം. ശരിയാണോ?',
      readCancel: '{from}ക്കുള്ള അപ്പോയിന്റ്മെന്റ് റദ്ദാക്കണം. ശരിയാണോ?',
      confirmCancel: 'റദ്ദാക്കിയാൽ ഇവിടെ തിരികെ എടുക്കാനാവില്ല. ഉറപ്പാണെങ്കിൽ മാത്രം വീണ്ടും ശരി എന്ന് പറയൂ.',
      mismatch: '{day} നിങ്ങൾക്ക് അപ്പോയിന്റ്മെന്റ് ഇല്ല. നിങ്ങളുടേത് {from} ആണ്. അത് റദ്ദാക്കണോ?',
      closest: 'ആ സമയം ഒഴിവില്ല. ഏറ്റവും അടുത്ത സമയം {to} ആണ്. ',
      noSlots: '{day} ഒഴിവുള്ള സമയമില്ല. ദയവായി മറ്റൊരു ദിവസം തിരഞ്ഞെടുക്കൂ.',
      same: 'നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റ് ഇപ്പോൾ തന്നെ {slot} ആണ്. ഒന്നും മാറ്റേണ്ടതില്ല.',
      noAppt: 'മാറ്റാൻ അപ്പോയിന്റ്മെന്റ് ഒന്നുമില്ല. ബുക്ക് എന്നും ദിവസവും പറയൂ.',
      yesNoRetry: 'ദയവായി ശരി അല്ലെങ്കിൽ അല്ല എന്ന് പറയൂ, അല്ലെങ്കിൽ ബട്ടൺ അമർത്തൂ.',
      conflict: 'ശരിയും അല്ലയും കേട്ടു. ദയവായി ഒരു ബട്ടൺ അമർത്തൂ.',
      tryAgain: 'ശരി, ഒന്നും മാറ്റിയില്ല. എന്താണ് വേണ്ടതെന്ന് വീണ്ടും പറയൂ.',
      doneMove: 'ശരി. നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റ് ഇപ്പോൾ {to} ആണ്.',
      doneBook: 'ശരി. {to} ന് ബുക്ക് ചെയ്തു.',
      doneCancel: 'ശരി. {from}ക്കുള്ള അപ്പോയിന്റ്മെന്റ് റദ്ദാക്കി.',
      optMove: '{to} ആക്കി മാറ്റണോ',
      optBook: '{to} ബുക്ക് ചെയ്യണോ',
      optCancel: '{from}ക്കുള്ളത് റദ്ദാക്കണോ',
      optCancelDay: '{day} ഉള്ളത് റദ്ദാക്കണോ',
      optSame: '{slot} തന്നെ മതിയോ',
      yes: 'ശരി', no: 'അല്ല',
      tileCancel: 'അപ്പോയിന്റ്മെന്റ് റദ്ദാക്കുക', tileChange: 'ദിവസം മാറ്റുക', tileBook: 'പുതിയത് ബുക്ക് ചെയ്യുക',
      learnOffer: '“{word}” എന്നത് {meaning} എന്ന് ഓർക്കണോ?', learnYes: 'ഓർക്കൂ', learnNo: 'ഇപ്പോൾ വേണ്ട'
    }
  };

  function t(lang, key, vars) {
    const s = (S[lang] && S[lang][key]) || S.en[key] || key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  }

  // Short phrase for one possible outcome, used in "Did you mean A or B?"
  function option(o, lang) {
    const v = { to: slotLabel(o.to, lang), from: slotLabel(o.from, lang), slot: slotLabel(o.slot, lang), day: o.day ? DAY[lang][o.day] : '' };
    if (o.action === 'cancel') return t(lang, o.mismatch ? 'optCancelDay' : 'optCancel', v);
    if (o.action === 'same') return t(lang, 'optSame', v);
    if (o.action === 'book') return t(lang, 'optBook', v);
    if (o.need) return t(lang, 'needDay', v);
    return t(lang, 'optMove', v);
  }

  // Plain English summary for the receipt and the "how it decided" panel.
  function summary(o) {
    const L = (s) => slotLabel(s, 'en');
    if (!o) return '';
    if (o.action === 'cancel') return o.mismatch ? `Cancel on ${DAY.en[o.day]} (no appointment that day)` : `Cancel ${L(o.from)}`;
    if (o.action === 'same') return `Keep ${L(o.slot)} (no change)`;
    if (o.action === 'none') return 'Nothing to change (no appointment)';
    if (o.need) return `${o.action === 'book' ? 'Book' : 'Change'}, day not given`;
    if (o.noSlots) return `No free time on ${DAY.en[o.day]}`;
    if (o.action === 'book') return `Book ${L(o.to)}`;
    return `Move ${L(o.from)} → ${L(o.to)}${o.fallback ? ' (closest free time)' : ''}`;
  }

  return { TAG, DAY, timeLabel, slotLabel, t, option, summary, S };
});
