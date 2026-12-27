// Shared realtime types + small mapping helpers used across providers.

import type { Lang } from "@/lib/lang";
import type { ReadBands } from "./spectrum";
import type { AgentState } from "@/components/ui/orb";
import type { AgentState as BarState } from "@/components/ui/bar-visualizer";

export type CallState = "idle" | "connecting" | "listening" | "speaking" | "interrupted" | "ended";

export interface SessionTurn {
  id: string;
  who: "agent" | "user";
  text: string;
  live?: boolean;
  /** From the earlier call this one continues, so it has no time in this call. */
  prior?: boolean;
  /** Seconds into the call when the turn appeared. Set by useCallClock, not by engines. */
  at?: number;
}

// The unified surface every provider exposes to the UI. The UI never talks to a
// provider directly — it binds to this, and the active provider is swapped
// behind it (mock for the design's fake lifecycle, ElevenLabs for the real one).
export interface SessionApi {
  callState: CallState;
  turns: SessionTurn[];
  caption: string;
  muted: boolean;
  elapsed: number;
  isReal: boolean;
  toggleMute: () => void;
  start: () => void;
  hangup: () => void;
  interrupt: () => void;
  /**
   * Move the live call to another language without hanging up. True when the
   * engine did it in place; false means the caller must restart the session
   * (every engine but Gemini, and any call not yet connected).
   */
  switchLang: (lang: Lang) => boolean;
  /** End the user's turn now (half-duplex cascade STT). No-op on full-duplex engines. */
  sendTurn: () => void;
  /** Whether this engine has a manual end-of-turn (only the cascade STT does). */
  canSendTurn: boolean;
  /** Whether the manual end-of-turn is currently usable while capture remains active. */
  sendTurnEnabled: boolean;
  getInputVolume: () => number;
  getOutputVolume: () => number;
  /** Frequency bands of the agent's voice; false when the engine can't read them. */
  readOutputBands: ReadBands;
}

export function isLive(s: CallState): boolean {
  return s !== "idle" && s !== "ended";
}

/**
 * Whether the user's turn is held until SEND. That is only so in push-to-talk:
 * otherwise silence ends the turn too and SEND is just a shortcut, so nothing
 * should say the turn is held.
 */
export function isManualTurn(
  session: Pick<SessionApi, "canSendTurn" | "sendTurnEnabled">,
  pushToTalk: boolean,
): boolean {
  return pushToTalk && session.canSendTurn && session.sendTurnEnabled;
}

/** UI string key for the LIVE / ENDED / IDLE label. */
export function sessionStatusKey(s: CallState): string {
  if (isLive(s)) return "status.live";
  return s === "ended" ? "status.ended" : "status.idle";
}

// CallState → ElevenLabs WebGL Orb agentState.
export function toOrbState(s: CallState): AgentState {
  switch (s) {
    case "speaking":
      return "talking";
    case "listening":
    case "interrupted":
      return "listening";
    case "connecting":
      return "thinking";
    default:
      return null;
  }
}

// CallState → BarVisualizer state.
export function toBarState(s: CallState): BarState {
  switch (s) {
    case "speaking":
      return "speaking";
    case "connecting":
      return "connecting";
    case "interrupted":
    case "listening":
      return "listening";
    default:
      return "initializing";
  }
}
