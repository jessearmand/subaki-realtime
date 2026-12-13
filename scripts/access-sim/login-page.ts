// The stand-in team domain's login page. Real Access may sign the visitor back
// in silently (a live global session) or ask for the one-time code; here one
// button does it, so a test can click through and a person can see the flow.

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function loginPage(redirectUrl: string): Response {
  const target = escapeHtml(redirectUrl);
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign in (Access simulation)</title></head>
<body>
<main>
  <h1>Sign in (Access simulation)</h1>
  <p>The simulated Cloudflare Access session has expired.</p>
  <form method="post" action="/cdn-cgi/access/callback">
    <input type="hidden" name="redirect_url" value="${target}">
    <button type="submit">Sign in again</button>
  </form>
</main>
</body>
</html>
`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" },
  });
}
