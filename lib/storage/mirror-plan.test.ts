import { describe, expect, test } from "bun:test";
import { planMirror, type MirroredObject, type SourceObject } from "./mirror-plan";

const EMPTY_MD5 = "d41d8cd98f00b204e9800998ecf8427e";

const record: SourceObject = { key: "root/calls/u/a.json", size: 120, md5: "aaa" };
const marker: SourceObject = { key: "root/index/u/1_a", size: 0, md5: EMPTY_MD5 };

const mirrored = (o: SourceObject): MirroredObject => ({ key: o.key, size: o.size, etag: o.md5 });

describe("planMirror", () => {
  test("uploads everything into an empty bucket", () => {
    const plan = planMirror([record, marker], []);
    expect(plan.upload).toEqual([record, marker]);
    expect(plan.unchanged).toBe(0);
    expect(plan.bucketOnly).toEqual([]);
  });

  test("uploads nothing when the bucket already matches", () => {
    const plan = planMirror([record, marker], [mirrored(record), mirrored(marker)]);
    expect(plan.upload).toEqual([]);
    expect(plan.unchanged).toBe(2);
  });

  test("uploads an object whose contents changed at the same size", () => {
    const plan = planMirror([record], [{ ...mirrored(record), etag: "bbb" }]);
    expect(plan.upload).toEqual([record]);
  });

  test("uploads an object whose size changed", () => {
    const plan = planMirror([record], [{ ...mirrored(record), size: 119 }]);
    expect(plan.upload).toEqual([record]);
  });

  test("uploads again when the bucket's ETag is a multipart one", () => {
    const plan = planMirror([record], [{ ...mirrored(record), etag: "ccc-2" }]);
    expect(plan.upload).toEqual([record]);
  });

  test("reports objects that are only in the bucket, and keeps them", () => {
    const gone: MirroredObject = { key: "root/calls/u/old.json", size: 5, etag: "ddd" };
    const plan = planMirror([record], [mirrored(record), gone]);
    expect(plan.upload).toEqual([]);
    expect(plan.bucketOnly).toEqual([gone.key]);
  });
});
