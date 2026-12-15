// The Aigameria backend behind the chat.
//
// The site's own backend answers `POST /api/v1/ask` with the question in
// `question`, and answers with `{ ok, markdown, media? }`. This module turns
// that into the `window.AigameriaAPI` object the chat sends to, so the page
// talks to the real bot instead of saying that no API is connected.
//
// A host page may still set `window.AigameriaAPI` itself, before or after load:
// that one wins and nothing here is called.

const ASK_PATH = '/api/v1/ask';
const TOKEN_KEY = 'aigameria.token';
const SITE_ORIGIN = 'https://aigameria.com';

// On the site itself the backend is same-origin; anywhere else it is reached at
// the site's own address, which a host page may also name first.
function backendBase() {
  if (typeof window !== 'undefined' && window.AIGAMERIA_BACKEND) return String(window.AIGAMERIA_BACKEND);
  if (typeof location !== 'undefined' && /(^|\.)aigameria\.com$/i.test(location.hostname)) return '';
  return SITE_ORIGIN;
}

function sessionToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

// A file that has no URL of its own cannot be seen by the backend yet, so the
// question says what was attached and where it was shown.
function describeAttachment(attachment) {
  const kind = attachment?.kind || 'file';
  const name = attachment?.name || kind;
  if (attachment?.url) return `Attached ${kind}: ${name} - ${attachment.url}`;
  return `Attached ${kind}: ${name}`;
}

function mediaOf(body) {
  const media = body?.media;
  if (!media || typeof media.url !== 'string') return undefined;
  return {
    kind: media.kind === 'video' ? 'video' : 'image',
    url: media.url,
    poster: media.poster ?? null,
    title: media.title ?? undefined,
  };
}

export function backendAPI(base = backendBase()) {
  return {
    async send({ text = '', attachments = [] } = {}) {
      const question = [String(text || '').trim(), ...attachments.map(describeAttachment)]
        .filter(Boolean)
        .join('\n\n');
      if (!question) return '';

      const headers = { 'content-type': 'application/json' };
      const token = sessionToken();
      if (token) headers.authorization = `Bearer ${token}`;

      let response;
      try {
        response = await fetch(`${base}${ASK_PATH}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ question }),
        });
      } catch {
        throw new Error('The Aigameria backend is not reachable from this page.');
      }

      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.detail || body.error || `The backend answered ${response.status}.`);
      }
      if (body.ok === false) {
        throw new Error(body.error || 'The backend could not answer that.');
      }
      const answer = body.markdown || body.answer || body.text || '';
      if (!answer) throw new Error('The backend sent an answer with no text.');
      // The coach's own voice reads the same plan back as audio/mpeg, so the
      // page plays its real voice and not only the device's.
      if (body.speech && typeof body.speech === 'object') {
        body.speech.sayUrl = ASK_PATH.replace(/\/ask$/, '/say');
      }
      return { text: answer, media: mediaOf(body), speech: body.speech ?? null };
    },
  };
}

// Connects the chat once, and leaves an API a host page already set alone.
export function connectBackend({ base = backendBase() } = {}) {
  if (typeof window === 'undefined') return null;
  if (window.AigameriaAPI && typeof window.AigameriaAPI.send === 'function') {
    return window.AigameriaAPI;
  }
  window.AigameriaAPI = backendAPI(base);
  return window.AigameriaAPI;
}

export const BACKEND = { askPath: ASK_PATH, tokenKey: TOKEN_KEY };
