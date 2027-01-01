// Which native Japanese voice a persona has on the active transport, for the
// places that name it (persona cards, the routing notice).

import type { Provider } from "@/lib/data";
import { gatewayVoice } from "./gateway-agent";
import {
  gatewayTtsVoice,
  gatewayVoiceName,
  resolveGatewayCascade,
  type GatewayPicks,
} from "./gateway-cascade-config";
import { resolveLiveVoice } from "./openai-live-voices";

/**
 * The voice's name, or null where Japanese is spoken by the persona's usual
 * voice: on every transport without a cast, and for the personas a cascade
 * speech model has no Japanese voice for.
 */
export function jaVoiceName(
  provider: Provider,
  personaId: string,
  picks: GatewayPicks,
): string | null {
  if (provider.ja !== "voice") return null;
  switch (provider.engine) {
    case "openai-live":
      return resolveLiveVoice(personaId, "ja").label;
    case "gateway": {
      const voice = gatewayVoice(personaId, "ja");
      return voice.charAt(0).toUpperCase() + voice.slice(1);
    }
    case "gateway-cascade": {
      const { tts } = resolveGatewayCascade(picks, "ja");
      const voice = gatewayTtsVoice(tts, personaId, "ja");
      if (!voice || voice === gatewayTtsVoice(tts, personaId, "en")) return null;
      return gatewayVoiceName(tts, voice);
    }
    default:
      return null;
  }
}
