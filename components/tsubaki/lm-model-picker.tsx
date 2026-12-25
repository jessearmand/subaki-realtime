import { useId, useState } from "react";
import { useT } from "./i18n-context";
import { resolveLmModel, type LmModel } from "@/lib/realtime/lm-config";

/**
 * The LM MODEL inset under a provider with a multi-model catalog. Collapsed, it
 * is one line with the current model; expanded, it lists the catalog.
 */
export function LmModelPicker({
  models,
  modelId,
  accent,
  onSelect,
}: {
  models: LmModel[];
  modelId: string;
  accent: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const listId = useId();
  const [open, setOpen] = useState(false);
  // Resolved, not the saved id: that model may have left the catalog.
  const current = resolveLmModel(modelId);

  return (
    <div className="tb-prov-inset-inner">
      <button
        type="button"
        className="tb-prov-inset-toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <span className="tb-prov-inset-l">{t("providers.lmModel")}</span>
        <span className="tb-prov-inset-current">{current.label}</span>
        <span className="tb-prov-inset-count">
          {t("providers.lmModel.count", { n: models.length })}
        </span>
        <span className="tb-prov-inset-mark" aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>
      <div id={listId} className="tb-prov-models" hidden={!open}>
        {models.map((m) => {
          const selected = m.id === current.id;
          return (
            <button
              key={m.id}
              type="button"
              className={`tb-prov-model ${selected ? "on" : ""}`}
              style={selected ? { borderColor: accent, color: accent } : undefined}
              aria-pressed={selected}
              onClick={() => onSelect(m.id)}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
