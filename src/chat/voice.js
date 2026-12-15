// The voice service: a recording goes out, the words that were said come back.
//
// The page hands over a blob (audio/webm by default) and the two-letter
// language; the service answers `{ text }`. This is the only place the endpoint
// is named, so a page that speaks to another one changes this file alone.

const VOICE_PATH = '/api/v1/voice';

export async function transcribeVoice(blob, type, { base, language = 'fa' } = {}) {
  if (!base) throw new Error('The voice service has no address.');

  let response;
  try {
    response = await fetch(`${base}${VOICE_PATH}?lang=${encodeURIComponent(language)}`, {
      method: 'POST',
      headers: { 'content-type': type || 'audio/webm' },
      body: blob,
    });
  } catch {
    throw new Error('The voice service is not reachable from this page.');
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `the voice service answered ${response.status}`);
  return String(body.text || '').trim();
}
