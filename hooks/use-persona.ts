"use client";

// The armed persona. A standalone persona exists only on some transports. On
// any other, the last Tsubaki aspect takes over as the selection, so returning
// later never swaps who the visitor is talking to. This happens during render,
// not in an effect: a route change can never start a call with a persona the
// new transport doesn't have.

import { useState } from "react";
import { PERSONAS, type Persona, type Provider } from "@/lib/data";
import { runsOn } from "@/lib/personas";

export function usePersona(provider: Provider): [Persona, (next: Persona) => void] {
  const [selected, setSelected] = useState<Persona>(PERSONAS[0]);
  const [lastAspect, setLastAspect] = useState<Persona>(PERSONAS[0]);
  const select = (next: Persona) => {
    setSelected(next);
    if (!next.standalone) setLastAspect(next);
  };
  const available = runsOn(selected, provider);
  if (!available) setSelected(lastAspect);
  return [available ? selected : lastAspect, select];
}
