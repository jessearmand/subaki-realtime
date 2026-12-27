// Mobile transcript — a sheet docked to the bottom of the call view. Closed, only
// its handle shows; tapping the handle slides the turns up over the controls.

import { useId, useState } from "react";
import { ScrollArea } from "./scroll-area";
import { TranscriptTurns } from "./transcript-turns";
import { useT } from "./i18n-context";
import type { CallState, SessionTurn } from "@/lib/realtime/types";

export function TranscriptSheet({
  turns,
  personaName,
  callState,
  dark,
}: {
  turns: SessionTurn[];
  personaName: string;
  callState: CallState;
  dark: boolean;
}) {
  const t = useT();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={`tb-mobile-sheet ${open ? "open" : ""}`}>
      <button
        type="button"
        className="tb-mobile-sheet-handle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? t("transcript.hide") : t("transcript.show", { n: turns.length })}
      </button>
      {/* Closed, the turns sit below the screen edge: keep them out of the tab order. */}
      <ScrollArea id={bodyId} className="tb-mobile-sheet-scroll" dark={dark} inert={!open}>
        <div className="tb-mobile-sheet-body">
          <TranscriptTurns turns={turns} personaName={personaName} callState={callState} />
        </div>
      </ScrollArea>
    </div>
  );
}
