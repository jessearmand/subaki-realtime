// Desktop transcript drawer — turn-by-turn live transcript with a blinking
// cursor while the agent is speaking. Brutalist turn rows (not chat bubbles).

import { ScrollArea } from "./scroll-area";
import { TranscriptTurns } from "./transcript-turns";
import { useT } from "./i18n-context";
import type { CallState, SessionTurn } from "@/lib/realtime/types";

export function TranscriptDrawer({
  open,
  turns,
  personaName,
  providerModel,
  callState,
  dark,
}: {
  open: boolean;
  turns: SessionTurn[];
  personaName: string;
  providerModel: string;
  callState: CallState;
  dark: boolean;
}) {
  const t = useT();
  return (
    <aside className={`tb-transcript ${open ? "open" : ""}`}>
      <div className="tb-transcript-hd">
        <span className="tb-h-eyebrow">{t("transcript.live")}</span>
        <span className="tb-h-meta">
          {t("transcript.turns", { n: turns.length })} · {providerModel}
        </span>
      </div>
      <ScrollArea className="tb-transcript-scroll" dark={dark}>
        <div className="tb-transcript-body">
          <TranscriptTurns turns={turns} personaName={personaName} callState={callState} />
        </div>
      </ScrollArea>
    </aside>
  );
}
