import { createSpeechBubble } from '../runtime/speech-bubble.mjs';

const bubble = createSpeechBubble(document.getElementById('bubble'));
window.receiveBubble(packet => {
  if (packet.layout) bubble.position(packet.layout);
  if (packet.mode) bubble.update(packet);
});
