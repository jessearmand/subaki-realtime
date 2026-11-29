import { describe, expect, test } from "bun:test";
import { isSafeKey, planMirror, type MirroredObject, type SourceObject } from "./mirror-plan";

const EMPTY_MD5 = "d41d8cd98f00b204e9800998ecf8427e";

const record: SourceObject = { key: "root/calls/u/a.json", size: 120, md5: "aaa" };
const marker: SourceObject = { key: "root/index/u/1_a", size: 0, md5: EMPTY_MD5 };

const mirrored = (o: SourceObject): MirroredObject => ({ key: o.key, size: o.size, etag: o.md5 });
/** The object as a KMS-encrypted or multipart upload lists it: right size, opaque ETag. */
const opaque = (o: SourceObject): MirroredObject => ({ ...mirrored(o), etag: "0f0f-2" });

describe("planMirror", () => {
  test("uploads everything into an empty bucket", () => {
    const plan = planMirror([record, marker], []);
    expect(plan.upload).toEqual([record, marker]);
    expect(plan.unchanged).toBe(0);
    expect(plan.undecided).toEqual([]);
    expect(plan.bucketOnly).toEqual([]);
  });

  test("uploads nothing when the bucket's ETags match", () => {
    const plan = planMirror([record, marker], [mirrored(record), mirrored(marker)]);
    expect(plan.upload).toEqual([]);
    expect(plan.undecided).toEqual([]);
    expect(plan.unchanged).toBe(2);
  });

  test("uploads an object whose size changed, whatever its ETag", () => {
    const plan = planMirror([record], [{ ...mirrored(record), size: 119 }]);
    expect(plan.upload).toEqual([record]);
    expect(plan.undecided).toEqual([]);
  });

  test("leaves a same-size object with a different ETag undecided", () => {
    const plan = planMirror([record], [opaque(record)]);
    expect(plan.upload).toEqual([]);
    expect(plan.unchanged).toBe(0);
    expect(plan.undecided).toEqual([record]);
  });

  test("counts an opaque-ETag object as unchanged once its contents are known to match", () => {
    const plan = planMirror([record], [opaque(record)], new Map([[record.key, record.md5]]));
    expect(plan.upload).toEqual([]);
    expect(plan.undecided).toEqual([]);
    expect(plan.unchanged).toBe(1);
  });

  test("uploads an opaque-ETag object whose contents differ", () => {
    const plan = planMirror([record], [opaque(record)], new Map([[record.key, "bbb"]]));
    expect(plan.upload).toEqual([record]);
    expect(plan.undecided).toEqual([]);
  });

  test("uploads an opaque-ETag object that could not be read back", () => {
    const plan = planMirror([record], [opaque(record)], new Map());
    expect(plan.upload).toEqual([record]);
    expect(plan.undecided).toEqual([]);
  });

  test("reports objects that are only in the bucket, and keeps them", () => {
    const gone: MirroredObject = { key: "root/calls/u/old.json", size: 5, etag: "ddd" };
    const plan = planMirror([record], [mirrored(record), gone]);
    expect(plan.upload).toEqual([]);
    expect(plan.bucketOnly).toEqual([gone.key]);
  });
});

describe("isSafeKey", () => {
  test("accepts keys under the prefix", () => {
    expect(isSafeKey("root/calls/u/a.json", "root/")).toBe(true);
    expect(isSafeKey("root/index/u/1_a", "root/")).toBe(true);
  });

  test("rejects keys outside the prefix", () => {
    expect(isSafeKey("other/a.json", "root/")).toBe(false);
    expect(isSafeKey("/etc/passwd", "root/")).toBe(false);
  });

  test("rejects keys that would leave the directory or name no file", () => {
    expect(isSafeKey("root/../outside", "root/")).toBe(false);
    expect(isSafeKey("root/./a", "root/")).toBe(false);
    expect(isSafeKey("root//a", "root/")).toBe(false);
    expect(isSafeKey("root/dir/", "root/")).toBe(false);
    expect(isSafeKey("root/a\\..\\b", "root/")).toBe(false);
  });
});
