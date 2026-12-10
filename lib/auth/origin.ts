// The origin the browser used. Behind the tunnel, Next sees cloudflared's
// plain-http hop to 127.0.0.1; cloudflared keeps the public Host and adds
// X-Forwarded-Proto, so an OAuth redirect still points at https://<host>.

export function publicOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  return `${proto === "https" ? "https" : "http"}://${host}`;
}
