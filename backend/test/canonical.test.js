import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalStringify, commitmentDoc, hashDoc, leaf, electionMetadataDoc } from "../src/utils/canonical.js";

test("object keys are sorted and no whitespace is emitted", () => {
  assert.equal(canonicalStringify({ b: 1, a: "x", c: { z: 1, y: 2 } }), '{"a":"x","b":"1","c":{"y":"2","z":"1"}}');
});

test("null and missing values serialize as empty string", () => {
  assert.equal(canonicalStringify({ a: null, b: undefined }), '{"a":"","b":""}');
  const d = electionMetadataDoc({ title: "T", description: "D", category: "C", timezone: "UTC" });
  assert.match(canonicalStringify(d), /"imageUrl":""/);
});

test("integers, bigints and booleans are normalized", () => {
  assert.equal(leaf(5), "5");
  assert.equal(leaf(5n), "5");
  assert.equal(leaf(true), "true");
  assert.throws(() => leaf(1.5));
});

test("strings are trimmed and NFC-normalized", () => {
  assert.equal(leaf("  Café "), "Café");
});

test("commitment document sorts records by block then log index and lowercases hex", () => {
  const rec = (b, i) => ({ blockNumber: b, logIndex: i, candidateId: 1, electionId: 1, sessionId: 1, timestamp: 100, txHash: "0xAB" + "0".repeat(62), voter: "0xABCDEF" + "0".repeat(34) });
  const doc = commitmentDoc({ chainId: 1, contract: "0xABC", electionId: 1, sessionId: 0, upToBlock: 9, records: [rec(5, 2), rec(3, 7), rec(5, 1)] });
  assert.deepEqual(doc.records.map((r) => [r.blockNumber, r.logIndex]), [[3, 7], [5, 1], [5, 2]]);
  assert.equal(doc.contract, "0xabc");
  assert.equal(doc.records[0].voter, "0xabcdef" + "0".repeat(34));
  assert.equal(doc.recordCount, 3);
});

test("hash is SHA-256 over the UTF-8 canonical text", () => {
  const { canonical, hash } = hashDoc({ x: "é" });
  const expected = "0x" + createHash("sha256").update(Buffer.from(canonical, "utf8")).digest("hex");
  assert.equal(hash, expected);
});

test("identical logical documents hash identically regardless of key order", () => {
  assert.equal(hashDoc({ a: 1, b: 2 }).hash, hashDoc({ b: 2, a: 1 }).hash);
  assert.notEqual(hashDoc({ a: 1, b: 2 }).hash, hashDoc({ a: 1, b: 3 }).hash);
});
