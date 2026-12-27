"use client";

// The visitor's model choices on the VERCEL CASCADE row, kept in localStorage.
// Ids are checked against the catalog where they are used
// (resolveGatewayCascade), so a stale one just means the default.

import { useCallback, useEffect, useState } from "react";
import {
  GATEWAY_LEGS,
  type GatewayLeg,
  type GatewayPicks,
} from "@/lib/realtime/gateway-cascade-config";

const KEY = "tsubaki.gateway-cascade";

function parsePicks(saved: string | null): GatewayPicks {
  const data = JSON.parse(saved ?? "null") as Record<string, unknown> | null;
  const picks: GatewayPicks = {};
  for (const leg of GATEWAY_LEGS) {
    const id = data?.[leg];
    if (typeof id === "string") picks[leg] = id;
  }
  return picks;
}

export function useGatewayPicks(): [GatewayPicks, (leg: GatewayLeg, id: string) => void] {
  const [picks, setPicks] = useState<GatewayPicks>({});

  // Hydrate after mount to avoid an SSR mismatch.
  useEffect(() => {
    try {
      setPicks(parsePicks(localStorage.getItem(KEY)));
    } catch {
      // malformed or unavailable storage: the defaults
    }
  }, []);

  const pick = useCallback(
    (leg: GatewayLeg, id: string) => {
      const next = { ...picks, [leg]: id };
      setPicks(next);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // quota or privacy mode: kept for this visit only
      }
    },
    [picks],
  );

  return [picks, pick];
}
