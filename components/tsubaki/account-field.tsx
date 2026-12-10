import { useEffect, useState } from "react";
import { FieldRow } from "./primitives";
import { useT } from "./i18n-context";
import { syncAccount } from "@/lib/auth/client";
import type { AccountInfo } from "@/lib/auth/types";

/**
 * Settings → ACCOUNT. Who is signed in, and whether the account holds the
 * history of an earlier browser. History and memory follow the login, so
 * there is no id to copy between browsers any more. The shell does the sync
 * itself at load; this only shows the result.
 */
export function AccountField() {
  const t = useT();
  const [account, setAccount] = useState<AccountInfo | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void syncAccount().then((sync) => {
      if (!live) return;
      setAccount(sync?.account ?? null);
    });
    return () => {
      live = false;
    };
  }, []);

  const who =
    account === undefined
      ? "…"
      : account === null
        ? t("account.unavailable")
        : account.dev
          ? t("account.dev")
          : (account.email ?? t("account.signedIn"));

  return (
    <FieldRow label={t("field.account")} hint={t("field.account.hint")}>
      <div className="tb-account">
        <span className="tb-account-who">{who}</span>
        {account && <span className="tb-account-state">{t("account.signedIn")}</span>}
      </div>
      {account && (
        <p className="tb-settings-note">
          {account.adopted ? t("account.adopted") : t("account.pending")}
        </p>
      )}
    </FieldRow>
  );
}
