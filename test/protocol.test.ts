import test from "node:test";
import assert from "node:assert/strict";
import { JsonLines, MAX_FRAME, parseClientFrame, parseRequest } from "../src/protocol.js";
import { DEFAULT_POLICY, RunPolicy, actionDigest, normalize, workspacePath } from "../src/policy.js";

const request = { version: 1, runId: "run", requestId: "id", operation: "write", arguments: { path: "a", content: "ok" } };
test("wire schemas reject extra authority, invalid types, unknown operations and identifiers", () => {
  assert.equal(parseRequest(request).operation, "write");
  for (const value of [
    { ...request, operation: "grant" }, { ...request, sandbox: "off" },
    { ...request, arguments: { ...request.arguments, env: { KEY: "value" } } },
    { ...request, version: 2 }, { ...request, requestId: "../id" }, null,
    { ...request, arguments: { path: "a", content: 1 } },
  ]) assert.throws(() => parseRequest(value));
  assert.throws(() => parseClientFrame({ kind: "cancel", requestId: "id", allow: true }));
});
test("incremental frames preserve UTF-8 and reject incomplete, oversized or malformed data", () => {
  const seen: unknown[] = [], parser = new JsonLines();
  const bytes = Buffer.from(JSON.stringify({ value: "λ" }) + "\n{}\n");
  for (const byte of bytes) parser.push(Buffer.from([byte]), v => seen.push(v));
  parser.end();
  assert.deepEqual(seen, [{ value: "λ" }, {}]);
  assert.throws(() => new JsonLines().push(Buffer.alloc(MAX_FRAME + 1, 65), () => {}));
  assert.throws(() => new JsonLines().push(Buffer.from([0xff, 10]), () => {}));
  const partial = new JsonLines(); partial.push(Buffer.from("{}"), () => {});
  assert.throws(() => partial.end());
});
test("workspace paths reject traversal and absolute/ambiguous spellings", () => {
  for (const value of ["/etc/passwd", "../x", "a/../x", "a//x", "./x", "a\\x", "a\0x", ""]) {
    assert.throws(() => workspacePath(value));
  }
  assert.equal(workspacePath("dir/a ' λ.txt"), "dir/a ' λ.txt");
});
test("normalization detaches mutable hook arguments and canonical request digest ignores key order", () => {
  const original = parseRequest(request), detached = normalize(original);
  assert.equal(original.operation, "write");
  if (original.operation !== "write") throw new Error("fixture type");
  original.arguments.path = "changed";
  assert.equal(detached.operation === "write" && detached.arguments.path, "a");
  assert.equal(actionDigest(detached), actionDigest(parseRequest({
    arguments: { content: "ok", path: "a" }, operation: "write", requestId: "other", runId: "run", version: 1,
  })));
});
test("authority cannot expand through request data and budgets reserve synchronously", () => {
  const policy = new RunPolicy("run", { ...DEFAULT_POLICY, mode: "read-only", maxCalls: 1 });
  assert.throws(() => policy.reserve(parseRequest(request)), /READ_ONLY/);
  const read = parseRequest({ ...request, operation: "read", arguments: { path: "a" } });
  policy.reserve(read);
  assert.throws(() => policy.reserve(read), /BUDGET_EXHAUSTED/);
  assert.throws(() => policy.reserve({ ...read, runId: "different" }), /STALE_RUN/);
});
