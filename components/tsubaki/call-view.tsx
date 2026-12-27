import { useEffect, useState } from "react";
import { Btn, Tag } from "./primitives";
import { ScrollGlyph } from "./glyphs";
import { CallOrb } from "./call-orb";
import { CallCaption } from "./call-caption";
import { CallControls } from "./call-controls";
import { CallResumeBar } from "./call-resume-bar";
import { TranscriptDrawer } from "./transcript-drawer";
import { LangSwitch } from "./lang-switch";
import { useT } from "./i18n-context";
import { isLive, isManualTurn, type SessionApi } from "@/lib/realtime/types";
import type { Provider, ResolvedPersona, Tool } from "@/lib/data";
import type { Lang } from "@/lib/lang";
import type { Tweaks } from "@/hooks/use-tweaks";
import type { ConversationDetail } from "@/lib/conversations/types";

export interface CallViewProps {
  tweaks: Tweaks;
  session: SessionApi;
  /** The armed persona, resolved to the session language. */
  persona: ResolvedPersona;
  provider: Provider;
  /** Display model — tracks the cascade LM picker (see providerModelLabel). */
  providerModel: string;
  lang: Lang;
  setLang: (lang: Lang) => void;
  tools: Tool[];
  /** The stored conversation this call continues, if any. */
  resuming: ConversationDetail | null;
  onClearResume: () => void;
}

/** The desktop call view. Phones get MobileCallView, built from the same parts. */
export function CallView({
  tweaks,
  session,
  persona,
  provider,
  providerModel,
  lang,
  setLang,
  tools,
  resuming,
  onClearResume,
}: CallViewProps) {
  const t = useT();
  const { callState, elapsed } = session;
  const [transcriptOpen, setTranscriptOpen] = useState(tweaks.transcript === "drawer");

  // Re-open the drawer when the user switches transcript treatment to "drawer".
  useEffect(() => {
    if (tweaks.transcript === "drawer") setTranscriptOpen(true);
  }, [tweaks.transcript]);

  const live = isLive(callState);
  const manualTurn = isManualTurn(session, tweaks.pushToTalk);
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  return (
    <div className="tb-call">
      <div className="tb-call-stage">
        <div className="tb-call-meta">
          <div className="tb-call-meta-l">
            <Tag mono dot>
              {t("call.session")} · {mm}:{ss}
            </Tag>
            {tweaks.providerPreview && (
              <Tag mono>
                {t("call.via")} {provider.name} · {providerModel}
              </Tag>
            )}
          </div>
          <div className="tb-call-meta-r">
            <LangSwitch lang={lang} onChange={setLang} />
            <Tag mono>
              {t("call.persona")} · {persona.name}
            </Tag>
          </div>
        </div>
        {resuming && <CallResumeBar resuming={resuming} live={live} onClear={onClearResume} />}

        {/* 50/50 vertical split: orb half on top, caption half on bottom. */}
        <div className="tb-call-body">
          <div className="tb-orb-area">
            <CallOrb tweaks={tweaks} session={session} />
            <div className="tb-call-state">
              <span className={`tb-call-state-dot tb-state-${callState}`} />
              <span className="tb-call-state-l">{t(`call.state.${callState}`)}</span>
              {live && (
                <span className="tb-call-state-sub">
                  — {persona.name.toLowerCase()} · {provider.name.toLowerCase()}
                </span>
              )}
            </div>
            {manualTurn && <div className="tb-call-manual-hint">{t("call.manualHint")}</div>}
          </div>

          {tweaks.transcript !== "off" && <CallCaption session={session} dark={tweaks.dark} />}
        </div>

        <CallControls tweaks={tweaks} session={session} tools={tools} className="tb-controls">
          {tweaks.transcript === "drawer" && (
            <Btn
              small
              onClick={() => setTranscriptOpen((o) => !o)}
              active={transcriptOpen}
              aria-label={t(transcriptOpen ? "aria.hideTranscript" : "aria.showTranscript")}
            >
              <ScrollGlyph />
            </Btn>
          )}
        </CallControls>
      </div>

      {tweaks.transcript === "drawer" && (
        <TranscriptDrawer
          open={transcriptOpen}
          turns={session.turns}
          personaName={persona.name}
          providerModel={providerModel}
          callState={callState}
          dark={tweaks.dark}
        />
      )}
    </div>
  );
}
