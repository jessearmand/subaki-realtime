// Every browser request to this app's own host goes through `apiFetch`.
//
// Behind the tunnel, Cloudflare Access answers for us once the sign-in expires.
// By default it redirects to its login page on another origin, which fetch can
// only report as a network failure. With `X-Requested-With: XMLHttpRequest` it
// answers 401 instead, so the app can say what happened. The fix for the user
// is a reload: a page load can renew the session or ask for the login, a
// background request can't.

import { isSignInRefusal } from "./sign-in";

/** Status caption for a call; localized through CAPTION_KEYS (lib/i18n.ts). */
export const SIGN_IN_EXPIRED_CAPTION = "— sign-in expired, reload the page —";

export class SignInExpiredError extends Error {
  constructor() {
    super("sign-in expired");
    this.name = "SignInExpiredError";
  }
}

const listeners = new Set<() => void>();

/** Run `listener` whenever a request finds the sign-in expired. */
export function onSignInExpired(listener: () => void): void {
  listeners.add(listener);
}

/** fetch for our own host; throws SignInExpiredError when the sign-in is gone. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  const res = await fetch(path, { ...init, headers });
  if (isSignInRefusal(res)) {
    for (const listener of listeners) listener();
    throw new SignInExpiredError();
  }
  return res;
}

/** The caption for a failed request: the sign-in one when that is why, else `fallback`. */
export function requestFailureCaption(err: unknown, fallback: string): string {
  return err instanceof SignInExpiredError ? SIGN_IN_EXPIRED_CAPTION : fallback;
}
