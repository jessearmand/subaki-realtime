// Ports of the Access simulation (`mise run access-sim`). They stay clear of
// dev (:3000/:3001) and of `mise run serve` (:3100/:3101), which may be running.

function port(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a port number`);
  return value;
}

/** Open the app here: the stand-in for the public hostname. */
export const EDGE_PORT = port("ACCESS_SIM_PORT", 3290);
/** The stand-in team domain: login page and the expire/restore switch. */
export const TEAM_PORT = port("ACCESS_SIM_TEAM_PORT", 3291);
/** `next dev`, behind the edge. */
export const APP_PORT = port("ACCESS_SIM_APP_PORT", 3280);
/** The Mistral STT proxy, behind the edge at /stt-ws (as in config/cloudflared.example.yml). */
export const STT_PORT = port("ACCESS_SIM_STT_PORT", 3281);

export const HOST = "127.0.0.1";
export const TEAM_ORIGIN = `http://${HOST}:${TEAM_PORT}`;
