"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TopBar } from "./top-bar";
import { Sidebar, MobileDrawer, type NavId } from "./nav";
import { I18nContext } from "./i18n-context";
import { CallView } from "./call-view";
import { MobileCallView } from "./mobile-call-view";
import { MobileStatus } from "./mobile-status";
import { PersonasView } from "./personas-view";
import { ProvidersView } from "./providers-view";
import { ConversationsView } from "./conversations-view";
import { SettingsView } from "./settings-view";
import { TweaksPanel } from "./tweaks-panel";
import { RoutingNotice } from "./routing-notice";
import {
  PROVIDERS,
  TOOLS_DEFAULT,
  resolvePersona,
  toolsForProvider,
  type Provider,
  type Tool,
} from "@/lib/data";
import type { Lang } from "@/lib/lang";
import { findPersona } from "@/lib/personas";
import { usePersona } from "@/hooks/use-persona";
import { makeT } from "@/lib/i18n";
import { useJaFonts } from "@/hooks/use-ja-fonts";
import { useRestartAfterRoute, useSessionRouting } from "@/hooks/use-session-routing";
import { useTweaks } from "@/hooks/use-tweaks";
import { useGatewayPicks } from "@/hooks/use-gateway-picks";
import { useLmModel } from "@/hooks/use-lm-model";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNavKeys } from "@/hooks/use-nav-keys";
import { SOURCE_ENGINE, useResume, useSpendResumeAfterCall } from "@/hooks/use-resume";
import type { ConversationDetail } from "@/lib/conversations/types";
import { syncAccount } from "@/lib/auth/client";
import { flushIngests } from "@/lib/memory/ingest-queue";
import { isLive } from "@/lib/realtime/types";
import { resolveGatewayCascade } from "@/lib/realtime/gateway-cascade-config";
import { jaVoiceName } from "@/lib/realtime/ja-voice";
import { providerModelLabel, resolveLmModel } from "@/lib/realtime/lm-config";
import { providerExecLabel } from "@/lib/realtime/voice-config";
import { useRealtimeSession } from "@/lib/realtime/use-realtime-session";

export function AppShell() {
  const [tweaks, setTweak] = useTweaks();
  const [lmModelId, setLmModelId] = useLmModel();
  const [gatewayPicks, setGatewayPick] = useGatewayPicks();
  const [nav, setNav] = useState<NavId>("call");
  const [menuOpen, setMenuOpen] = useState(false);
  // Transport + session language, and what happens when either changes
  // (JA failover, EN downgrade, new session on a live change).
  const routing = useSessionRouting();
  const { lang, provider } = routing;
  const [persona, setPersona] = usePersona(provider);
  const [tools, setTools] = useState<Tool[]>(TOOLS_DEFAULT);
  const isMobile = useMediaQuery("(max-width: 760px)");
  // Bind the C/H/P/V/S section keys the sidebar advertises.
  useNavKeys(setNav);
  // A stored conversation the next call continues (its own transport, same persona).
  const resume = useResume(provider, persona);
  // Sign-in: the first browser gives the account the id its history is under,
  // then every browser takes the account's id (lib/auth/client.ts).
  const clearResumeRef = useRef(resume.clear);
  clearResumeRef.current = resume.clear;
  useEffect(() => {
    void syncAccount().then((sync) => {
      // A call picked for CONTINUE belongs to the id this browser had before.
      if (sync?.changed) clearResumeRef.current();
      // Signed in: save the calls whose ingest was lost (an expired sign-in).
      if (sync) void flushIngests();
    });
  }, []);
  const memoryEnabled = tools.find((tool) => tool.name === "memory.recall")?.on ?? true;
  const webSearch = tools.find((tool) => tool.name === "search.web")?.on ?? true;
  const shownTools = toolsForProvider(tools, provider);

  const session = useRealtimeSession({
    provider,
    persona,
    lang,
    lmModelId,
    gatewayPicks,
    voiceBargeIn: tweaks.voiceBargeIn,
    pushToTalk: tweaks.pushToTalk,
    resume: resume.armed,
    memoryEnabled,
    webSearch,
  });
  useSpendResumeAfterCall(resume, session.callState, routing.restartPending);
  // What the UI shows as the active model — tracks the LM picker for the cascades.
  const activeLm =
    provider.engine === "gateway-cascade"
      ? resolveGatewayCascade(gatewayPicks, lang).lm.id
      : lmModelId;
  const providerModel = providerModelLabel(provider, activeLm, lang);
  // Execution mode — for cascade, computed from the resolved backends.
  const providerExec = providerExecLabel(provider, resolveLmModel(lmModelId).backend);
  useRestartAfterRoute(session, routing);
  const setLang = (next: Lang) => routing.changeLang(next, session);
  const setProvider = (next: Provider) => routing.changeProvider(next, session);
  // CONTINUE on a stored call: its persona, on the transport that stored it, in
  // the language it ran in.
  const continueConversation = (detail: ConversationDetail) => {
    const target = findPersona(detail.personaId);
    const transport = PROVIDERS.find((p) => p.engine === SOURCE_ENGINE[detail.source]);
    if (!target || !transport || isLive(session.callState)) return;
    setPersona(target);
    routing.routeTo(transport, detail.lang, session);
    resume.select(detail);
    setNav("call");
  };
  // The persona as displayed in the session language (engines key off persona.id).
  const shown = resolvePersona(persona, lang);
  // The session language is also the UI locale.
  const t = useMemo(() => makeT(lang), [lang]);
  useJaFonts(tweaks.jaSans, tweaks.jaSerif);

  const sidebar = (onNav: (id: NavId) => void) => (
    <Sidebar
      nav={nav}
      setNav={onNav}
      persona={shown}
      provider={provider}
      providerModel={providerModel}
      providerExec={providerExec}
    />
  );

  const callProps = {
    tweaks,
    session,
    persona: shown,
    provider,
    lang,
    setLang,
    tools: shownTools,
    resuming: resume.armed,
    onClearResume: resume.clear,
  };

  return (
    <I18nContext.Provider value={t}>
      <div
        className={`tsubaki ${tweaks.dark ? "tsubaki-dark" : ""} ${isMobile ? "tb-mobile" : ""} ${tweaks.dock === "sidebar" && !isMobile ? "tb-tweaks-in-side" : ""} ${tweaks.dock === "top-right" && isMobile ? "tb-tweaks-in-bar" : ""}`}
        data-lang={lang}
      >
        <TopBar
          callState={session.callState}
          compact={isMobile}
          onMenu={isMobile ? () => setMenuOpen((o) => !o) : undefined}
          menuOpen={menuOpen}
        />
        {isMobile && (
          <MobileStatus
            personaName={shown.name}
            providerName={provider.name}
            callState={session.callState}
          />
        )}
        <div className="tb-shell">
          {!isMobile && sidebar(setNav)}
          <main className="tb-main">
            <RoutingNotice
              notice={routing.notice}
              personaId={persona.id}
              jaVoice={jaVoiceName(provider, persona.id, gatewayPicks)}
            />
            {nav === "call" &&
              (isMobile ? (
                <MobileCallView {...callProps} />
              ) : (
                <CallView {...callProps} providerModel={providerModel} />
              ))}
            {nav === "conversations" && (
              <ConversationsView
                lang={lang}
                resumeId={resume.target?.id ?? null}
                callLive={isLive(session.callState)}
                onContinue={continueConversation}
                onClearResume={resume.clear}
              />
            )}
            {nav === "personas" && (
              <PersonasView
                persona={persona}
                setPersona={setPersona}
                provider={provider}
                jaVoiceOf={(id) => jaVoiceName(provider, id, gatewayPicks)}
                lang={lang}
                setLang={setLang}
                accent={tweaks.accent}
              />
            )}
            {nav === "providers" && (
              <ProvidersView
                provider={provider}
                setProvider={setProvider}
                accent={tweaks.accent}
                lmModelId={lmModelId}
                setLmModelId={setLmModelId}
                gatewayPicks={gatewayPicks}
                setGatewayPick={setGatewayPick}
                lang={lang}
              />
            )}
            {nav === "settings" && (
              <SettingsView
                accent={tweaks.accent}
                provider={provider}
                lang={lang}
                setLang={setLang}
                tools={shownTools}
                setTools={setTools}
                muted={session.muted}
                onMutedChange={(m) => {
                  if (m !== session.muted) session.toggleMute();
                }}
                bargeIn={tweaks.voiceBargeIn}
                onBargeInChange={(v) => setTweak("voiceBargeIn", v)}
                pushToTalk={tweaks.pushToTalk}
                onPushToTalkChange={(v) => setTweak("pushToTalk", v)}
              />
            )}
          </main>
        </div>
        {/* Mobile reaches the same sections through a drawer hosting the
          desktop Sidebar. */}
        {isMobile && (
          <MobileDrawer open={menuOpen} onClose={() => setMenuOpen(false)}>
            {sidebar((id) => {
              setNav(id);
              setMenuOpen(false);
            })}
          </MobileDrawer>
        )}
        <TweaksPanel tweaks={tweaks} setTweak={setTweak} />
      </div>
    </I18nContext.Provider>
  );
}
