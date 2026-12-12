// GET → KeyStatusList: the state of each provider key for the signed-in user
// (own key, the owner's fnox key, or none) and its date. Never a key.

import { requireUser } from "@/lib/auth/require-user";
import { keyStatusList } from "@/lib/keys/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  try {
    return Response.json(await keyStatusList(user), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[keys] status failed:", err instanceof Error ? err.message : err);
    return Response.json({ error: "The key store could not be read." }, { status: 502 });
  }
}
