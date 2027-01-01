import { Fragment } from "react";
import { Tag, Hr, Spec } from "./primitives";
import { ModelPicker } from "./model-picker";
import { useT } from "./i18n-context";
import { formatExec, type Translate } from "@/lib/i18n";
import { PROVIDERS, type JaSupport, type Provider } from "@/lib/data";
import {
  GATEWAY_LEGS,
  gatewayLegModels,
  resolveGatewayCascade,
  type GatewayLeg,
  type GatewayPicks,
} from "@/lib/realtime/gateway-cascade-config";
import { lmModelsForEngine, providerModelLabel, resolveLmModel } from "@/lib/realtime/lm-config";
import {
  DEFAULT_STT_BACKEND_ID,
  DEFAULT_TTS_BACKEND_ID,
  providerExecLabel,
} from "@/lib/realtime/voice-config";
import type { CSSProperties } from "react";
import type { Lang } from "@/lib/lang";

const FULL_DUPLEX_ENGINES = new Set<Provider["engine"]>(["openai-live", "moshi"]);

/** Who decides that the visitor has finished speaking. */
function turnSpec(t: Translate, engine: Provider["engine"]): { value: string; sub: string } {
  if (engine === "cascade") return { value: "Silero VAD", sub: t("spec.turn.cascadeSub") };
  if (engine === "gateway-cascade") {
    return { value: t("spec.turn.transcriber"), sub: t("spec.turn.transcriberSub") };
  }
  const kind = FULL_DUPLEX_ENGINES.has(engine) ? "duplex" : "server";
  return { value: t(`spec.turn.${kind}`), sub: t(`spec.turn.${kind}Sub`) };
}

/** Marks a JA-capable transport and how it gets there (solid: agent or native voice, dashed: prompt). */
function JaMark({ level }: { level: JaSupport }) {
  const t = useT();
  return (
    <span className={`tb-ja-mark tb-ja-mark-${level}`} title={t(`providers.jaMarkTitle.${level}`)}>
      {t(`providers.jaMark.${level}`)}
    </span>
  );
}

export function ProvidersView({
  provider,
  setProvider,
  accent,
  lmModelId,
  setLmModelId,
  gatewayPicks,
  setGatewayPick,
  lang,
}: {
  provider: Provider;
  setProvider: (p: Provider) => void;
  accent: string;
  lmModelId: string;
  setLmModelId: (id: string) => void;
  gatewayPicks: GatewayPicks;
  setGatewayPick: (leg: GatewayLeg, id: string) => void;
  lang: Lang;
}) {
  const t = useT();
  // Surface the headline transport changes in the active-provider detail:
  // the cascade engine (STT→LM→TTS) and neural Silero VAD turn detection.
  const isGatewayCascade = provider.engine === "gateway-cascade";
  const isCascade = provider.engine === "cascade" || isGatewayCascade;
  const turn = turnSpec(t, provider.engine);
  const gateway = resolveGatewayCascade(gatewayPicks, lang);
  // The cascade's EXECUTION cell reflects the resolved backends, so it follows
  // the LM picker live (TTS/STT come from config/voice-models.json + env).
  const lmBackend = resolveLmModel(lmModelId).backend;

  // The model choices a row offers. Only the cascades have any: the others run
  // on one fixed model, and get no inset.
  const pickersFor = (engine: Provider["engine"]) => {
    if (engine === "gateway-cascade") {
      return GATEWAY_LEGS.map((leg) => ({
        key: leg,
        label: t(`providers.${leg}Model`),
        models: gatewayLegModels(leg, lang),
        currentId: gateway[leg].id,
        onSelect: (id: string) => setGatewayPick(leg, id),
      }));
    }
    const models = lmModelsForEngine(engine);
    if (models.length < 2) return [];
    return [
      {
        key: "lm" as const,
        label: t("providers.lmModel"),
        models,
        currentId: resolveLmModel(lmModelId).id,
        onSelect: setLmModelId,
      },
    ];
  };

  return (
    <div className="tb-providers">
      <div className="tb-page-hd">
        <div>
          <div className="tb-h-eyebrow">{t("providers.eyebrow")}</div>
          <h1 className="tb-h1">{t("providers.title")}</h1>
          <p className="tb-lede">{t("providers.lede")}</p>
        </div>
        <div className="tb-page-hd-r">
          <Tag mono dot>
            {t("providers.autoFailover")}
          </Tag>
        </div>
      </div>

      <table className="tb-table">
        <thead>
          <tr>
            <th style={{ width: 32 }} />
            <th>{t("providers.th.vendor")}</th>
            <th>{t("providers.th.model")}</th>
            <th>{t("providers.th.exec")}</th>
            <th className="tb-th-note">{t("providers.th.notes")}</th>
          </tr>
        </thead>
        <tbody>
          {PROVIDERS.map((p) => {
            const on = provider.id === p.id;
            const radioStyle: CSSProperties | undefined = on
              ? { background: accent, borderColor: accent }
              : undefined;
            const pickers = pickersFor(p.engine);
            const rowLm = p.engine === "gateway-cascade" ? gateway.lm.id : lmModelId;
            return (
              <Fragment key={p.id}>
                <tr className={on ? "on" : ""} onClick={() => setProvider(p)}>
                  <td className="tb-table-radio">
                    <span className={on ? "on" : ""} style={radioStyle} />
                  </td>
                  <td className="tb-table-vendor">
                    {p.name}
                    {p.ja && <JaMark level={p.ja} />}
                  </td>
                  <td className="tb-mono-num">{providerModelLabel(p, rowLm, lang)}</td>
                  <td>
                    <Tag mono dot>
                      {formatExec(t, providerExecLabel(p, lmBackend))}
                    </Tag>
                  </td>
                  <td className="tb-table-note">{t(`prov.note.${p.id}`, null, p.note)}</td>
                </tr>
                {pickers.length > 0 && (
                  <tr className={`tb-prov-inset-row ${on ? "on" : ""}`}>
                    <td />
                    <td colSpan={4} className="tb-prov-inset">
                      {pickers.map(({ key, ...picker }) => (
                        <ModelPicker key={key} {...picker} accent={accent} />
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>

      <div className="tb-prov-detail">
        <Hr label={t("providers.active", { name: provider.name })} />
        <div className="tb-prov-specs">
          <Spec
            label={t("spec.engine")}
            value={provider.engine ? provider.engine.toUpperCase() : t("spec.engine.mock")}
            sub={
              isCascade
                ? "STT → LM → TTS"
                : t(provider.engine ? "spec.engine.native" : "spec.engine.preview")
            }
          />
          {isCascade ? (
            <Spec
              label={t("spec.voiceLegs")}
              value={
                isGatewayCascade
                  ? `TTS ${gateway.tts.label} · STT ${gateway.stt.label}`
                  : `TTS ${DEFAULT_TTS_BACKEND_ID.toUpperCase()} · STT ${DEFAULT_STT_BACKEND_ID.toUpperCase()}`
              }
              sub={
                isGatewayCascade
                  ? "gateway-cascade.json"
                  : "NEXT_PUBLIC_*_BACKEND · voice-models.json"
              }
            />
          ) : (
            <Spec label={t("spec.codec")} value="opus 48k mono" sub={t("spec.codec.sub")} />
          )}
          <Spec label={t("spec.turn")} value={turn.value} sub={turn.sub} />
          <Spec
            label={t("spec.language")}
            value={t(provider.ja ? "spec.language.both" : "spec.language.enOnly")}
            sub={t(`spec.language.sub.${provider.ja ?? "none"}`)}
          />
          <Spec label={t("spec.tools")} value={t("spec.tools.value")} sub={t("spec.tools.sub")} />
        </div>
      </div>
    </div>
  );
}
