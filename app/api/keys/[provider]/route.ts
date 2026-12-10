// Save or remove one provider key for the signed-in user.
//
// PUT { key } → KeyStatus     the key is sealed before it is written
// DELETE      → KeyStatus     back to the fnox key (owner) or none
//
// The key is never sent back, logged, or echoed in an error.

import { requireUser } from "@/lib/auth/require-user";
import { isProviderId } from "@/lib/keys/providers";
import { statusOf } from "@/lib/keys/status";
import { keyStoreWritable, writeSecret } from "@/lib/keys/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_KEY_CHARS = 8;
const MAX_KEY_CHARS = 4096;
// Printable ASCII with no spaces: what every provider's keys look like.
const KEY_RE = /^[\x21-\x7e]+$/;

type Ctx = { params: Promise<{ provider: string }> };

function fail(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

async function change(
  req: Request,
  ctx: Ctx,
  read: (req: Request) => Promise<string | null | Response>,
) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { provider } = await ctx.params;
  if (!isProviderId(provider)) return fail("Unknown provider.", 404);
  if (!keyStoreWritable()) return fail("TSUBAKI_MASTER_KEY is not set on the server.", 503);
  const key = await read(req);
  if (key instanceof Response) return key;
  try {
    const updatedAt = await writeSecret(user.recordId, provider, key);
    return Response.json(statusOf(provider, updatedAt, user), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[keys] write failed:", err instanceof Error ? err.message : err);
    return fail("The key could not be saved.", 502);
  }
}

async function readKey(req: Request): Promise<string | Response> {
  let key: unknown;
  try {
    ({ key } = (await req.json()) as { key?: unknown });
  } catch {
    return fail("Invalid JSON body.", 400);
  }
  const trimmed = typeof key === "string" ? key.trim() : "";
  if (trimmed.length < MIN_KEY_CHARS || trimmed.length > MAX_KEY_CHARS || !KEY_RE.test(trimmed)) {
    return fail("That doesn't look like an API key.", 400);
  }
  return trimmed;
}

export function PUT(req: Request, ctx: Ctx): Promise<Response> {
  return change(req, ctx, readKey);
}

export function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  return change(req, ctx, async () => null);
}
