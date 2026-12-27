import { useId, useState } from "react";
import { useT } from "./i18n-context";

/**
 * One model choice in the inset under a provider row. Collapsed, it is one line
 * with the current model; expanded, it lists the catalog.
 */
export function ModelPicker({
  label,
  models,
  currentId,
  accent,
  onSelect,
}: {
  label: string;
  models: { id: string; label: string }[];
  /** Resolved against the catalog: a saved id may have left it. */
  currentId: string;
  accent: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const listId = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className="tb-prov-inset-inner">
      <button
        type="button"
        className="tb-prov-inset-toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <span className="tb-prov-inset-l">{label}</span>
        <span className="tb-prov-inset-current">
          {models.find((m) => m.id === currentId)?.label ?? currentId}
        </span>
        <span className="tb-prov-inset-count">
          {t("providers.modelCount", { n: models.length })}
        </span>
        <span className="tb-prov-inset-mark" aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>
      <div id={listId} className="tb-prov-models" hidden={!open}>
        {models.map((m) => {
          const selected = m.id === currentId;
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
