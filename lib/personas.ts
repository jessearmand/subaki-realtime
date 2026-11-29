// The whole persona catalogue: the seven Tsubaki aspects plus the standalone
// personas, and which of them a transport can run.

import { PERSONAS, type Persona, type Provider } from "@/lib/data";
import { STANDALONE_PERSONAS } from "@/lib/standalone-personas";

const ALL_PERSONAS: Persona[] = [...PERSONAS, ...STANDALONE_PERSONAS];

export function findPersona(id: string | undefined): Persona | undefined {
  return ALL_PERSONAS.find((p) => p.id === id);
}

export function runsOn(persona: Persona, provider: Provider): boolean {
  const { standalone } = persona;
  if (!standalone) return true;
  return !!provider.engine && standalone.engines.includes(provider.engine);
}

/** The personas to offer while this transport is selected. */
export function personasFor(provider: Provider): Persona[] {
  return ALL_PERSONAS.filter((p) => runsOn(p, provider));
}

/** The name of the persona's dedicated Japanese platform agent. */
export function jaAgentName(personaId: string): string {
  const base = findPersona(personaId)?.standalone?.agentName ?? `tsubaki-${personaId}`;
  return `${base}-ja`;
}
