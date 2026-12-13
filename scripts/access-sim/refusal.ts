// What Cloudflare Access answers once a visitor's sign-in has expired, copied
// from the live edge (curl against the tunnel with no CF_Authorization cookie):
//
//   - A request carrying `X-Requested-With: XMLHttpRequest` gets 401 with a
//     small HTML body. This is what lib/auth/api-fetch.ts asks for.
//   - Anything else (a page, a plain fetch, a WebSocket upgrade) gets 302 to
//     the login page on the team domain, another origin, so a fetch that
//     follows it fails CORS and the browser reports a network error.
//
// Both carry the same WWW-Authenticate scheme (lib/auth/sign-in.ts).

const BODY_401 = `<html>
<head><title>401 Unauthorized</title></head>
<body>
<center><h1>401 Unauthorized</h1></center>
<hr><center>cloudflare</center>
</body>
</html>
`;

const NO_STORE =
  "private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0";

/** True when the page asked Access for a 401 instead of a login redirect. */
export function wantsStatus(req: Request): boolean {
  return req.headers.get("x-requested-with")?.toLowerCase() === "xmlhttprequest";
}

function wwwAuthenticate(url: URL): string {
  const resource = `${url.origin}/.well-known/cloudflare-access-protected-resource${url.pathname}`;
  return `Cloudflare-Access resource_metadata="${resource}"`;
}

/** The edge's answer to `req` while signed out; `loginUrl` is the team domain's login page. */
export function accessRefusal(req: Request, url: URL, loginUrl: string): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=UTF-8",
    "Cache-Control": NO_STORE,
    Expires: "Thu, 01 Jan 1970 00:00:01 GMT",
    "Access-Control-Allow-Credentials": "true",
    "WWW-Authenticate": wwwAuthenticate(url),
  });
  if (wantsStatus(req)) {
    headers.set("Access-Control-Allow-Headers", "x-requested-with");
    return new Response(BODY_401, { status: 401, headers });
  }
  headers.set("Location", loginUrl);
  return new Response(null, { status: 302, headers });
}
