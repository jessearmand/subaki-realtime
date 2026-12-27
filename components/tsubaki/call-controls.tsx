import { useState, type ReactNode } from "react";
import { Btn } from "./primitives";
import { MicGlyph, InterruptGlyph, PhoneHangGlyph, WaveGlyph, SendGlyph } from "./glyphs";
import { ToolsButton } from "./tools-button";
import { useT } from "./i18n-context";
import { isLive, isManualTurn, type SessionApi } from "@/lib/realtime/types";
import type { Tool } from "@/lib/data";
import type { Tweaks } from "@/hooks/use-tweaks";

/** Mute, interrupt, send, call and tools, shared by the desktop and mobile call views. */
export function CallControls({
  tweaks,
  session,
  tools,
  className,
  children,
}: {
  tweaks: Tweaks;
  session: SessionApi;
  tools: Tool[];
  className: string;
  /** Layout-specific buttons, placed between CALL and TOOLS. */
  children?: ReactNode;
}) {
  const t = useT();
  const [toolsOpen, setToolsOpen] = useState(false);
  const { callState, muted, canSendTurn, sendTurnEnabled } = session;
  const live = isLive(callState);
  return (
    <div className={className}>
      <Btn
        small
        onClick={session.toggleMute}
        active={muted}
        aria-label={t(muted ? "aria.unmute" : "aria.mute")}
      >
        <MicGlyph muted={muted} />
      </Btn>
      <Btn
        small
        onClick={session.interrupt}
        disabled={callState !== "speaking"}
        aria-label={t("aria.interrupt")}
      >
        <InterruptGlyph />
      </Btn>
      {canSendTurn && (
        <Btn
          small
          primed={isManualTurn(session, tweaks.pushToTalk)}
          onClick={session.sendTurn}
          disabled={!sendTurnEnabled}
          aria-label={t("aria.send")}
        >
          <SendGlyph />
        </Btn>
      )}
      <Btn
        primary
        onClick={live ? session.hangup : session.start}
        danger={live}
        aria-label={t(live ? "aria.hangup" : "aria.call")}
      >
        {live ? <PhoneHangGlyph /> : <WaveGlyph />}
      </Btn>
      {children}
      <ToolsButton tools={tools} open={toolsOpen} setOpen={setToolsOpen} />
    </div>
  );
}
