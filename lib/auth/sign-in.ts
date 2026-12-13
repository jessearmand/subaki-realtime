// The one marker of "this request has no valid sign-in", shared by the server
// (require-user.ts) and the browser (api-fetch.ts).
//
// Cloudflare Access answers an expired session with a 401 carrying this
// WWW-Authenticate scheme, and our own gate sends the same. The scheme matters:
// some routes pass on a provider's 401, which is about a key, not the visitor.

export const SIGN_IN_SCHEME = "Cloudflare-Access";

/** True for a 401 that means "sign in", from Access or from requireIdentity. */
export function isSignInRefusal(res: Response): boolean {
  if (res.status !== 401) return false;
  const scheme = res.headers.get("WWW-Authenticate")?.trim().split(/[\s,]/)[0];
  return scheme?.toLowerCase() === SIGN_IN_SCHEME.toLowerCase();
}
