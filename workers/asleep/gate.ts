// What the Worker answers. It sees only requests Cloudflare Access let through,
// and those another Worker sends through a service binding.

/** Asked by page.html; answered here, never by the app. */
export const AWAKE_PATH = "/_awake";

/**
 * Cloudflare's own status for "no origin to talk to": error 1033 when no
 * cloudflared is connected. A 502 is different: the tunnel is up and the app isn't.
 */
const TUNNEL_DOWN = 530;

type Fetch = (request: Request) => Promise<Response>;

/** An Access service token, kept as this Worker's secrets. */
export type AccessToken = { ACCESS_CLIENT_ID?: string; ACCESS_CLIENT_SECRET?: string };

function isPageLoad(request: Request): boolean {
  return request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
}

/**
 * Called through a service binding (kikaigo.dev does), the probe carries nobody's
 * sign-in, so Access may answer it before the tunnel does. The service token gets
 * it through. Access's own answers, a 401 or a login redirect, are not her: only
 * the front page itself counts.
 */
async function isAwake(request: Request, token: AccessToken, origin: Fetch): Promise<boolean> {
  const headers = new Headers(request.headers);
  if (token.ACCESS_CLIENT_ID && token.ACCESS_CLIENT_SECRET) {
    headers.set("CF-Access-Client-Id", token.ACCESS_CLIENT_ID);
    headers.set("CF-Access-Client-Secret", token.ACCESS_CLIENT_SECRET);
  }
  const probe = new Request(new URL("/", request.url), {
    method: "HEAD",
    headers,
    redirect: "manual",
    cache: "no-store",
  });
  try {
    return (await origin(probe)).ok;
  } catch {
    return false;
  }
}

export async function handle(
  request: Request,
  page: string,
  token: AccessToken = {},
  origin: Fetch = (r) => fetch(r),
): Promise<Response> {
  if (new URL(request.url).pathname === AWAKE_PATH) {
    const awake = await isAwake(request, token, origin);
    return Response.json({ awake }, { headers: { "Cache-Control": "no-store" } });
  }

  const response = await origin(request);
  // API calls and assets keep the 530, so an open console sees a plain failure, not HTML.
  if (response.status !== TUNNEL_DOWN || !isPageLoad(request)) return response;

  return new Response(page, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "60",
    },
  });
}
