// The one place the chat is wired to a model.
//
// Nothing is called until you connect an API. Give the page an object with a
// `send` method, before or after load:
//
//   window.AigameriaAPI = {
//     async send({ text, attachments }) {
//       // attachments: [{ kind: 'image' | 'video' | 'audio' | 'file',
//       //                 name, url, file }]
//       return {
//         text: 'the answer',
//         media: { kind: 'image', url: 'https://…' }, // optional
//       };
//     },
//   };
//
// The answer may also be a plain string. Everything else in the app — the
// states, the 3D display, the media frame — follows from what `send` returns.

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|avif|bmp)(\?|#|$)/i;
const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;

export class ChatClient {
  constructor() {
    this.listeners = new Map();
    this.requestId = 0;
  }

  get api() {
    return typeof window !== 'undefined' ? window.AigameriaAPI : null;
  }

  get connected() {
    return typeof this.api?.send === 'function';
  }

  on(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
    return () => this.listeners.get(type)?.delete(listener);
  }

  emit(type, payload) {
    const set = this.listeners.get(type);
    if (set) for (const listener of [...set]) listener(payload);
  }

  // Sends a message with its attachments and resolves when the answer is in.
  async send({ text = '', attachments = [] } = {}) {
    const message = String(text ?? '').trim();
    if (!message && !attachments.length) return;
    const id = ++this.requestId;

    if (!this.connected) {
      this.emit('error', 'No API is connected yet. Add one to start the conversation.');
      return;
    }

    this.emit('thinking');
    let response;
    try {
      response = await this.api.send({ text: message, attachments });
    } catch (error) {
      if (id === this.requestId) {
        this.emit('error', error instanceof Error ? error.message : 'The request failed.');
      }
      return;
    }
    if (id !== this.requestId) return;

    const normalized = normalizeResponse(response);
    if (!normalized) {
      this.emit('error', 'The response had no usable content.');
      return;
    }
    this.emit('response', normalized);
  }
}

function normalizeResponse(response) {
  if (!response) return null;
  if (typeof response === 'string') return { text: response, media: mediaInText(response), speech: null };
  const text = typeof response.text === 'string' ? response.text : '';
  const raw = response.media ?? mediaInText(text);
  const speech = response.speech && typeof response.speech === 'object' ? response.speech : null;
  let media = null;
  if (raw && typeof raw.url === 'string') {
    media = {
      kind: raw.kind === 'video' ? 'video' : 'image',
      url: raw.url,
      poster: raw.poster ?? null,
      title: raw.title ?? titleFromUrl(raw.url),
    };
  } else if (!text) {
    return speech ? { text: '', media: null, speech } : null;
  }
  return { text, media, speech };
}

// A link in an answer is shown by the core when it is an image or a video.
function mediaInText(text) {
  for (const raw of text.match(URL_PATTERN) ?? []) {
    const url = raw.replace(/[.,;!?)\]}]+$/, '');
    if (IMAGE_EXTENSIONS.test(url)) return { kind: 'image', url, title: titleFromUrl(url) };
    if (VIDEO_EXTENSIONS.test(url)) return { kind: 'video', url, title: titleFromUrl(url) };
  }
  return null;
}

// A readable title from a file name, falling back to the host.
export function titleFromUrl(url) {
  try {
    const parsed = new URL(url, window.location.href);
    const name = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
    const words = name
      .replace(/\.[a-z0-9]+$/i, '')
      .split(/[-_\s]+/)
      .filter((w) => /[a-z]/i.test(w) && !/\d{4,}/.test(w) && !/^[a-f0-9]{8,}$/i.test(w));
    if (words.length >= 2) return words.join(' ').slice(0, 64);
    return parsed.hostname.replace(/^www\./, '') || 'Media';
  } catch {
    return 'Media';
  }
}
