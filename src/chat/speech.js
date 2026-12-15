// The coach's voice: its answer is said aloud, in the voice and the tone of the
// game's genre, in the answer's own language.
//
// The coach's own API reads the words with the keyless voice (audio/mpeg), so
// that mp3 is played first; a page without it, or a service that is away,
// falls back to the device's own speechSynthesis with the plan's voice.
let current = null;

async function playFromApi(plan) {
  const url = plan.sayUrl;
  if (!url || typeof fetch !== 'function' || typeof Audio === 'undefined') return false;
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: plan.text,
        language: plan.language || 'fa',
        genre: plan.genre || '',
        voice: plan.voice?.voice || '',
      }),
    });
    if (!answer.ok) return false;
    const blob = await answer.blob();
    if (!blob.size || blob.size < 800) return false;
    const audio = new Audio(URL.createObjectURL(blob));
    current = audio;
    audio.addEventListener('ended', () => {
      try {
        URL.revokeObjectURL(audio.src);
      } catch {
        /* the object is gone already */
      }
      if (current === audio) current = null;
    });
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

function speakWithDevice(plan) {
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

export async function speakPlan(plan) {
  if (!plan || !plan.ok || !plan.text) return false;
  stopSpeech();
  if (await playFromApi(plan)) return true;
  return speakWithDevice(plan);
}

export function stopSpeech() {
  if (current) {
    try {
      current.pause();
      URL.revokeObjectURL(current.src);
    } catch {
      /* it has stopped already */
    }
    current = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}
