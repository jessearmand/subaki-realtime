import { OrbVisualizer } from "./orb-visualizer";
import { Bars } from "./bars";
import { Waveform } from "./waveform";
import { isManualTurn, type SessionApi } from "@/lib/realtime/types";
import type { Tweaks } from "@/hooks/use-tweaks";

/** The orb and the slot under it, shared by the desktop and mobile call views. */
export function CallOrb({
  tweaks,
  session,
  className = "",
  barCount = 10,
}: {
  tweaks: Tweaks;
  session: SessionApi;
  /** Extra class on the orb box, which sizes the orb. */
  className?: string;
  barCount?: number;
}) {
  const { callState } = session;
  return (
    <>
      <div className={`tb-orb-fit ${className}`}>
        <OrbVisualizer
          orbStyle={tweaks.orbStyle}
          callState={callState}
          accent={tweaks.accent}
          dark={tweaks.dark}
          getInputVolume={session.getInputVolume}
          getOutputVolume={session.getOutputVolume}
        />
        {/* Manual-turn "hold" ring: in push-to-talk the turn ends only when the
            visitor presses SEND. It breathes down to just outside the orb,
            whose edge depends on the orb style. */}
        {isManualTurn(session, tweaks.pushToTalk) && (
          <div
            className={`tb-orb-hold ${tweaks.orbStyle === "gradient" ? "" : "tb-orb-hold-wide"}`}
          />
        )}
      </div>
      {/* Bars while listening, the agent's waveform while speaking. The slot
          keeps its height in every state: sizing it to its content re-centred
          the column and moved the orb each time the state flipped, which is
          several times in one agent reply. */}
      <div className="tb-orb-bars">
        {(callState === "listening" || callState === "interrupted") && (
          <Bars callState={callState} count={barCount} />
        )}
        {callState === "speaking" && (
          <Waveform
            readOutputBands={session.readOutputBands}
            getOutputVolume={session.getOutputVolume}
          />
        )}
      </div>
    </>
  );
}
