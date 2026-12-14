import * as THREE from 'three';
import { AICoreScene } from './ai/ai-core-scene.js';
import { MorphController } from './ai/morph-controller.js';
import { MediaFrame } from './ai/media-frame.js';
import { AIAnimationState, AIState } from './ai/animation-state.js';
import { PerformanceManager } from './ai/performance.js';
import { ChatClient } from './chat/aigameria-adapter.js';
import { connectBackend } from './chat/aigameria-backend.js';
import { MediaHud } from './ui/media-hud.js';
import { LogoCycle } from './ai/logo-cycle.js';

THREE.ColorManagement.enabled = false;

const stage = document.getElementById('stage');
const statusText = document.getElementById('statusText');
const statusEl = document.getElementById('status');
const captionEl = document.getElementById('caption');
const textEl = document.getElementById('text');
const fileEl = document.getElementById('file');
const attachRow = document.getElementById('attachRow');
const micBtn = document.getElementById('mic');
const sendBtn = document.getElementById('send');
const lightbox = document.getElementById('lightbox');
const lightboxInner = document.getElementById('lightboxInner');
const lightboxClose = document.getElementById('lightboxClose');

const state = new AIAnimationState();
// The chat talks to the Aigameria backend's bot (POST /api/v1/ask) unless the
// host page has set an API of its own.
connectBackend();
const chat = new ChatClient();

let scene = null;
let mediaFrame = null;
let morph = null;
let hud = null;
let logoCycle = null;

let mic = null;
let recognition = null;
let recorder = null;
let recording = null;
let hudFrame = 0;
let uiFrame = 0;
let notifyTimer = 0;
let attachments = [];

// ---------------------------------------------------------------- media layer

function boot() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const compact = window.matchMedia('(max-width: 760px)').matches;

  try {
    const performanceManager = new PerformanceManager({ isMobile: compact, reducedMotion: reduced });
    scene = new AICoreScene(stage, { performanceManager, reducedMotion: reduced });
    mediaFrame = new MediaFrame({
      parent: scene.coreGroup,
      camera: scene.camera,
      renderer: scene.renderer,
    });
    morph = new MorphController({ scene, mediaFrame, state, reducedMotion: reduced });
    // The core shows the marks by itself while it is idle.
    logoCycle = new LogoCycle({
      scene,
      particles: scene.particles,
      onChange: (label) => {
        if (label) statusText.textContent = label;
        else statusText.textContent = state.label;
      },
    });

    hud = new MediaHud({
      root: document.getElementById('mediaHud'),
      getUiTop: () => statusEl.getBoundingClientRect().top,
      onPlayToggle: () => mediaFrame?.togglePlay(),
      onSeek: (fraction) => mediaFrame?.seek(fraction),
      onMute: () => mediaFrame?.toggleMute(),
      onExpand: expandCurrent,
      onClose: () => morph?.dismiss(),
    });

    scene.onFrame = (dt) => {
      morph.setMicLevel(mic ? readMic() : 0);
      morph.update(dt, { speechLevel: 0 });
      // The marks are only a thing the idle core does.
      if (morph.mode !== 'core' || mic || state.current === AIState.THINKING) logoCycle.hold();
      logoCycle.update(dt);
      if (++uiFrame % 20 === 0) scene.setUiTop(fitTop());
      if (++hudFrame % 2 === 0) hud.sync(mediaFrame.getScreenRect(), mediaFrame.describe());
    };
    scene.setUiTop(fitTop());

    // Tapping the formed image opens the large view.
    stage.addEventListener('click', (event) => {
      if (!mediaFrame?.asset || mediaFrame.asset.kind !== 'image') return;
      if (mediaFrame.opacity < 0.5) return;
      const rect = mediaFrame.getScreenRect();
      if (!rect) return;
      if (
        event.clientX >= rect.x &&
        event.clientX <= rect.x + rect.width &&
        event.clientY >= rect.y &&
        event.clientY <= rect.y + rect.height
      ) {
        openLightbox(mediaFrame.getAsset());
      }
    });
  } catch (error) {
    console.error('AI core could not start:', error);
    stage.classList.add('stage--fallback');
    stage.innerHTML =
      '<div class="stage-fallback"><p>3D display is unavailable on this device.</p><p>Messages still work; media opens in the large view.</p></div>';
  }
}

// ----------------------------------------------------------------------- chat

const canShowActivity = () => !mic && (!morph || morph.mode === 'core');

chat.on('thinking', () => {
  if (canShowActivity()) state.set(AIState.THINKING);
});
chat.on('response', async (response) => {
  if (response.media) {
    captionEl.textContent = response.text || '';
    captionEl.classList.toggle('is-note', false);
    if (morph) await morph.presentMedia(response.media);
    else openLightbox(response.media);
    return;
  }
  if (response.text) {
    captionEl.classList.remove('is-note');
    captionEl.textContent = response.text;
    state.set(AIState.TEXT_RESPONSE);
  } else {
    settleIdle();
  }
});
chat.on('error', (message) => {
  if (morph && morph.mode === 'core') state.set(AIState.ERROR, { message });
  notify(message);
});

function settleIdle() {
  if (mic) {
    state.set(AIState.LISTENING);
    return;
  }
  if (!morph) {
    state.set(AIState.IDLE);
    return;
  }
  if (morph.mode === 'media') {
    state.set(morph.displayState());
    return;
  }
  if (morph.mode !== 'core') return;
  state.set(AIState.IDLE);
}

function sendMessage() {
  const text = textEl.value.trim();
  if (!text && !attachments.length) return;
  // The words that were heard are sent, not written into the box again.
  if (recognition) stopListening();
  // The next voice note is heard in the language this one was written in.
  rememberSpeechLanguage();

  // An image or a film is shown by the core itself, so it becomes the media.
  const media = attachments.find((a) => a.kind === 'image' || a.kind === 'video');
  if (media && morph && morph.mode === 'core') morph.presentMedia(media);

  textEl.value = '';
  textEl.style.height = '';
  const sent = attachments;
  clearAttachments();
  chat.send({ text, attachments: sent });
}

sendBtn.addEventListener('click', sendMessage);
textEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
});
textEl.addEventListener('input', () => {
  textEl.style.height = 'auto';
  textEl.style.height = `${Math.min(140, textEl.scrollHeight)}px`;
  // A message that is written in another language is heard in that one too.
  if (recognition) return;
  if (textEl.value.trim().length >= 2) rememberSpeechLanguage();
});

// ----------------------------------------------------------------- attachments

fileEl.addEventListener('change', () => {
  for (const file of fileEl.files ?? []) addAttachment(file);
  fileEl.value = '';
});

function addAttachment(file) {
  const kind = file.type.startsWith('image/')
    ? 'image'
    : file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('audio/')
        ? 'audio'
        : 'file';
  attachments.push({ kind, name: file.name, url: URL.createObjectURL(file), file });
  renderAttachments();
}

function clearAttachments() {
  for (const item of attachments) {
    if (item.file) URL.revokeObjectURL(item.url);
  }
  attachments = [];
  renderAttachments();
}

function renderAttachments() {
  attachRow.replaceChildren();
  attachRow.hidden = attachments.length === 0;
  attachments.forEach((item, index) => {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.dataset.kind = item.kind;
    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = '';
      chip.appendChild(img);
    } else {
      const tag = document.createElement('span');
      tag.className = 'chip-tag';
      tag.textContent = item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Voice' : 'File';
      chip.appendChild(tag);
    }
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = item.name;
    chip.appendChild(name);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'chip-x';
    remove.setAttribute('aria-label', `Remove ${item.name}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      if (item.file) URL.revokeObjectURL(item.url);
      attachments.splice(index, 1);
      renderAttachments();
    });
    chip.appendChild(remove);
    attachRow.appendChild(chip);
  });
}

// ------------------------------------------------------------------ microphone

// The site's own voice service writes what is said: the recording is sent to it,
// and the words the AI Studio model hears come back into the message box. Where
// a page names no service, the browser's own speech recognition writes the words
// as they are said instead, and a browser without that records a voice note.
const VOICE_URL = String(window.AIGAMERIA_VOICE_URL || '').replace(/\/$/, '');
const SpeechClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;

// The button says what it does here: it writes the words that are said, or it
// records a voice note where the words cannot be heard.
if (VOICE_URL || SpeechClass) {
  micBtn.title = 'Speak your message';
  const micLabel = micBtn.querySelector('.sr-only');
  if (micLabel) micLabel.textContent = 'Speak your message';
}

// The words are heard in the language the page is used in: the one a host page
// names with window.AIGAMERIA_SPEECH_LANG, the one the last message was written
// in, or Persian, which is the language the coach answers in. The phone's own
// language is no help here: a phone that is set to English is used in Persian.
const SPEECH_KEY = 'aigameria.speech.lang';

// The language a piece of text is written in, as a recogniser names it.
function languageOf(text) {
  const said = String(text || '');
  if (/[\u0600-\u06FF]/.test(said)) {
    return /[\u067E\u0686\u0698\u06AF\u06CC\u06A9]/.test(said) ? 'fa-IR' : 'ar-SA';
  }
  if (/[\u0400-\u04FF]/.test(said)) return 'ru-RU';
  if (/[\u4E00-\u9FFF]/.test(said)) return 'zh-CN';
  if (/[\u3040-\u30FF]/.test(said)) return 'ja-JP';
  if (/[\uAC00-\uD7AF]/.test(said)) return 'ko-KR';
  if (/[\u0590-\u05FF]/.test(said)) return 'he-IL';
  if (/[\u0900-\u097F]/.test(said)) return 'hi-IN';
  if (/[\u0370-\u03FF]/.test(said)) return 'el-GR';
  return 'en-US';
}

function storedSpeechLanguage() {
  try {
    return localStorage.getItem(SPEECH_KEY) || '';
  } catch {
    return '';
  }
}

function rememberSpeechLanguage() {
  const said = textEl.value.trim();
  if (!said) return;
  try {
    localStorage.setItem(SPEECH_KEY, languageOf(said));
  } catch {
    /* the page still works with a language of its own */
  }
}

function speechLanguage() {
  return String(window.AIGAMERIA_SPEECH_LANG || storedSpeechLanguage() || 'fa-IR');
}

function startListening() {
  if (!SpeechClass) return false;
  let instance;
  try {
    instance = new SpeechClass();
  } catch {
    return false;
  }

  const before = textEl.value.trim();
  let heard = '';

  instance.lang = speechLanguage();
  instance.continuous = true;
  instance.interimResults = true;
  instance.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const said = result[0]?.transcript ?? '';
      if (result.isFinal) heard += said;
      else interim += said;
    }
    // The words are written while they are said: a half-sentence shows until
    // the whole one replaces it, and what was already typed stays in front.
    const said = `${heard}${interim}`.trim();
    textEl.value = [before, said].filter(Boolean).join(' ');
    textEl.style.height = 'auto';
    textEl.style.height = `${Math.min(140, textEl.scrollHeight)}px`;
  };
  instance.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') return;
    notify(
      event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone access was not granted.'
        : 'The words could not be heard on this device.'
    );
    stopListening();
  };
  instance.onend = () => stopListening();

  try {
    instance.start();
  } catch {
    return false;
  }

  recognition = instance;
  // The core listens with a level of its own: the browser keeps the
  // microphone, so nothing is sampled from the room.
  mic = { speech: true };
  micBtn.classList.add('is-on');
  micBtn.setAttribute('aria-pressed', 'true');
  state.set(AIState.LISTENING);
  return true;
}

function stopListening() {
  const instance = recognition;
  recognition = null;
  if (instance) {
    try {
      instance.stop();
    } catch {
      /* it has stopped already */
    }
  }
  mic = null;
  micBtn.classList.remove('is-on');
  micBtn.setAttribute('aria-pressed', 'false');
  settleIdle();
  // What was said stays in the message box, to be sent or put right.
  if (textEl.value.trim()) textEl.focus({ preventScroll: true });
}

async function toggleMic() {
  if (recording) {
    stopRecording();
    return;
  }
  if (recognition) {
    stopListening();
    return;
  }
  // The recording is what the service hears; without a service, the browser's
  // own recognition writes the words as they are said.
  if (!VOICE_URL && startListening()) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    notify('Voice notes are not available in this browser.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    source.connect(analyser);
    mic = { stream, context, analyser, data: new Uint8Array(analyser.fftSize) };
    if (context.state === 'suspended') context.resume().catch(() => {});

    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const type = recorder?.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type });
      recorder = null;
      if (!blob.size) return;
      // The service writes the words; a page without one keeps the note.
      if (VOICE_URL) transcribe(blob, type);
      else addAttachment(new File([blob], `voice-${Date.now()}.webm`, { type }));
    };
    recorder.start();
    recording = { started: performance.now() };

    micBtn.classList.add('is-on');
    micBtn.setAttribute('aria-pressed', 'true');
    state.set(AIState.LISTENING);
  } catch {
    notify('Microphone access was not granted.');
  }
}

// The recording goes to the voice service, which the AI Studio model writes
// into words; they land in the message box in the language that was said, for
// the question to be sent as it is, not as a recording nothing reads.
async function transcribe(blob, type) {
  const before = textEl.value.trim();
  const language = speechLanguage().slice(0, 2);
  notify('Writing what was said…');
  try {
    const answer = await fetch(
      `${VOICE_URL}/api/v1/voice?lang=${encodeURIComponent(language)}`,
      { method: 'POST', headers: { 'content-type': type || 'audio/webm' }, body: blob }
    );
    const body = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(body.error || `the voice service answered ${answer.status}`);
    const said = String(body.text || '').trim();
    if (!said) {
      notify('Nothing was said in that recording.');
      return;
    }
    textEl.value = [before, said].filter(Boolean).join(' ');
    textEl.style.height = 'auto';
    textEl.style.height = `${Math.min(140, textEl.scrollHeight)}px`;
    rememberSpeechLanguage();
    captionEl.textContent = '';
    captionEl.classList.remove('is-note');
    textEl.focus({ preventScroll: true });
  } catch (error) {
    notify(String((error && error.message) || error));
  }
}

function stopRecording() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  if (mic) {
    mic.stream.getTracks().forEach((track) => track.stop());
    mic.context.close().catch(() => {});
    mic = null;
  }
  recording = null;
  micBtn.classList.remove('is-on');
  micBtn.setAttribute('aria-pressed', 'false');
  settleIdle();
}

function readMic() {
  if (!mic) return 0;
  // The browser keeps the microphone while the words are recognised, so the
  // core answers to the voice with a level of its own instead of the room's.
  if (mic.speech) return 0.34 + 0.12 * Math.sin(performance.now() / 170);
  mic.analyser.getByteTimeDomainData(mic.data);
  let sum = 0;
  for (let i = 0; i < mic.data.length; i++) {
    const v = (mic.data[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / mic.data.length) * 3.6);
}

micBtn.addEventListener('click', toggleMic);

// -------------------------------------------------------------------- lightbox

// The fraction of the screen above the status pill: the room the core may
// use, so it is centred above the chat instead of under it.
function fitTop() {
  const height = window.innerHeight || 1;
  const top = statusEl ? statusEl.getBoundingClientRect().top : height * 0.62;
  return top > 0 ? top / height : 0.62;
}

function openLightbox(asset) {
  if (!asset?.url) return;
  lightboxInner.replaceChildren();
  if (asset.kind === 'video') {
    const video = document.createElement('video');
    video.src = asset.url;
    video.controls = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.autoplay = true;
    video.className = 'lb-media';
    lightboxInner.appendChild(video);
    const attempt = video.play();
    if (attempt?.catch) attempt.catch(() => {});
  } else {
    const img = document.createElement('img');
    img.src = asset.url;
    img.alt = asset.title || 'Image';
    img.className = 'lb-media';
    lightboxInner.appendChild(img);
  }
  lightbox.hidden = false;
}

function closeLightbox() {
  const video = lightboxInner.querySelector('video');
  if (video) {
    video.pause();
    video.removeAttribute('src');
    try {
      video.load();
    } catch {
      /* ignore */
    }
  }
  lightboxInner.replaceChildren();
  lightbox.hidden = true;
}

function expandCurrent() {
  if (!mediaFrame?.asset) return;
  const asset = mediaFrame.getAsset();
  if (!asset) return;
  if (asset.kind === 'video' && mediaFrame.enterFullscreen()) return;
  openLightbox(asset);
}

lightboxClose.addEventListener('click', closeLightbox);
lightbox.addEventListener('click', (event) => {
  if (event.target === lightbox) closeLightbox();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!lightbox.hidden) {
    closeLightbox();
    return;
  }
  morph?.dismiss();
});

// ------------------------------------------------------------------- interface

window.addEventListener(
  'pointermove',
  (event) => {
    const nx = (event.clientX / window.innerWidth) * 2 - 1;
    const ny = (event.clientY / window.innerHeight) * 2 - 1;
    scene?.setPointer(nx, ny);
  },
  { passive: true },
);

function notify(message) {
  captionEl.textContent = message;
  captionEl.classList.add('is-note');
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => captionEl.classList.remove('is-note'), 5200);
}

state.subscribe((event) => {
  if (logoCycle?.isOn) return;
  statusText.textContent = state.label;
  document.body.dataset.state = event.state;
  if (event.state === AIState.ERROR && event.detail?.message) notify(event.detail.message);
});

document.body.dataset.state = state.current;
statusText.textContent = state.label;

// A small integration surface for a host page: send a message, or push media
// into the core, without knowing anything about Three.js.
window.Aigameria = {
  state,
  submit: (text) => chat.send({ text, attachments: [] }),
  presentMedia: (media) => morph?.presentMedia(media) ?? Promise.resolve(false),
  dismissMedia: () => morph?.dismiss(),
};

boot();
