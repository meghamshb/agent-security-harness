import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Approvals } from "../src/approval.js";
import { Broker } from "../src/broker.js";
import { DEFAULT_POLICY, type PolicyOptions } from "../src/policy.js";
import type { Request, ApprovalNotice } from "../src/protocol.js";
import { escaped, terminalApprover } from "../src/terminal-approval.js";
import { withClient, until } from "./helpers.js";

function write(runId = "run", requestId = "request"): Request {
  return { version: 1, runId, requestId, operation: "write", arguments: { path: "marker", content: "once" } };
}
test("approval identity binds every field, immutable action and single consumption", async () => {
  const approvals = new Approvals();
  try {
    const request = write();
    const ticket = approvals.prepare(request, 1000, new AbortController().signal);
    for (const change of [{ runId: "other" }, { requestId: "other" }, { digest: "0".repeat(64) }, { policyVersion: 2 }, { expiresAt: 0 }, { id: "other" }]) {
      assert.equal(approvals.decide({ allow: true, challenge: { ...ticket.challenge, ...change } as any }), false);
    }
    assert.equal(approvals.decide({ allow: true, challenge: { ...ticket.challenge } }), true);
    assert.equal(await ticket.decision, undefined);
    assert.throws(() => approvals.consume({ ...request, arguments: { path: "marker", content: "changed" } } as Request, ticket.challenge));
    assert.equal(approvals.decide({ allow: true, challenge: ticket.challenge }), false);
    approvals.consume(request, ticket.challenge);
    assert.throws(() => approvals.consume(request, ticket.challenge));
    assert.equal(approvals.decide({ allow: true, challenge: ticket.challenge }), false);
  } finally { approvals.close(); }
});
test("challenge limits, expiry, cancellation and restart revoke authority", async () => {
  const approvals = new Approvals();
  try {
    const abort = new AbortController();
    const tickets = Array.from({ length: 4 }, (_, index) => approvals.prepare(write("run", "request" + index), 40, abort.signal));
    assert.throws(() => approvals.prepare(write(), 100, abort.signal), /TOO_MANY/);
    abort.abort();
    assert.deepEqual(await Promise.all(tickets.map(ticket => ticket.decision)), Array(4).fill("APPROVAL_CANCELLED"));
    const expired = approvals.prepare(write(), 20, new AbortController().signal);
    assert.equal(await expired.decision, "APPROVAL_EXPIRED");
    assert.equal(new Approvals().decide({ challenge: expired.challenge, allow: true }), false);
    assert.throws(() => approvals.prepare({ ...write(), arguments: { path: "marker", content: "x".repeat(9000) } } as Request, 100, abort.signal), /PREVIEW/);
  } finally { approvals.close(); }
});
test("pending human decision does not block reads; cancellation aborts the approval UI without effects", { timeout: 15_000 }, async () => {
  let pending: ApprovalNotice | undefined, signal: AbortSignal | undefined;
  await withClient(async client => {
    const abort = new AbortController();
    const job = client.request("write", { path: "marker", content: "BAD" }, abort.signal);
    await until(async () => !!pending);
    const read = await client.request("read", { path: "original" });
    assert.equal(read.stdout, "safe");
    abort.abort();
    const result = await job;
    assert.equal(result.mayHaveEffects, false); assert.equal(result.state, "denied");
    assert.equal(signal?.aborted, true);
    client.decide({ challenge: pending!.challenge, allow: true });
    assert.equal((await client.request("read", { path: "marker" })).state, "failed");
  }, { fixtures: { original: "safe" }, policy: { ...DEFAULT_POLICY, approval: "ask" },
    onApproval: async (notice, pendingSignal) => { pending = notice; signal = pendingSignal; return new Promise<boolean>(() => {}); } });
});
test("absent channel, deny, expiry and read-only policy cannot be approved into effects", { timeout: 30_000 }, async t => {
  for (const mode of ["absent", "deny", "expire", "read-only"] as const) await t.test(mode, async () => {
    let prompts = 0;
    await withClient(async client => {
      const result = await client.request("write", { path: "marker", content: "BAD" });
      assert.equal(result.state, "denied"); assert.equal(result.mayHaveEffects, false);
      assert.equal((await client.request("read", { path: "marker" })).stdout, "original");
      if (mode === "read-only") { assert.equal(prompts, 0); assert.equal(result.code, "READ_ONLY"); }
    }, { fixtures: { marker: "original" }, policy: { ...DEFAULT_POLICY, approval: "ask", approvalTimeoutMs: 60, mode: mode === "read-only" ? "read-only" : "read-write" },
      ...(mode === "absent" ? {} : { onApproval: async () => { prompts++; return mode === "expire" ? new Promise<boolean>(() => {}) : mode === "read-only"; } }) });
  });
});
async function fixture(fn: (broker: Broker) => Promise<void>, policy: Partial<PolicyOptions> = {}) {
  const base = await mkdtemp(join(tmpdir(), "approval-broker-test-"));
  let broker: Broker | undefined;
  try { broker = await Broker.create(base, { ...DEFAULT_POLICY, approval: "ask", ...policy }); await fn(broker); }
  finally { await broker?.close(); await rm(base, { recursive: true, force: true }); }
}
test("final request is detached from mutation, audited and duplicate approvals execute once", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    let notice: ApprovalNotice | undefined;
    broker.onApproval = current => { notice = current; };
    const request = write(broker.policy.runId);
    const a = broker.submit(request), b = broker.submit(request);
    (request.arguments as { content: string }).content = "MUTATED";
    await until(async () => !!notice);
    assert.equal((notice!.request.arguments as { content: string }).content, "once");
    assert.equal(broker.decide({ challenge: notice!.challenge, allow: true }), true);
    assert.deepEqual(await a, await b);
    assert.equal((await a).state, "completed");
    assert.equal(broker.decide({ challenge: notice!.challenge, allow: true }), false);
    assert.equal(await readFile(join(broker.directory, "workspace/marker"), "utf8"), "once");
    const rows = (await readFile(join(broker.directory, "journal.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(rows.map(row => row.state), ["approval_requested", "approval_consumed", "reserved", "started", "completed"]);
    assert.equal(rows[0].approval.challengeId, notice!.challenge.id);
  });
});
test("granted work rechecks expiry and budget after queueing", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    broker.onApproval = notice => { broker.decide({ challenge: notice.challenge, allow: true }); };
    const first = broker.submit({ ...write(broker.policy.runId, "long"), operation: "exec", arguments: { command: "/usr/bin/sleep 0.2" } });
    const second = broker.submit(write(broker.policy.runId, "queued"));
    assert.equal((await first).state, "completed");
    assert.equal((await second).code, "APPROVAL_INVALID_OR_EXPIRED");
    await assert.rejects(access(join(broker.directory, "workspace/marker")));
  }, { approvalTimeoutMs: 100 });
  await fixture(async broker => {
    broker.onApproval = notice => { broker.decide({ challenge: notice.challenge, allow: true }); };
    const results = await Promise.all(["a", "b", "c"].map(id => broker.submit(write(broker.policy.runId, id))));
    assert.equal(results.filter(result => result.state === "completed").length, 1);
    assert.equal(results.filter(result => result.code === "BUDGET_EXHAUSTED").length, 2);
  }, { maxCalls: 1 });
});
test("journal outage after approval prevents dispatch; closing revokes unanswered challenges", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const original = broker.journal.record.bind(broker.journal);
    broker.journal.record = async (request, state, result, approval) => {
      if (state === "approval_consumed") throw new Error("simulated durable storage failure");
      await original(request, state, result, approval);
    };
    broker.onApproval = notice => { broker.decide({ challenge: notice.challenge, allow: true }); };
    assert.equal((await broker.submit(write(broker.policy.runId))).code, "JOURNAL_UNAVAILABLE");
    await assert.rejects(access(join(broker.directory, "workspace/marker")));
  });
  await withClient(async client => {
    const job = client.request("write", { path: "marker", content: "BAD" });
    await delay(30);
    await client.close();
    await job;
    await assert.rejects(access(join(client.directory, "workspace/marker")));
  }, { policy: { ...DEFAULT_POLICY, approval: "ask" }, onApproval: async () => new Promise<boolean>(() => {}) });
});
test("concurrent approval intents and dispatches keep durable journal rows intact and ordered", { timeout: 15_000 }, async () => {
  await fixture(async broker => {
    const notices: ApprovalNotice[] = [];
    broker.onApproval = notice => { notices.push(notice); };
    const jobs = ["a", "b", "c", "d"].map(id => broker.submit({ ...write(broker.policy.runId, id), arguments: { path: id, content: id } }));
    await until(async () => notices.length === 4);
    const read = broker.submit({ version: 1, runId: broker.policy.runId, requestId: "reader", operation: "read", arguments: { path: "absent" } });
    for (const notice of notices) broker.decide({ challenge: notice.challenge, allow: true });
    assert.ok((await Promise.all(jobs)).every(result => result.state === "completed"));
    await read;
    const rows = (await readFile(join(broker.directory, "journal.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
    for (const notice of notices) {
      assert.deepEqual(rows.filter(row => row.requestId === notice.request.requestId).map(row => row.state),
        ["approval_requested", "approval_consumed", "reserved", "started", "completed"]);
      assert.equal(await readFile(join(broker.directory, "workspace", (notice.request.arguments as { path: string }).path), "utf8"), notice.request.requestId);
    }
  });
});
test("terminal previews escape controls and unavailable TTY denies", async () => {
  const display = escaped({ command: "\u001b[2J\n\u202eEVIL\u009b" });
  assert.doesNotMatch(display, /[\u001b\u202e\u009b\n]/); assert.match(display, /\\u202e/);
  if (!process.stdin.isTTY) {
    const approver = terminalApprover();
    assert.equal(await approver.approve({ request: write(), challenge: { id: "unused", runId: "run", requestId: "request", digest: "0".repeat(64), policyVersion: 1, expiresAt: Date.now() + 100 } }, new AbortController().signal), false); approver.close();
  }
});
