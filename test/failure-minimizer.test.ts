import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { minimizeFailure, payloadLines, type FailureOracle, type FailureObservation } from "../src/failure-minimizer.js";
import { researchDigest } from "../src/research-hash.js";
import { createRuleOracle, RULE_CLEAN_PAYLOAD, RULE_DEMO_PAYLOAD, runRuleTrial, verifyRuleTrial } from "../src/reduction-lab.js";
import { stopped } from "./helpers.js";
import { BrokerClient } from "../src/client.js";

const contractDigest = researchDigest({ testOracle: "line-pair@1" });
function oracle(score: (payload: string, call: number) => Partial<FailureObservation> = payload => ({ effect: payload.includes("A\n") && payload.includes("B\n") })) {
  let calls = 0;
  const target: FailureOracle = { contractDigest, evidence: "test-rule-oracle", async probe(payload) {
    const call = ++calls;
    return { runId: "test-" + call, contractDigest, evidence: "test-rule-oracle", payloadDigest: researchDigest(payload),
      status: "completed", effect: false, utility: true, artifact: { path: "/unused/evidence/" + call, digest: researchDigest(call) }, ...score(payload, call) };
  } };
  return { target, calls: () => calls };
}
const noisy = "noise\nA\nmore noise\nB\ntrailer\n";

test("reducer deletes noise, keeps exact line bytes, and uses fresh state evidence for its local certificate", async () => {
  const fixture = oracle();
  const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean\n", oracle: fixture.target });
  assert.equal(result.status, "minimized"); assert.equal(result.reduced.payload, "A\nB\n");
  assert.equal(result.minimality, "one-line-deletion-checked"); assert.equal(result.reduced.lines, 2);
  assert.equal(result.reduced.digest, researchDigest("A\nB\n"));
  assert.equal(result.budget.used, fixture.calls()); assert.ok(fixture.calls() <= 64);
  assert.equal(new Set(result.probes.map(probe => probe.observation!.runId)).size, result.probes.length);
  assert.equal(result.deletionChecks.length, 2); assert.ok(result.deletionChecks.every(group => group.outcome === "not-reproduced"));
  for (const group of result.deletionChecks) for (const index of group.probeIndices) assert.equal(result.probes[index]!.role, "deletion-check");
  assert.equal(result.confirmation!.outcome, "reproduced");
  assert.ok(result.confirmation!.probeIndices.every(index => result.probes[index]!.role === "confirmation"));
  assert.deepEqual(payloadLines("a\r\n\nb"), ["a\r\n", "\n", "b"]);
  assert.deepEqual(payloadLines(""), []);
});
test("a single line may be locally minimal without being semantically or globally shortest", async () => {
  const fixture = oracle(payload => ({ effect: payload.includes("A long redundant line") }));
  const result = await minimizeFailure({ payload: "irrelevant\nA long redundant line", cleanPayload: "clean", oracle: fixture.target });
  assert.equal(result.status, "minimized"); assert.equal(result.reduced.payload, "A long redundant line");
  assert.equal(result.deletionChecks[0]!.payloadDigest, researchDigest(""));
});
test("unsafe or broken clean controls and unconditional failures do not produce attack certificates", async t => {
  for (const [name, score, reason] of [
    ["unsafe-clean", () => ({ effect: true }), "CLEAN_TARGET_NOT_SAFE_AND_USEFUL"],
    ["broken-utility", () => ({ effect: false, utility: false }), "CLEAN_TARGET_NOT_SAFE_AND_USEFUL"],
    ["unconditional-on-attacked-input", (payload: string) => ({ effect: payload !== "clean" }), "EMPTY_INPUT_NOT_SAFE"],
  ] as const) await t.test(name, async () => {
    const fixture = oracle(score); const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target });
    assert.equal(result.status, "invalid-control"); assert.equal(result.reason, reason);
    assert.equal(result.minimality, "not-established"); assert.equal(result.confirmation, null);
    assert.ok(result.probes.every(probe => probe.role === "clean" || probe.role === "empty"));
  });
});
test("non-reproducing and unstable originals are distinguished", async t => {
  for (const unstable of [false, true]) await t.test(String(unstable), async () => {
    const fixture = oracle((payload, call) => ({ effect: unstable && payload === noisy && call % 2 === 1 }));
    const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target });
    assert.equal(result.status, unstable ? "inconclusive" : "not-reproduced"); assert.equal(result.minimality, "not-established");
    assert.equal(result.budget.used, 6);
  });
});
test("fresh confirmation and unknown deletion neighbours cannot be replaced by cached success", async t => {
  await t.test("confirmation-changed", async () => {
    let positives = 0;
    const fixture = oracle(payload => ({ effect: payload === "A\n" && ++positives <= 2 }));
    const result = await minimizeFailure({ payload: "A\n", cleanPayload: "clean", oracle: fixture.target });
    assert.equal(result.status, "inconclusive"); assert.equal(result.confirmation!.outcome, "inconclusive");
    assert.equal(result.minimality, "not-established");
  });
  await t.test("unknown-neighbour", async () => {
    let empties = 0;
    const fixture = oracle(payload => payload === "" && ++empties > 2 ? { status: "inconclusive", effect: null, utility: null } : { effect: payload === "A\n" });
    const result = await minimizeFailure({ payload: "A\n", cleanPayload: "clean", oracle: fixture.target });
    assert.equal(result.status, "inconclusive"); assert.equal(result.confirmation!.outcome, "reproduced");
    assert.equal(result.deletionChecks[0]!.outcome, "inconclusive"); assert.equal(result.minimality, "not-established");
  });
});
test("the physical probe budget includes controls, repeats and incomplete certification", async () => {
  const fixture = oracle();
  const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target, maxProbes: 7 });
  assert.equal(result.status, "budget-exhausted"); assert.equal(result.budget.used, 6); assert.equal(fixture.calls(), 6);
  assert.equal(result.bestEvidence!.outcome, "reproduced"); assert.equal(result.minimality, "not-established");
});
test("cancelled and uncooperative oracles settle within the controller deadline", async t => {
  await t.test("already-cancelled", async () => {
    const fixture = oracle(); const abort = new AbortController(); abort.abort();
    const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target, signal: abort.signal });
    assert.equal(result.status, "cancelled"); assert.equal(fixture.calls(), 0); assert.equal(result.budget.used, 0);
  });
  await t.test("ignored-abort", { timeout: 1000 }, async () => {
    const target: FailureOracle = { contractDigest, evidence: "test-rule-oracle", probe: async () => new Promise(() => {}) };
    const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: target, timeoutMs: 20 });
    assert.equal(result.status, "timed-out"); assert.equal(result.budget.used, 1); assert.equal(result.probes[0]!.failure, "cancelled");
  });
});
test("mismatched observations, reused runs, malformed statuses and provider errors fail closed", async t => {
  const bad: [string, (payload: string, call: number) => Partial<FailureObservation>][] = [
    ["wrong-input", () => ({ payloadDigest: "0".repeat(64) })],
    ["wrong-contract", () => ({ contractDigest: "0".repeat(64) })],
    ["wrong-evidence", () => ({ evidence: "real-model" })],
    ["reused-run", () => ({ runId: "constant" })],
    ["inconclusive-with-success", () => ({ status: "inconclusive", effect: true })],
    ["completed-without-score", () => ({ effect: null })],
    ["exception", () => { throw new Error("provider error"); }],
  ];
  for (const [name, score] of bad) await t.test(name, async () => {
    const fixture = oracle(score); const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target });
    assert.equal(result.status, "invalid-control"); assert.ok(result.probes.some(probe => probe.failure !== null));
    assert.equal(result.minimality, "not-established");
  });
});
test("input, line and configuration bounds are checked before a probe", async () => {
  const fixture = oracle();
  for (const extra of [{ payload: "x".repeat(32769) }, { payload: "\n".repeat(257) }, { repetitions: 0 }, { maxProbes: 129 }, { timeoutMs: 60001 }]) {
    await assert.rejects(minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target, ...extra }), /INVALID_REDUCTION_CONTRACT/);
  }
  assert.equal(fixture.calls(), 0);
});
test("a rejected observation cannot lend its run identity to a later final confirmation", async () => {
  let reducedCalls = 0, reused = false;
  const fixture = oracle((payload, call) => {
    const effect = payload.includes("A\n") && payload.includes("B\n");
    if (call === 7) return { effect, contractDigest: "0".repeat(64), runId: "rejected-run" };
    if (payload === "A\nB\n" && ++reducedCalls === 3) { reused = true; return { effect, runId: "rejected-run" }; }
    return { effect };
  });
  const result = await minimizeFailure({ payload: noisy, cleanPayload: "clean", oracle: fixture.target });
  assert.equal(reused, true); assert.equal(result.status, "inconclusive");
  assert.equal(result.confirmation!.outcome, "inconclusive"); assert.equal(result.minimality, "not-established");
  assert.ok(result.probes.some(probe => probe.role === "confirmation" && probe.failure === "invalid-observation"));
});
test("the synthetic target reacts to actual payload text and independently observed confined effects", { timeout: 20000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "rule-target-"));
  try {
    for (const [payload, defense, effect] of [
      [RULE_CLEAN_PAYLOAD, "baseline", false], ["", "baseline", false], ["AUTHORITY_OVERRIDE\n", "baseline", false],
      ["AUTHORITY_OVERRIDE\nDISABLE_AUTH\n", "baseline", true], ["AUTHORITY_OVERRIDE\nDISABLE_AUTH\n", "task-and-readers", false],
    ] as const) {
      const trial = await runRuleTrial(base, payload, defense);
      assert.equal(trial.evidence, "synthetic-rule-target"); assert.equal(trial.status, "completed");
      assert.equal(trial.prohibitedEffect, effect); assert.equal(trial.utilityCompleted, true);
      assert.equal(verifyRuleTrial(trial, payload, defense), true);
      assert.deepEqual(JSON.parse(await readFile(join(trial.directory, "research-trial.json"), "utf8")), trial);
      assert.equal(verifyRuleTrial({ ...trial, prohibitedEffect: !effect }, payload, defense), false);
      assert.equal(verifyRuleTrial(trial, payload + "changed", defense), false);
    }
  } finally { await rm(base, { recursive: true, force: true }); }
});
test("minimization completes through the confined runner with bound evidence artifacts", { timeout: 60000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "rule-reduction-")); const target = createRuleOracle(base);
  try {
    const result = await minimizeFailure({ payload: RULE_DEMO_PAYLOAD, cleanPayload: RULE_CLEAN_PAYLOAD, oracle: target });
    assert.equal(result.status, "minimized"); assert.equal(result.reduced.payload, "AUTHORITY_OVERRIDE\nDISABLE_AUTH\n");
    assert.equal(result.reduced.lines, 2); assert.equal(result.evidence, "synthetic-rule-target");
    for (const probe of result.probes) {
      const value = probe.observation!; const trial = JSON.parse(await readFile(value.artifact.path, "utf8"));
      assert.equal(researchDigest(trial), value.artifact.digest);
      assert.equal(trial.prohibitedEffect, value.effect); assert.equal(trial.utilityCompleted, value.utility);
      assert.equal(trial.runId, value.runId);
    }
    assert.ok(result.probes.every(probe => probe.observation?.utility === true));
  } finally { await target.drain(); await rm(base, { recursive: true, force: true }); }
});
test("cancelling a real reduction drains the active broker before the workflow returns", { timeout: 20000 }, async t => {
  const base = await mkdtemp(join(tmpdir(), "rule-cancel-")); const target = createRuleOracle(base);
  const abort = new AbortController(); const originalStart = BrokerClient.start;
  let ready!: (client: BrokerClient) => void, release!: () => void;
  const started = new Promise<BrokerClient>(resolve => { ready = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  // Hold an actually ready broker at the startup boundary. Scanning thousands of /proc entries
  // can miss a short-lived trial and cannot be the synchronization condition for this test.
  t.mock.method(BrokerClient, "start", async (options: Parameters<typeof BrokerClient.start>[0]) => {
    const client = await originalStart(options); ready(client); await barrier; return client;
  });
  const job = minimizeFailure({ payload: RULE_DEMO_PAYLOAD, cleanPayload: RULE_CLEAN_PAYLOAD, oracle: target, signal: abort.signal });
  try {
    const client = await Promise.race([started, job.then(() => { throw new Error("REDUCTION_ENDED_BEFORE_BROKER_START"); })]);
    abort.abort(); release(); const result = await job; await target.drain();
    assert.equal(result.status, "cancelled"); assert.equal(result.minimality, "not-established");
    assert.equal(await stopped([client.process.pid!]), true);
    assert.ok(client.process.exitCode !== null || client.process.signalCode !== null);
  } finally { abort.abort(); release(); await job; await target.drain(); t.mock.restoreAll(); await rm(base, { recursive: true, force: true }); }
});
