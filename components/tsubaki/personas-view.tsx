import { Btn } from "./primitives";
import { LangSwitch } from "./lang-switch";
import { useT } from "./i18n-context";
import { resolvePersona, type Persona, type Provider } from "@/lib/data";
import { jaAgentName, personasFor } from "@/lib/personas";
import type { Lang } from "@/lib/lang";

/** One persona, shown in the session language. */
function PersonaCard({
  p,
  index,
  lang,
  provider,
  jaVoice,
  on,
  accent,
  onSelect,
}: {
  p: Persona;
  index: number;
  lang: Lang;
  provider: Provider;
  /** Its native Japanese voice on this transport, if one is cast. */
  jaVoice: string | null;
  on: boolean;
  accent: string;
  onSelect: (p: Persona) => void;
}) {
  const t = useT();
  const r = resolvePersona(p, lang);
  const ja = lang === "ja";
  // The cast JA voice belongs to the dedicated agent; some transports
  // cast their own native voice; on a prompt-level transport the persona's usual voice speaks
  // Japanese.
  const jaAgent = provider.ja === "agent";
  let jaSupport = t("personas.jaPromptValue");
  if (jaAgent) jaSupport = jaAgentName(p.id);
  else if (jaVoice) jaSupport = t("personas.jaVoiceValue", { voice: jaVoice });
  let footVoice = r.voice;
  if (ja && jaVoice) footVoice = jaVoice;
  else if (ja && !jaAgent) footVoice = p.voice;
  return (
    <div className={`tb-persona-card ${on ? "on" : ""}`} onClick={() => onSelect(p)}>
      <div className="tb-persona-top">
        <div className="tb-persona-num">{String(index + 1).padStart(2, "0")}</div>
        <div
          className="tb-persona-dot"
          style={{
            background: on ? accent : `color-mix(in srgb, ${accent} 26%, #000)`,
            boxShadow: on ? `0 0 0 4px color-mix(in srgb, ${accent} 22%, transparent)` : "none",
          }}
          role="img"
          aria-label={t(on ? "aria.activePersona" : "aria.inactivePersona")}
        />
      </div>
      <div className="tb-persona-name">
        {r.name}
        {ja && (
          <span className="tb-name-sub" lang="en">
            {p.name}
          </span>
        )}
      </div>
      <div className="tb-persona-accent">
        {r.accent} · {r.aspect}
      </div>
      {p.standalone && <div className="tb-persona-solo">{t("personas.standalone")}</div>}
      <div className="tb-persona-traits">
        {r.traits.map((trait) => (
          <span key={trait} className="tb-trait">
            {trait}
          </span>
        ))}
      </div>
      <p className="tb-persona-desc">{r.desc}</p>
      {ja && r.greet && (
        <div className="tb-ja-greet">
          <span className="tb-ja-greet-l">{t("personas.firstMessage")}</span>
          <span className="tb-ja-greet-t">{r.greet}</span>
        </div>
      )}
      {ja && (
        <div className="tb-ja-support">
          <span className="tb-ja-support-l">
            {t(jaAgent ? "personas.jaAgent" : "personas.jaPrompt")}
          </span>
          <span className="tb-ja-support-v">
            {provider.name} · {jaSupport}
          </span>
        </div>
      )}
      <div className="tb-persona-foot">
        <span className="tb-mono-num">{r.rateLabel}</span>
        <span className="tb-mono-num">{footVoice}</span>
      </div>
    </div>
  );
}

export function PersonasView({
  persona,
  setPersona,
  provider,
  jaVoiceOf,
  lang,
  setLang,
  accent,
}: {
  persona: Persona;
  setPersona: (p: Persona) => void;
  /** Active transport — decides whether Japanese uses a cast agent voice. */
  provider: Provider;
  jaVoiceOf: (personaId: string) => string | null;
  lang: Lang;
  setLang: (lang: Lang) => void;
  accent: string;
}) {
  const t = useT();
  return (
    <div className="tb-personas">
      <div className="tb-page-hd">
        <div>
          <div className="tb-h-eyebrow">{t("personas.eyebrow")}</div>
          <h1 className="tb-h1">{t("personas.title")}</h1>
          <p className="tb-lede">{t("personas.lede")}</p>
        </div>
        <div className="tb-page-hd-r">
          <span className="tb-lang-field">
            <span className="tb-lang-field-l">{t("lang.label")}</span>
            <LangSwitch lang={lang} onChange={setLang} />
          </span>
          <Btn small>{t("personas.clone")}</Btn>
          <Btn small>{t("personas.import")}</Btn>
        </div>
      </div>

      <div className="tb-grid">
        {personasFor(provider).map((p, i) => (
          <PersonaCard
            key={p.id}
            p={p}
            index={i}
            lang={lang}
            provider={provider}
            jaVoice={jaVoiceOf(p.id)}
            on={persona.id === p.id}
            accent={accent}
            onSelect={setPersona}
          />
        ))}

        <div className="tb-persona-card tb-persona-empty">
          <div className="tb-persona-num">+</div>
          <div className="tb-persona-name">{t("slot.name")}</div>
          <p className="tb-persona-desc">{t("slot.desc")}</p>
          <div className="tb-persona-drop">
            <span>{t("slot.drop")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
