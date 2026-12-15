// The coach's voice: the speech plan of an answer is said by the device itself.
//
// The API chooses the language, the voice and the coach's tone for the game's
// genre (its pace and its pitch); nothing is downloaded and nothing is called:
// the browser's own speechSynthesis speaks it, and an answer that is already
// being read is cut off first.
export function speakPlan(plan) {
  if (!plan || !plan.ok || !plan.text) return false;
  if (typeof window === 'undefined' || !window.speechSynthesis) return false;
  if (typeof SpeechSynthesisUtterance === 'undefined') return false;

  const synth = window.speechSynthesis;
  synth.cancel();

  const voice = plan.voice || {};
  const utterance = new SpeechSynthesisUtterance(String(plan.text));
  utterance.lang = voice.locale || plan.language || 'en-US';
  utterance.rate = Number(voice.rate) || 1;
  utterance.pitch = Number(voice.pitch) || 1;
  utterance.volume = voice.volume === undefined ? 1 : Number(voice.volume);

  const lang = String(utterance.lang).toLowerCase();
  const prefix = String(plan.language || '').toLowerCase();
  const voices = synth.getVoices ? synth.getVoices() : [];
  const chosen =
    voices.find((item) => String(item.lang || '').toLowerCase() === lang) ||
    voices.find((item) => String(item.lang || '').toLowerCase().startsWith(`${prefix}-`));
  if (chosen) utterance.voice = chosen;

  synth.speak(utterance);
  return true;
}

export function stopSpeech() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
}
