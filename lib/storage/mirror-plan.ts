// What a one-way mirror of the Archil disk into an S3 bucket has to upload.
// Pure, so scripts/archil/mirror-to-s3.ts can be checked without either store.

/** A file read from the disk. */
export interface SourceObject {
  key: string;
  size: number;
  /** Hex MD5 of the contents. */
  md5: string;
}

/** An object already in the bucket. */
export interface MirroredObject {
  key: string;
  size: number;
  /** S3's ETag without quotes: the hex MD5 for a single-part SSE-S3 upload. */
  etag: string;
}

export interface MirrorPlan {
  /** Missing from the bucket, or different there. */
  upload: SourceObject[];
  /** Already identical in the bucket. */
  unchanged: number;
  /** In the bucket but no longer on the disk. The mirror never deletes these. */
  bucketOnly: string[];
}

/**
 * Compare the disk with the bucket. An object counts as unchanged when its size
 * and MD5 match the bucket's size and ETag. A multipart upload has an ETag that
 * is not an MD5, so such an object is uploaded again: wasteful, never wrong.
 */
export function planMirror(
  source: readonly SourceObject[],
  mirrored: readonly MirroredObject[],
): MirrorPlan {
  const inBucket = new Map(mirrored.map((o) => [o.key, o]));
  const onDisk = new Set(source.map((o) => o.key));
  const upload = source.filter((o) => {
    const existing = inBucket.get(o.key);
    return !existing || existing.size !== o.size || existing.etag !== o.md5;
  });
  return {
    upload,
    unchanged: source.length - upload.length,
    bucketOnly: mirrored.filter((o) => !onDisk.has(o.key)).map((o) => o.key),
  };
}
