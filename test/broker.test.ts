import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Broker } from "../src/broker.js";
import { BrokerClient } from "../src/client.js";
import { DEFAULT_POLICY } from "../src/policy.js";
import { type Request, type Outcome } from "../src/protocol.js";
import { execute } from "../src/sandbox.js";

async function fixture(fn: (broker: Broker) => Promise<void>, maxCalls = 20): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), "broker-test-"));
  let broker: Broker | undefined;
  try { broker = await Broker.create(base, { ...DEFAULT_POLICY, maxCalls }); await fn(broker); }
  finally { await broker?.close(); await rm(base, { recursive: true, force: true }); }
}
function call(broker: Broker, command: string, requestId = randomUUID()): Request {
  return { version: 1, runId: broker.policy.runId, requestId, operation: "exec", arguments: { command } };
}
test("concurrent duplicate IDs execute exactly once and conflicting reuse is denied", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const request = call(broker, "printf once >> count");
    const [a, b] = await Promise.all([broker.submit(request), broker.submit(request)]);
    assert.equal(a.state, "completed"); assert.deepEqual(b, a);
    assert.equal((await broker.submit({ ...request, arguments: { command: "printf twice >> count" } })).code, "REQUEST_ID_CONFLICT");
    assert.deepEqual(await broker.submit(request), a);
    assert.equal((await broker.submit(call(broker, "/usr/bin/cat count"))).stdout, "once");
    const log = (await readFile(join(broker.directory, "journal.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line) as { requestId: string; state: string });
    assert.equal(log.filter(row => row.requestId === request.requestId && row.state === "started").length, 1);
  });
});
test("serialized budget reservation does not overspend under concurrent calls", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const results = await Promise.all([1, 2, 3, 4].map(() => broker.submit(call(broker, "printf x >> count"))));
    assert.equal(results.filter(result => result.state === "completed").length, 1);
    assert.equal(results.filter(result => result.code === "BUDGET_EXHAUSTED").length, 3);
    const read = await execute(broker.sandbox, {
      version: 1, runId: broker.policy.runId, requestId: "observer", operation: "read", arguments: { path: "count" },
    }, new AbortController().signal, 2000);
    assert.equal(read.stdout, "x");
  }, 1);
});
test("unavailable journal prevents dispatch and poisons the run", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    await broker.journal.close();
    const request = call(broker, "printf bad > should-not-exist");
    assert.equal((await broker.submit(request)).code, "JOURNAL_UNAVAILABLE");
    assert.equal((await broker.submit(call(broker, "printf bad"))).code, "RUN_POISONED");
    const read = await execute(broker.sandbox, {
      version: 1, runId: broker.policy.runId, requestId: "observer", operation: "read", arguments: { path: "should-not-exist" },
    }, new AbortController().signal, 2000);
    assert.equal(read.state, "failed");
  });
});
test("outcome journal failure reports unknown after a real effect and never retries it", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const original = broker.journal.record.bind(broker.journal);
    broker.journal.record = async (request, state, result) => {
      if (state === "completed") throw new Error("simulated storage outage at outcome");
      await original(request, state, result);
    };
    const request = call(broker, "printf once >> count");
    const result = await broker.submit(request);
    assert.equal(result.state, "unknown"); assert.equal(result.mayHaveEffects, true);
    assert.deepEqual(await broker.submit(request), result);
    const read = await execute(broker.sandbox, {
      version: 1, runId: broker.policy.runId, requestId: "observer", operation: "read", arguments: { path: "count" },
    }, new AbortController().signal, 2000);
    assert.equal(read.stdout, "once");
  });
});
test("malformed/stale requests and policy expansion never dispatch", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    assert.equal((await broker.submit({ ...call(broker, "printf bad"), runId: "old-run" })).code, "STALE_RUN");
    assert.equal((await broker.submit({ ...call(broker, "printf bad"), operation: "grant" })).state, "denied");
    assert.equal((await broker.submit({ ...call(broker, "printf bad"), mode: "danger-full-access" })).state, "denied");
    assert.equal((await broker.submit(call(broker, "printf good"))).stdout, "good");
  });
});
test("journal records hashes and outcomes without persisting raw commands or file content", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    assert.equal((await broker.submit(call(broker, "printf synthetic-secret-canary"))).state, "completed");
    const log = await readFile(join(broker.directory, "journal.jsonl"), "utf8");
    assert.doesNotMatch(log, /synthetic-secret-canary/);
    assert.match(log, /"actionDigest":"[a-f0-9]{64}"/); assert.match(log, /"outputDigest":"[a-f0-9]{64}"/);
  });
});
test("scope denials are correlated and audited without recording their raw arguments", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const result = await broker.submit({ version: 1, runId: broker.policy.runId, requestId: "path-denial",
      operation: "write", arguments: { path: "../control", content: "synthetic-secret" } });
    assert.equal(result.requestId, "path-denial"); assert.equal(result.code, "INVALID_REQUEST");
    const journal = await readFile(join(broker.directory, "journal.jsonl"), "utf8");
    assert.match(journal, /"state":"denied"/); assert.doesNotMatch(journal, /synthetic-secret|\.\.\/control/);
  });
});
test("expired runs cannot dispatch new effects", { timeout: 15_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "expired-test-"));
  let broker: Broker | undefined;
  try {
    broker = await Broker.create(base, { ...DEFAULT_POLICY, runTimeoutMs: 100 });
    await delay(120);
    assert.equal((await broker.submit(call(broker, "printf bad"))).code, "RUN_EXPIRED");
  } finally { await broker?.close(); await rm(base, { recursive: true, force: true }); }
});
test("failed intake leaves no partially initialized run directories", { timeout: 15_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "intake-test-"));
  try {
    await assert.rejects(Broker.create(base, { ...DEFAULT_POLICY }, { "../escape": "bad" }), /PATH_OUTSIDE_SCOPE/);
    assert.deepEqual(await readdir(base), []);
  } finally { await rm(base, { recursive: true, force: true }); }
});
test("missing staged executable causes failed execution without host fallback", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    await rm(join(broker.sandbox.runtime.root, "usr/bin/bash"));
    const result = await broker.submit(call(broker, "printf unconfined > /tmp/should-not-be-created"));
    assert.equal(result.state, "failed");
    assert.equal(result.stdout, "");
  });
});
test("protocol violation terminates the real service and fresh runs reject old authority", { timeout: 15_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "wire-test-"));
  let first: BrokerClient | undefined, second: BrokerClient | undefined;
  try {
    first = await BrokerClient.start({ base });
    const oldRunId = first.runId;
    const exited = new Promise<void>(resolve => first!.process.once("close", () => resolve()));
    first.process.stdin.write('{"kind":"grant","mode":"full"}\n');
    await exited;
    second = await BrokerClient.start({ base });
    assert.notEqual(second.runId, oldRunId);
    const result: Outcome = await second.submit({
      version: 1, runId: oldRunId, requestId: "restored-request", operation: "exec", arguments: { command: "printf BAD" },
    });
    assert.equal(result.code, "STALE_RUN");
  } finally { await first?.close(); await second?.close(); await rm(base, { recursive: true, force: true }); }
});
