import { Tag } from "./primitives";
import { CallOrb } from "./call-orb";
import { CallCaption } from "./call-caption";
import { CallControls } from "./call-controls";
import { CallResumeBar } from "./call-resume-bar";
import { TranscriptSheet } from "./transcript-sheet";
import { LangSwitch } from "./lang-switch";
import { useT } from "./i18n-context";
import { isLive, isManualTurn } from "@/lib/realtime/types";
import type { CallViewProps } from "./call-view";

/**
 * The call on a phone: orb and caption split the stage, the controls dock below
 * it, and the transcript is a bottom sheet. Persona and transport are in the
 * MobileStatus strip, so the stage carries only the language and VIA.
 */
export function MobileCallView({
  tweaks,
  session,
  persona,
  provider,
  lang,
  setLang,
  tools,
  resuming,
  onClearResume,
}: Omit<CallViewProps, "providerModel">) {
  const t = useT();
  const { callState, canSendTurn } = session;
  const hasSheet = tweaks.transcript === "drawer";
  return (
    <div className="tb-mobile-call">
      <div className="tb-mobile-stage">
        <div className="tb-mobile-stage-top">
          <LangSwitch lang={lang} onChange={setLang} compact />
          {tweaks.providerPreview && (
            <Tag mono>
              {t("call.via")} {provider.name}
            </Tag>
          )}
        </div>
        {resuming && (
          <CallResumeBar resuming={resuming} live={isLive(callState)} onClear={onClearResume} />
        )}
        <div className="tb-mobile-body">
          <div className="tb-orb-area tb-mobile-orb-area">
            <CallOrb tweaks={tweaks} session={session} className="tb-mobile-orb-fit" barCount={8} />
            <div className="tb-mobile-state">
              <span className={`tb-call-state-dot tb-state-${callState}`} />
              {t(`call.state.${callState}`)}
            </div>
            {/* Keeps its line while hidden, so the orb stays put between turns. */}
            {canSendTurn && tweaks.pushToTalk && (
              <div
                className={`tb-call-manual-hint ${isManualTurn(session, true) ? "" : "tb-hint-off"}`}
              >
                {t("call.manualHintShort")}
              </div>
            )}
          </div>
          {tweaks.transcript !== "off" && (
            <CallCaption
              session={session}
              dark={tweaks.dark}
              areaClassName="tb-mobile-caption-area"
              className="tb-mobile-caption"
            />
          )}
        </div>
      </div>
      <CallControls
        tweaks={tweaks}
        session={session}
        tools={tools}
        className={`tb-mobile-controls ${hasSheet ? "tb-mobile-controls-sheet" : ""}`}
      />
      {hasSheet && (
        <TranscriptSheet
          turns={session.turns}
          personaName={persona.name}
          callState={callState}
          dark={tweaks.dark}
        />
      )}
    </div>
  );
}
