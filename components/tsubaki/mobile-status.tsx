import { useT } from "./i18n-context";
import { sessionStatusKey, type CallState } from "@/lib/realtime/types";

/** Mobile strip under the top bar: who is armed, on which transport, in every section. */
export function MobileStatus({
  personaName,
  providerName,
  callState,
}: {
  personaName: string;
  providerName: string;
  callState: CallState;
}) {
  const t = useT();
  return (
    <div className="tb-mobile-status">
      <span>
        {personaName} · {providerName}
      </span>
      <span>● {t(sessionStatusKey(callState))}</span>
    </div>
  );
}
