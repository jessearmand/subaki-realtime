// What the Worker answers. It sees only requests Cloudflare Access let through.

/** Asked by page.html; answered here, never by the app. */
export const AWAKE_PATH = "/_awake";

/**
 * Cloudflare's own status for "no origin to talk to": error 1033 when no
 * cloudflared is connected. A 502 is different: the tunnel is up and the app isn't.
 */
const TUNNEL_DOWN = 530;

type Fetch = (request: Request) => Promise<Response>;

function isPageLoad(request: Request): boolean {
  return request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
}

async function isAwake(request: Request, origin: Fetch): Promise<boolean> {
  const probe = new Request(new URL("/", request.url), {
    method: "HEAD",
    headers: request.headers,
    redirect: "manual",
    cache: "no-store",
  });
  try {
    return (await origin(probe)).status < 500;
  } catch {
    return false;
  }
}

export async function handle(
  request: Request,
  page: string,
  origin: Fetch = (r) => fetch(r),
): Promise<Response> {
  if (new URL(request.url).pathname === AWAKE_PATH) {
    const awake = await isAwake(request, origin);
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
