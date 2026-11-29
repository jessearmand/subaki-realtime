// Mirrors the Archil disk's stored calls into an S3 bucket you own.
//
// The disk is on Archil-managed storage, in Archil's own format, so S3
// Replication and DataSync can't read it. This reads every file under the app's
// root through Archil's S3 API and uploads it under the same key.
//
// One way and additive: an object that is missing or different in the bucket is
// uploaded, an identical one is left alone (so a rerun creates no new versions),
// and nothing is ever deleted from the bucket. Archil's directory markers are
// skipped; the zero-byte index markers are kept, since history lists from them.
//
// The bucket must exist already. The AWS profile needs s3:ListBucket on it and
// s3:GetObject / s3:PutObject on its objects, nothing more.
//
// Usage (from the repo root):
//   mise run mirror-archil -- <bucket> [--dry-run]
//   fnox exec -- bun scripts/archil/mirror-to-s3.ts <bucket> [--profile <name>] [--dry-run]
//
// The bucket can also come from ARCHIL_MIRROR_BUCKET, and the profile from
// ARCHIL_MIRROR_PROFILE (default: realtime-persona). Neither is a secret, but
// the bucket name is yours, so it is not kept in this public repo.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { ARCHIL_ROOT, archilConfigured, archilDisk } from "@/lib/storage/archil";
import { planMirror, type MirroredObject, type SourceObject } from "@/lib/storage/mirror-plan";

const DEFAULT_PROFILE = "realtime-persona";
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const PREFIX = `${ARCHIL_ROOT}/`;
const AWS_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

const run = promisify(execFile);

interface Options {
  bucket: string;
  profile: string;
  dryRun: boolean;
}

function readOptions(): Options {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: { profile: { type: "string" }, "dry-run": { type: "boolean", default: false } },
  });
  const bucket = positionals[0] ?? process.env.ARCHIL_MIRROR_BUCKET ?? "";
  if (!BUCKET_NAME_RE.test(bucket)) {
    throw new Error("Give the bucket name as the first argument, or set ARCHIL_MIRROR_BUCKET.");
  }
  if (positionals.length > 1) throw new Error("Only one bucket can be given.");
  const profile = values.profile ?? process.env.ARCHIL_MIRROR_PROFILE ?? DEFAULT_PROFILE;
  return { bucket, profile, dryRun: values["dry-run"] };
}

/** Run the AWS CLI with the mirror profile; its stderr is the error message on failure. */
async function aws(profile: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run("aws", [...args, "--profile", profile], {
      maxBuffer: AWS_MAX_OUTPUT_BYTES,
    });
    return stdout;
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new Error(stderr || (err instanceof Error ? err.message : "aws failed"), { cause: err });
  }
}

/** Download every file under the root into `dir`, at its key. Returns what was read. */
async function exportDisk(dir: string): Promise<SourceObject[]> {
  const disk = await archilDisk();
  const listing = await disk.listObjects(PREFIX, { recursive: true });
  const files = listing.objects.filter((o) => !o.key.endsWith("/"));
  const exported: SourceObject[] = [];
  for (const file of files) {
    const body = await disk.getObject(file.key);
    const target = join(dir, file.key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
    exported.push({
      key: file.key,
      size: body.byteLength,
      md5: createHash("md5").update(body).digest("hex"),
    });
  }
  return exported;
}

interface ListedObject {
  Key: string;
  Size: number;
  ETag: string;
}

/** Everything under the root in the bucket. The CLI follows the pages itself. */
async function listBucket({ bucket, profile }: Options): Promise<MirroredObject[]> {
  const out = await aws(profile, [
    "s3api",
    "list-objects-v2",
    "--bucket",
    bucket,
    "--prefix",
    PREFIX,
    "--query",
    "Contents[].{Key:Key,Size:Size,ETag:ETag}",
    "--output",
    "json",
  ]);
  const listed = (JSON.parse(out || "null") as ListedObject[] | null) ?? [];
  return listed.map((o) => ({ key: o.Key, size: o.Size, etag: o.ETag.replaceAll('"', "") }));
}

/** Upload the planned files. The rest are removed from `dir` first, so one recursive copy does it. */
async function upload(dir: string, source: SourceObject[], planned: SourceObject[], o: Options) {
  const wanted = new Set(planned.map((p) => p.key));
  await Promise.all(
    source.filter((s) => !wanted.has(s.key)).map((s) => rm(join(dir, s.key), { force: true })),
  );
  await aws(o.profile, ["s3", "cp", dir, `s3://${o.bucket}/`, "--recursive", "--only-show-errors"]);
}

const totalBytes = (objects: readonly SourceObject[]) => objects.reduce((n, o) => n + o.size, 0);

async function mirror(options: Options, dir: string): Promise<void> {
  const source = await exportDisk(dir);
  const plan = planMirror(source, await listBucket(options));
  console.log(
    `disk: ${source.length} files, ${totalBytes(source)} bytes · ` +
      `to upload: ${plan.upload.length} (${totalBytes(plan.upload)} bytes) · ` +
      `unchanged: ${plan.unchanged} · only in the bucket: ${plan.bucketOnly.length}`,
  );
  if (options.dryRun) {
    console.log("dry run: nothing was uploaded.");
    return;
  }
  if (plan.upload.length === 0) {
    console.log("the bucket is already up to date.");
    return;
  }
  await upload(dir, source, plan.upload, options);
  const left = planMirror(source, await listBucket(options)).upload.length;
  if (left > 0) throw new Error(`${left} objects still differ in the bucket after the upload.`);
  console.log(`uploaded ${plan.upload.length} objects; sizes and checksums match the disk.`);
}

async function main(): Promise<void> {
  const options = readOptions();
  if (!archilConfigured()) throw new Error("ARCHIL_API_KEY is not set (run through fnox exec).");
  // Call records are private: a fresh directory only this user can read, removed afterwards.
  const dir = await mkdtemp(join(tmpdir(), "archil-mirror-"));
  try {
    await mirror(options, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((err: unknown) => {
  console.error(`mirror failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
