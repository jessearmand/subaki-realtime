# Serving Tsubaki behind Cloudflare Access

`mise run serve` builds the app and serves it from this Mac through a Cloudflare
Tunnel at **tsubaki.kikaigo.dev**, with Cloudflare Access (email one-time PIN)
in front. Only addresses in the Access policy get a code; the app checks the
signed Access token again on every API route and on the STT proxy
(`lib/auth/require-user.ts`).

## One-time setup

1. In the Zero Trust dashboard, add a self-hosted Access application for
   `tsubaki.kikaigo.dev` (all paths), with an Allow policy on your email and
   the One-time PIN login method. Copy the team domain and the AUD tag.
2. `cloudflared tunnel create tsubaki`, then
   `cloudflared tunnel route dns tsubaki tsubaki.kikaigo.dev` (this makes the
   DNS record). Copy `config/cloudflared.example.yml` to `config/cloudflared.yml`
   and put in the tunnel's credentials file.
3. Store these in fnox. `fnox.toml` lists all four under its `tunnel` profile:

   | Secret | Value |
   | --- | --- |
   | `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | From step 1. Set both: one without the other refuses everybody |
   | `TSUBAKI_OWNER_EMAILS` | Who may use the server's own provider keys |
   | `TSUBAKI_MASTER_KEY` | 32 random bytes: `openssl rand -base64 32` |

   `mise run dev` doesn't load that profile, so localhost keeps the dev user.
   It also has no master key there, so Settings can't save keys on localhost.
   To allow that, list `TSUBAKI_MASTER_KEY` under `[secrets]` as well, with the
   **same value**: localhost and the tunnel share the owner's saved keys.
4. Open `http://localhost:3000` once in the browser that holds your history:
   it gives your account its visitor id, and every device you sign in on then
   shows the same calls and memories.

## Running it

```bash
mise run serve
```

This builds the app, then runs it on `127.0.0.1:3100`, a second STT proxy on
`127.0.0.1:3101`, and the tunnel. `mise run dev` keeps ports 3000 and 3001, so
both can run at once.

## While the tunnel is down

`workers/asleep` is a Cloudflare Worker on
`tsubaki.kikaigo.dev/*`. It passes every request on to the tunnel, and when no
`cloudflared` is connected it answers page loads with its own page: Tsubaki
asleep, as a closed camellia bud. The page asks `/_awake` every 30 s (or when
you knock) and opens the console once the app answers. Access still comes
first, so a signed-out visitor signs in before seeing it. Deploy it with
`mise run asleep-deploy` (Node 22.18+, and `bunx cf auth login` once); to look
at the page alone, open `workers/asleep/page.html` in a browser.

So that kikaigo.dev can ask `/_awake` with nobody signed in, the Worker needs an
Access service token, allowed on the application by a Service Auth policy and
stored as its secrets `ACCESS_CLIENT_ID` and `ACCESS_CLIENT_SECRET`.

## Provider keys

Settings → PROVIDER KEYS saves your own API keys, sealed with
AES-256-GCM under `TSUBAKI_MASTER_KEY` on the Archil disk (`lib/keys/`). The
page only ever sees each key's state. A route uses your own key first; only
an owner (`TSUBAKI_OWNER_EMAILS`, and the dev user) falls back to the fnox
keys. If you lose the master key, the saved keys can't be read: type them
again. A removed or replaced key can keep working on the STT proxy for up to
30 s, until its read cache expires. `MEM0_API_KEY` and `ARCHIL_API_KEY`
stay server keys.

## Testing an expired sign-in

`mise run access-sim` runs the dev server behind a local stand-in for the Access
edge, at `http://localhost:3290`. It never touches Cloudflare.

```bash
mise run access-sim-expire        # expire the sign-in now (-- <seconds> for later)
mise run access-sim-restore       # sign in again
```
