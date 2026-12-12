// The signed-in account, for the browser: who is signed in and which visitor
// id their history and memory are under.
//
// GET → AccountInfo (lib/auth/types.ts).

import { requireUser } from "@/lib/auth/require-user";
import type { AccountInfo } from "@/lib/auth/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const info: AccountInfo = {
    email: user.email ?? null,
    dev: user.dev,
    owner: user.owner,
    visitorId: user.visitorId,
    adopted: user.adopted,
  };
  return Response.json(info, { headers: { "Cache-Control": "no-store" } });
}
