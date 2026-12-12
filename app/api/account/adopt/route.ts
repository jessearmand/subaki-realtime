// POST { visitorId } → AccountInfo. Gives the account the visitor id a browser
// already holds, so its history and memory follow the login. Works once for
// each account: the first browser wins, and later calls answer 409 with the
// account as it is. Only an owner adopts (the history from before sign-in is
// theirs), and an id already reserved to another account is refused.

import { adoptVisitorId } from "@/lib/auth/account";
import { requireUser } from "@/lib/auth/require-user";
import type { AccountInfo } from "@/lib/auth/types";
import { isMemoryUserId } from "@/lib/memory/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  let visitorId: unknown;
  try {
    ({ visitorId } = (await req.json()) as { visitorId?: unknown });
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!isMemoryUserId(visitorId)) {
    return Response.json({ error: "visitorId is missing or malformed." }, { status: 400 });
  }

  if (!user.owner) {
    return Response.json({ error: "Only the owner can bring earlier history." }, { status: 403 });
  }
  const base = { email: user.email ?? null, dev: user.dev, owner: user.owner };
  if (user.adopted) {
    const info: AccountInfo = { ...base, visitorId: user.visitorId, adopted: true };
    return Response.json(info, { status: 409 });
  }
  try {
    const adopted = await adoptVisitorId(user.recordId, visitorId);
    if (!adopted) {
      // Another browser got there first, or the id is another account's.
      return Response.json({ error: "That visitor id can't be adopted." }, { status: 409 });
    }
    const info: AccountInfo = { ...base, visitorId: adopted.visitorId, adopted: true };
    return Response.json(info, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[account] adopt failed:", err instanceof Error ? err.message : err);
    return Response.json({ error: "The account could not be saved." }, { status: 502 });
  }
}
