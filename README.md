# Aigameria — Morphing AI Core

A living, non-human 3D AI identity: a blue glass body of slow light on black,
which beats, and which becomes the image or film it is asked to show. While it
is idle it also takes the shape of the twenty biggest game companies' marks,
each one drawn in points. It is a chat: text, voice notes, images and video.

## Run

The app is plain static files (no build step). Serve the folder at the repo
root; `index.html` loads `src/main.js` as an ES module and maps `three` to the
vendored copy.

## Architecture

```
src/
  main.js                 conversation, composer, voice notes, lightbox, wiring
  styles.css              liquid-glass shell, conversation, composer, media HUD
  chat/aigameria-adapter.js   the one place an API is connected
  ai/
    ai-core-scene.js      renderer, camera rig, palette, render loop, perf
    ai-core-geometry.js   indexed icosphere + display extents per aspect
    shaders/core.js       body morph (glass <-> rounded box) + shading
    shaders/particles.js  the swarm that draws a mark in points
    shaders/media.js      picture/video surface, rounded corners, glare
    logo-art.js           the twenty marks, drawn once into a mask
    logo-cycle.js         the idle gallery: one mark at a time
    particles.js          one Points draw call
    media-frame.js        image/video textures, playback, projected HUD rect
    morph-controller.js   phase machine + springs + shader uniforms
    animation-state.js    AIState and subscriptions
    performance.js        adaptive DPR and particle budget
    pulse.js              the heartbeat the shape, light and particles share
    springs.js            fixed-step springs
    glare.js              generated textures
  ui/media-hud.js         player controls anchored to the 3D frame
```

### How it is built

The core is one indexed icosphere whose vertices are directions. Its shape is
`dir * (1 + simplex noise)`: a blue glass body of slow light, never exactly a
sphere. The display is the ray/rounded-box hit: the exact per-axis extents with
an exponential smooth-min, so the corners and edges form as the rounding term
rises. The vertex shader blends the two and recomputes normals by finite
differences, so shading is continuous through the whole transition.

The glass is in the fragment shader: layered light inside, a chrome rim, and a
bezel that flows around the media. The material is solid for both shapes, so
nothing is rebuilt when it becomes the display.

`logo-cycle.js` is the idle gallery. One mark at a time, for a few seconds,
drawn by the same swarm: `logo-art.js` holds the twenty biggest game companies'
current marks (paths from Simple Icons, CC0; Xbox, Nintendo, Epic and Godot are
drawn as shapes), and the particles sample every point inside the glyph, so the
mark is a cloud of points and not a plate. The body is hidden while a mark is
up, and it is always square to the camera.

`pulse.js` is one heartbeat for everything: a double thump followed by a rest.
Its rate rises with the AI's energy and audio, and the same number swells the
body, flares the particles and drives the status dot in the interface.

## States

`IDLE, LISTENING, THINKING, PROCESSING, SPEAKING, TEXT_RESPONSE,
IMAGE_PREPARATION, MORPHING_TO_IMAGE, IMAGE_DISPLAY, VIDEO_PREPARATION,
MORPHING_TO_VIDEO, VIDEO_PLAYING, MEDIA_PAUSED, MORPHING_TO_CORE, ERROR`

The state is semantic only; the visual mode (core / preparing / media /
returning) lives in the morph controller.

## The conversation

The chat is part of the page, not a form under it: the turns grow up from the
composer (`#thread`), the newest one kept in reach, and an answer is written the
way a model writes it (headings, lists, code and links), with everything in it
escaped first. While the model works, three dots beat at the pace of the status
light inside an answer bubble; what went wrong is a turn of its own.

The composer is one glass pill: attach, the message, a voice note, send. The send
is greyed until there is something to send, and `Enter` sends. The stack takes 36
to 46 percent of the height at every size, so the core keeps the room above it;
on a phone on its side the status pill stands aside for the conversation.

## Connecting an API

Nothing is called until you connect one. The page only needs an object with a
`send` method, set before or after load:

```js
window.AigameriaAPI = {
  async send({ text, attachments }) {
    // attachments: [{ kind: 'image' | 'video' | 'audio' | 'file',
    //                 name, url, file }]
    return { text: 'the answer', media: { kind: 'image', url } }; // media optional
  },
};
```

The answer may also be a plain string. Until one is set, sending says so.

`window.Aigameria` exposes `submit`, `presentMedia` and `dismissMedia` for a
host page that wants to drive the core directly.

## Notes and limits

- No server or model is bundled.
- Voice is written, not just recorded: the mic listens with the device's own
  speech recognition (the internal AI, no key), which writes exactly what is said
  into the message box, in Persian — the language the coach answers in
  (`window.AIGAMERIA_SPEECH_LANG` names another). A browser without it records a
  voice note instead, which is attached to the message as it is recorded.
  A host page may name a voice service of its own with
  `window.AIGAMERIA_VOICE_URL`, and the recording goes there instead.
- Images and videos must be CORS-enabled to be used as WebGL textures.
- Video sound starts muted (muted autoplay); the HUD unmutes.
- WebGL failure falls back to a message; chat and the lightbox keep working.
