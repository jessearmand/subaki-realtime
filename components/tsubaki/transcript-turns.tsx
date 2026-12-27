import { formatDuration } from "./conversation-format";
import { useT } from "./i18n-context";
import type { CallState, SessionTurn } from "@/lib/realtime/types";

/** Turn rows of the call so far, shared by the desktop drawer and the mobile sheet. */
export function TranscriptTurns({
  turns,
  personaName,
  callState,
}: {
  turns: SessionTurn[];
  personaName: string;
  callState: CallState;
}) {
  const t = useT();
  return (
    <>
      {turns.map((turn) => (
        <div key={turn.id} className={`tb-turn tb-turn-${turn.who}`}>
          <div className="tb-turn-hd">
            <span className="tb-turn-who">
              {turn.who === "user" ? t("transcript.you") : personaName}
            </span>
            {turn.at !== undefined && <span className="tb-turn-t">{formatDuration(turn.at)}</span>}
          </div>
          <div className="tb-turn-text">{turn.text}</div>
        </div>
      ))}
      {callState === "speaking" && (
        <div className="tb-turn tb-turn-agent tb-turn-live">
          <div className="tb-turn-hd">
            <span className="tb-turn-who">{personaName}</span>
            <span className="tb-turn-t">{t("transcript.liveTag")}</span>
          </div>
          <div className="tb-turn-text">
            <span className="tb-cursor" />
          </div>
        </div>
      )}
    </>
  );
}
