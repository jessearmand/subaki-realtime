import { useEffect, useState, type CSSProperties } from "react";
import { Hr, FieldRow, SwitchRow, ToolRow } from "./primitives";
import { useT } from "./i18n-context";
import { MicSelector } from "@/components/ui/mic-selector";
import { useAudioOutputDevices } from "@/hooks/use-audio-output-devices";
import { LangSwitch } from "./lang-switch";
import { AccountField } from "./account-field";
import { ProviderKeys } from "./provider-keys";
import { PROVIDERS, type Provider, type Tool } from "@/lib/data";
import type { Lang } from "@/lib/lang";

/** The rows a switch works on, as the Providers table names them. */
const names = (works: (p: Provider) => boolean) => PROVIDERS.filter(works).map((p) => p.name);
const BARGE_IN_ROWS = names((p) => p.bargeIn === "setting");
const SEND_TURN_ROWS = names((p) => !!p.sendTurn);

export function SettingsView({
  accent,
  provider,
  lang,
  setLang,
  tools,
  setTools,
  muted,
  onMutedChange,
  bargeIn,
  onBargeInChange,
  pushToTalk,
  onPushToTalkChange,
}: {
  accent: string;
  /** Active transport: decides which BEHAVIOUR switches apply. */
  provider: Provider;
  /** Session language — interface and voice. */
  lang: Lang;
  setLang: (lang: Lang) => void;
  tools: Tool[];
  setTools: (updater: (prev: Tool[]) => Tool[]) => void;
  muted: boolean;
  onMutedChange: (m: boolean) => void;
  /** Voice barge-in — user speech interrupts the agent (where Provider.bargeIn is "setting"). */
  bargeIn: boolean;
  onBargeInChange: (v: boolean) => void;
  /** Push-to-talk — only the Send button ends a turn (where Provider.sendTurn is set). */
  pushToTalk: boolean;
  onPushToTalkChange: (v: boolean) => void;
}) {
  const t = useT();
  const [device, setDevice] = useState("");
  const outputs = useAudioOutputDevices();
  const [out, setOut] = useState("");
  const [latency, setLatency] = useState(220);
  const [vad, setVad] = useState(0.65);
  const [denoise, setDenoise] = useState(true);

  // Default the output selection to the first real device once enumerated.
  useEffect(() => {
    if (!out && outputs.length > 0) setOut(outputs[0].deviceId);
  }, [out, outputs]);

  /** Why a switch is off limits here, and where it works. */
  const offNote = (why: string, rows: string[]) =>
    [why, t("field.switchOnly", { names: rows.join(t("list.and")) })].join(
      lang === "ja" ? "" : " ",
    );
  const bargeInNote =
    provider.bargeIn === "setting"
      ? t("field.interruptions.note")
      : offNote(
          t(`field.interruptions.${provider.bargeIn}`, { name: provider.name }),
          BARGE_IN_ROWS,
        );
  const pttNote = provider.sendTurn
    ? t("field.ptt.note")
    : offNote(t("field.ptt.none", { name: provider.name }), SEND_TURN_ROWS);

  const accentColor = { accentColor: accent } as CSSProperties;
  const toggleTool = (name: string) =>
    setTools((prev) => prev.map((x) => (x.name === name ? { ...x, on: !x.on } : x)));

  return (
    <div className="tb-settings">
      <div className="tb-page-hd">
        <div>
          <div className="tb-h-eyebrow">{t("settings.eyebrow")}</div>
          <h1 className="tb-h1">{t("settings.title")}</h1>
          <p className="tb-lede">{t("settings.lede")}</p>
        </div>
      </div>

      <div className="tb-settings-grid">
        {/* GENERAL spans the full width so the 2×2 grid below keeps its order:
            AUDIO IN | AUDIO OUT, BEHAVIOUR | TOOLS. */}
        <section className="tb-settings-sec tb-settings-sec-wide">
          <Hr label={t("sec.general")} />
          <FieldRow label={t("field.language")} hint={t("field.language.hint")}>
            <LangSwitch lang={lang} onChange={setLang} />
          </FieldRow>
          <AccountField />
          <ProviderKeys />
        </section>

        <section className="tb-settings-sec">
          <Hr label={t("sec.audioIn")} />
          <FieldRow label={t("field.inputDevice")}>
            <MicSelector
              value={device}
              onValueChange={setDevice}
              muted={muted}
              onMutedChange={onMutedChange}
              className="w-full sm:w-full"
            />
          </FieldRow>
          <FieldRow label={t("field.level")}>
            <div className="tb-meter">
              <span style={{ width: "58%", background: accent }} />
            </div>
          </FieldRow>
          <FieldRow label={t("field.denoise")}>
            <SwitchRow value={denoise} onChange={setDenoise} />
          </FieldRow>
          <FieldRow label={t("field.vad")} hint={t("field.vad.hint", { v: vad.toFixed(2) })}>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={vad}
              onChange={(e) => setVad(parseFloat(e.target.value))}
              className="tb-range"
              style={accentColor}
            />
          </FieldRow>
        </section>

        <section className="tb-settings-sec">
          <Hr label={t("sec.audioOut")} />
          <FieldRow label={t("field.outputDevice")}>
            <select className="tb-select" value={out} onChange={(e) => setOut(e.target.value)}>
              {outputs.length === 0 ? (
                <option value="">System default</option>
              ) : (
                outputs.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))
              )}
            </select>
          </FieldRow>
          <FieldRow label={t("field.volume")}>
            <input type="range" defaultValue="70" className="tb-range" style={accentColor} />
          </FieldRow>
          <FieldRow label={t("field.spatial")}>
            <SwitchRow value={false} onChange={() => {}} />
          </FieldRow>
        </section>

        <section className="tb-settings-sec">
          <Hr label={t("sec.behaviour")} />
          <FieldRow label={t("field.latency")} hint={t("field.latency.hint", { ms: latency })}>
            <input
              type="range"
              min="80"
              max="600"
              step="10"
              value={latency}
              onChange={(e) => setLatency(parseInt(e.target.value))}
              className="tb-range"
              style={accentColor}
            />
            <div className="tb-range-scale">
              <span>80</span>
              <span>240</span>
              <span>400</span>
              <span>600</span>
            </div>
          </FieldRow>
          <FieldRow label={t("field.interruptions")} hint={t("field.interruptions.hint")}>
            <SwitchRow
              value={bargeIn}
              onChange={onBargeInChange}
              disabled={provider.bargeIn !== "setting"}
              describedBy="barge-in-note"
            />
            <p id="barge-in-note" className="tb-settings-note">
              {bargeInNote}
            </p>
          </FieldRow>
          <FieldRow label={t("field.ptt")} hint={t("field.ptt.hint")}>
            <SwitchRow
              value={pushToTalk}
              onChange={onPushToTalkChange}
              disabled={!provider.sendTurn}
              describedBy="ptt-note"
            />
            <p id="ptt-note" className="tb-settings-note">
              {pttNote}
            </p>
          </FieldRow>
        </section>

        <section className="tb-settings-sec">
          <Hr label={t("sec.tools")} />
          {tools.map((tool) => (
            <ToolRow
              key={tool.name}
              name={tool.name}
              label={tool.label}
              labelKey={tool.labelKey}
              on={tool.on}
              preview={tool.preview}
              onToggle={() => toggleTool(tool.name)}
            />
          ))}
        </section>
      </div>
    </div>
  );
}
