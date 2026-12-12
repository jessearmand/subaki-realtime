import { useCallback, useEffect, useState } from "react";
import { FieldRow } from "./primitives";
import { useT } from "./i18n-context";
import { SignInExpiredError, apiFetch } from "@/lib/auth/api-fetch";
import {
  KEY_PROVIDERS,
  type KeyStatus,
  type KeyStatusList,
  type ProviderId,
} from "@/lib/keys/providers";

/** YYYY-MM-DD in the visitor's own time zone. */
function day(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function send(
  provider: ProviderId,
  method: "PUT" | "DELETE",
  key?: string,
): Promise<KeyStatus | SignInExpiredError | string> {
  try {
    const res = await apiFetch(`/api/keys/${provider}`, {
      method,
      headers: key ? { "Content-Type": "application/json" } : undefined,
      body: key ? JSON.stringify({ key }) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Partial<KeyStatus> & { error?: string };
    if (!res.ok || !data.provider) return data.error ?? `HTTP ${res.status}`;
    return data as KeyStatus;
  } catch (err) {
    return err instanceof SignInExpiredError ? err : "network error";
  }
}

function KeyRow({
  status,
  writable,
  onSaved,
}: {
  status: KeyStatus;
  writable: boolean;
  onSaved: (next: KeyStatus) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { label } = KEY_PROVIDERS[status.provider];

  const run = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setError("");
    const result = await send(status.provider, method, method === "PUT" ? draft.trim() : undefined);
    setBusy(false);
    if (result instanceof SignInExpiredError) {
      setError(t("auth.expired"));
      return;
    }
    if (typeof result === "string") {
      setError(t("keys.saveFailed", { reason: result }));
      return;
    }
    // The key leaves the page as soon as it is saved.
    setDraft("");
    setEditing(false);
    onSaved(result);
  };

  const state =
    status.state === "own" && status.updatedAt
      ? t("keys.own", { date: day(status.updatedAt) })
      : t(`keys.${status.state}`);

  return (
    <div className="tb-key-row">
      <span className="tb-key-label">{label}</span>
      {editing ? (
        <form
          className="tb-key-edit"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) void run("PUT");
          }}
        >
          <input
            type="password"
            className="tb-input tb-key-input"
            value={draft}
            placeholder={t("keys.placeholder")}
            aria-label={`${label} API key`}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="tb-btn tb-btn-sm" disabled={busy || !draft.trim()}>
            {t("keys.save")}
          </button>
          <button
            type="button"
            className="tb-btn tb-btn-sm"
            disabled={busy}
            onClick={() => {
              setDraft("");
              setEditing(false);
              setError("");
            }}
          >
            {t("keys.cancel")}
          </button>
        </form>
      ) : (
        <>
          <span className="tb-key-state" data-state={status.state}>
            {state}
          </span>
          <span className="tb-key-actions">
            {status.state === "own" && (
              <button
                type="button"
                className="tb-btn tb-btn-sm"
                disabled={!writable || busy}
                onClick={() => void run("DELETE")}
              >
                {t("keys.remove")}
              </button>
            )}
            <button
              type="button"
              className="tb-btn tb-btn-sm"
              disabled={!writable || busy}
              onClick={() => setEditing(true)}
            >
              {status.state === "own" ? t("keys.replace") : t("keys.set")}
            </button>
          </span>
        </>
      )}
      {error && <p className="tb-key-error">{error}</p>}
    </div>
  );
}

/**
 * Settings → PROVIDER KEYS. The signed-in user's own API keys, sealed on the
 * server (lib/keys/store.ts). The page only ever sees each key's state and
 * date; a saved key is never sent back.
 */
export function ProviderKeys() {
  const t = useT();
  const [list, setList] = useState<KeyStatusList | null>(null);
  /** String key of why the list failed to load. */
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    apiFetch("/api/keys", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as KeyStatusList;
      })
      .then((data) => live && setList(data))
      .catch((err: unknown) => {
        if (!live) return;
        setFailed(err instanceof SignInExpiredError ? "auth.expired" : "keys.loadFailed");
      });
    return () => {
      live = false;
    };
  }, []);

  const replace = useCallback((next: KeyStatus) => {
    setList((prev) =>
      prev
        ? { ...prev, keys: prev.keys.map((k) => (k.provider === next.provider ? next : k)) }
        : prev,
    );
  }, []);

  return (
    <FieldRow label={t("field.keys")} hint={t("field.keys.hint")}>
      {failed ? (
        <p className="tb-key-error">{t(failed)}</p>
      ) : !list ? (
        <p className="tb-settings-note">…</p>
      ) : (
        <>
          <div className="tb-keys">
            {list.keys.map((status) => (
              <KeyRow
                key={status.provider}
                status={status}
                writable={list.writable}
                onSaved={replace}
              />
            ))}
          </div>
          <p className="tb-settings-note">{list.writable ? t("keys.note") : t("keys.readOnly")}</p>
        </>
      )}
    </FieldRow>
  );
}
