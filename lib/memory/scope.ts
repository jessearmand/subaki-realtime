// Which mem0 `user_id` a call's memories live under.
//
// The seven aspects are one spirit, so they share the visitor's id. A standalone
// persona is someone else, so it gets its own scope under that id. This is only
// the mem0 key: the ElevenLabs session `userId` stays the visitor id, which
// keeps history and the ingest ownership check unchanged.

import { findPersona } from "@/lib/personas";

export function memoryScope(userId: string, personaId: string | undefined): string {
  const persona = findPersona(personaId);
  return persona?.standalone ? `${userId}.${persona.id}` : userId;
}
