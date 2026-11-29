// What a one-way mirror of the Archil disk into an S3 bucket has to upload.
// Pure, so scripts/archil/mirror-to-s3.ts can be checked without either store.

/** A file read from the disk. */
export interface SourceObject {
  key: string;
  size: number;
  /** Hex MD5 of the contents. */
  md5: string;
}

/** An object already in the bucket, as a listing reports it. */
export interface MirroredObject {
  key: string;
  size: number;
  /** S3's ETag without quotes. Only sometimes the MD5 of the contents; see `planMirror`. */
  etag: string;
}

export interface MirrorPlan {
  /** Missing from the bucket, or different there. */
  upload: SourceObject[];
  /** Already identical in the bucket. */
  unchanged: number;
  /**
   * Same size as on the disk, but the listing can't say whether the contents
   * match. Empty once the bucket's content hashes are supplied.
   */
  undecided: SourceObject[];
  /** In the bucket but no longer on the disk. The mirror never deletes these. */
  bucketOnly: string[];
}

/**
 * Compare the disk with the bucket.
 *
 * An ETag equal to the MD5 proves the contents match, but a different ETag
 * proves nothing: S3 gives a non-MD5 ETag to multipart uploads and to objects
 * encrypted with SSE-KMS or SSE-C. Such an object of the right size is
 * `undecided` until the caller reads it back and passes its real hash in
 * `contentMd5` (key → hex MD5 of what the bucket holds). With `contentMd5`
 * given, every object is decided: one without a matching hash is uploaded.
 */
export function planMirror(
  source: readonly SourceObject[],
  mirrored: readonly MirroredObject[],
  contentMd5?: ReadonlyMap<string, string>,
): MirrorPlan {
  const inBucket = new Map(mirrored.map((o) => [o.key, o]));
  const onDisk = new Set(source.map((o) => o.key));
  const upload: SourceObject[] = [];
  const undecided: SourceObject[] = [];
  let unchanged = 0;
  for (const object of source) {
    const existing = inBucket.get(object.key);
    if (!existing || existing.size !== object.size) upload.push(object);
    else if (existing.etag === object.md5) unchanged++;
    else if (!contentMd5) undecided.push(object);
    else if (contentMd5.get(object.key) === object.md5) unchanged++;
    else upload.push(object);
  }
  return {
    upload,
    unchanged,
    undecided,
    bucketOnly: mirrored.filter((o) => !onDisk.has(o.key)).map((o) => o.key),
  };
}

/**
 * Whether a key from a listing is safe to use as a relative file path under
 * `prefix`: inside the prefix, with no empty, `.` or `..` segment.
 */
export function isSafeKey(key: string, prefix: string): boolean {
  if (!key.startsWith(prefix) || key.includes("\\") || key.includes("\0")) return false;
  return key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}
