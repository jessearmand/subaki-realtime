// The microphone for both gateway engines: 24 kHz mono in 100 ms chunks.

import { GATEWAY_SAMPLE_RATE } from "./gateway-protocol";
import { createMicCapture } from "./mic-capture";

const CHUNK_SAMPLES = GATEWAY_SAMPLE_RATE / 10; // 100 ms

/**
 * Open the mic and stream it into `onChunk`. Resolves with what closes it, or
 * null if the call ended while the browser was still asking.
 */
export async function openGatewayMic(
  ctx: AudioContext,
  isOver: () => boolean,
  onChunk: (chunk: Float32Array) => void,
): Promise<(() => void) | null> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
  if (isOver()) {
    stopTracks();
    return null;
  }
  try {
    if (ctx.state === "suspended") await ctx.resume();
    const capture = await createMicCapture(ctx, stream, CHUNK_SAMPLES, onChunk);
    const close = () => {
      capture.stop();
      stopTracks();
    };
    if (!isOver()) return close;
    close();
    return null;
  } catch (err) {
    stopTracks();
    if (isOver()) return null; // the hang-up closed the audio context under us
    throw err;
  }
}
