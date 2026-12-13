// Mic capture via AudioWorklet — the modern replacement for the deprecated
// ScriptProcessorNode used by the realtime engines.
//
// Why: ScriptProcessor runs its audio callback on the MAIN thread, so React
// renders / GC pauses delay it — mic chunks arrive in bursts and, in the worst
// case, the whole shared AudioContext glitches. An AudioWorklet processes on
// the realtime audio thread; the main thread only receives finished chunks
// over a MessagePort. The worklet module lives at public/worklets/mic-capture.js
// (loaded by URL into the AudioWorkletGlobalScope — it cannot be bundled).
//
// It is fetched through apiFetch and handed to addModule as a blob URL, because
// addModule reports every failure alike: behind Cloudflare Access an expired
// sign-in would be indistinguishable from a broken file, or a refused mic.

import { apiFetch, requestFailureCaption, SignInExpiredError } from "@/lib/auth/api-fetch";

const MODULE_URL = "/worklets/mic-capture.js";

// addModule() is per-context and idempotent-but-slow; run it once per ctx.
const loadedContexts = new WeakSet<AudioContext>();

// The module's blob URL, fetched once per page load.
let moduleUrl: Promise<string> | null = null;

/** The capture module could not be loaded: not the microphone's fault. */
class MicModuleError extends Error {}

async function fetchModule(): Promise<string> {
  const res = await apiFetch(MODULE_URL);
  if (!res.ok) throw new MicModuleError(`mic module: HTTP ${res.status}`);
  const source = await res.text();
  return URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
}

async function loadModule(ctx: AudioContext): Promise<void> {
  if (loadedContexts.has(ctx)) return;
  moduleUrl ??= fetchModule().catch((err: unknown) => {
    moduleUrl = null; // the next call fetches it again
    throw err;
  });
  try {
    await ctx.audioWorklet.addModule(await moduleUrl);
    loadedContexts.add(ctx);
  } catch (err) {
    if (err instanceof SignInExpiredError || err instanceof MicModuleError) throw err;
    throw new MicModuleError("mic module failed to load", { cause: err });
  }
}

/** The caption for a failed capture start: sign-in, the module, or the mic itself. */
export function micFailureCaption(err: unknown): string {
  return requestFailureCaption(
    err,
    err instanceof MicModuleError
      ? "— could not load the audio module —"
      : "— microphone permission denied —",
  );
}

export interface MicCapture {
  /** Disconnect and stop delivering chunks (does not stop the MediaStream). */
  stop(): void;
}

/**
 * Start streaming the mic into `onChunk` as fixed-size Float32 chunks.
 * The caller owns the MediaStream's and AudioContext's lifecycles.
 */
export async function createMicCapture(
  ctx: AudioContext,
  stream: MediaStream,
  chunkSamples: number,
  onChunk: (chunk: Float32Array) => void,
): Promise<MicCapture> {
  await loadModule(ctx);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "mic-capture", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    processorOptions: { chunkSamples },
  });
  node.port.onmessage = (e: MessageEvent<Float32Array>) => onChunk(e.data);
  source.connect(node);
  // Keeps the node live in the rendering graph across browsers; the processor
  // never writes to its output, so this contributes silence — not mic echo.
  node.connect(ctx.destination);
  return {
    stop() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
    },
  };
}
