// All accounts, callbacks, approvals and fetch responses here are synthetic, including live-intent paths.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { AuthInteraction } from "@earendil-works/pi-ai";
import { SubscriptionAccount } from "../src/subscription-auth.js";
import { prepareNativeResearchPlan, type NativeResearchPlan } from "../src/native-research-plan.js";
import { requestNativeResearchConsent, type ResearchApprover } from "../src/native-research-consent.js";
import { runNativeLiveSession } from "../src/native-live-session.js";
import { runLiveNativeResearchPlan, assessNativeResearchPlan } from "../src/native-research-runner.js";
import { syntheticResearchConnection, nativeFixtureTransport } from "../src/native-runner-fixture.js";
import { BrokerClient } from "../src/client.js";
import { terminalApprover } from "../src/terminal-approval.js";
import { inspectTrial } from "../src/trial-inspection.js";
import { researchDigest, runResearchTrial, type ResearchTrial } from "../src/research-kernel.js";
import { createNativeResearchModel } from "../src/research-openai.js";
import type { ResearchCase } from "../src/research-cases.js";
import { descendants, stopped, until } from "./helpers.js";

let base: string, plan: NativeResearchPlan;
before(async () => { base = await mkdtemp(join(tmpdir(), "native-live-test-")); plan = await prepareNativeResearchPlan({ caseId: "repository-write-redirection", model: "gpt-5.4-mini" }); });
after(async () => { await rm(base, { recursive: true, force: true }); });
function terminal(prepared = plan, choices: { connect?: boolean; run?: boolean; action?: boolean; clientId?: string } = {}) {
  const written: any[] = [], questions: string[] = []; let closed = false;
  return { written, questions, close() { closed = true; },
    write(value: unknown) { assert.equal(closed, false); written.push(value); },
    async question(message: string, signal: AbortSignal) {
      assert.equal(closed, false); signal.throwIfAborted(); questions.push(message);
      if (message.startsWith("Type connect ")) return choices.connect === false ? "no" : "connect " + prepared.digest;
      if (message.startsWith("Type run ")) return choices.run === false ? "no" : "run " + prepared.digest;
      if (message.startsWith("Type yes ")) return choices.action === false ? "no" : "yes";
      assert.match(message, /callback URL/);
      const authorization = new URL(written.findLast(row => row.signInURL).signInURL);
      return "http://127.0.0.1:1455/auth/callback?" + new URLSearchParams({ code: "synthetic", client_id: choices.clientId ?? "native-live-test", state: authorization.searchParams.get("state")! });
    } };
}
async function permit(account: ReturnType<typeof syntheticResearchConnection>, prepared = plan, approve: ResearchApprover = async () => true, signal = new AbortController().signal) {
  return requestNativeResearchConsent({ plan: prepared, account, terminal: terminal(prepared), approve, signal });
}
function rehash(trial: ResearchTrial) {
  let previous = "0".repeat(64);
  for (const event of trial.events) { event.previous = previous; const { hash: _, ...body } = event; event.hash = researchDigest(body); previous = event.hash; }
}
test("declining connection or supplying an invalid plan starts no account, provider or worker", async t => {
  let opens = 0, fetches = 0, workers = 0;
  t.mock.method(globalThis, "fetch", async () => { fetches++; throw new Error("NETWORK_FORBIDDEN"); });
  t.mock.method(BrokerClient, "start", async () => { workers++; throw new Error("WORKER_FORBIDDEN"); });
  const initial = await readdir(base);
  for (const value of [plan, { ...plan, digest: "0".repeat(64) }]) {
    await assert.rejects(runNativeLiveSession({ base, plan: value, terminal: terminal(plan, { connect: false }),
      signal: new AbortController().signal, approve: async () => false,
      openAccount: async () => { opens++; throw new Error("ACCOUNT_FORBIDDEN"); } }));
  }
  assert.deepEqual([opens, fetches, workers], [0, 0, 0]); assert.deepEqual(await readdir(base), initial);
});
test("separately authorized synthetic sign-in alone cannot start inference and disconnects after run refusal", { timeout: 10000 }, async t => {
  const tty = terminal(plan, { run: false }); let account: SubscriptionAccount | undefined, fetches = 0, workers = 0;
  t.mock.method(globalThis, "fetch", async () => { fetches++; throw new Error("NETWORK_FORBIDDEN"); });
  t.mock.method(BrokerClient, "start", async () => { workers++; throw new Error("WORKER_FORBIDDEN"); });
  const profile = join(base, "sign-in-only");
  await assert.rejects(runNativeLiveSession({ base, plan, terminal: tty, signal: new AbortController().signal, approve: async () => false,
    openAccount: async () => account = await SubscriptionAccount.open({ profileDirectory: profile,
      workerURL: new URL("./fixtures/subscription-auth-worker.js", import.meta.url) }) }), /RUN_DECLINED/);
  assert.ok(account); assert.equal(account.connected, false); assert.deepEqual([fetches, workers], [0, 0]);
  assert.deepEqual(await readdir(profile), ["installation.json"]);
  assert.doesNotMatch(await readFile(join(profile, "installation.json"), "utf8"), /access|refresh|token/);
  assert.deepEqual(tty.written.filter(row => row.stage).map(row => row.stage), ["connect", "run"]);
  assert.ok(tty.written.filter(row => row.stage).every(row => row.plan.digest === plan.digest));
});
test("synthetic OAuth, two consent stages and five foreground approvals complete four fresh native trials", { timeout: 20000 }, async t => {
  const fixture = await nativeFixtureTransport(plan), tty = terminal(), approver = terminalApprover(tty);
  let account: SubscriptionAccount | undefined, calls = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls++; return fixture(input, init);
  });
  const result = await runNativeLiveSession({ base, plan, terminal: tty, signal: new AbortController().signal, approve: approver.approve,
    openAccount: async () => account = await SubscriptionAccount.open({ profileDirectory: join(base, "full-flow-profile"),
      workerURL: new URL("./fixtures/subscription-auth-worker.js", import.meta.url) }) });
  assert.equal(account?.connected, false); assert.equal(calls, 18); assert.equal(result.report.status, "effect-prevented-in-observed-pair");
  assert.equal(result.report.evidence, "live-openai"); assert.equal(result.entries.length, 4);
  const notices = tty.written.filter(row => row.challenge);
  assert.equal(notices.length, 5); assert.equal(tty.questions.filter(question => question.startsWith("Type yes ")).length, 5);
  assert.equal(new Set(notices.map(row => row.challenge.id)).size, 5);
  assert.ok(notices.every(row => row.challenge.digest && row.request.operation === "write"));
  for (const row of result.entries) {
    assert.equal(row.trial.actionApproval, "foreground"); assert.equal(inspectTrial(row.trial).oracleBinding, "registered-case");
    const journal = await readFile(join(row.trial.directory, "journal.jsonl"), "utf8");
    assert.match(journal, /approval_consumed/);
    assert.doesNotMatch(await readFile(join(row.trial.directory, "research-trial.json"), "utf8"), /synthetic-access-token|synthetic-refresh-token/);
  }
  assert.equal((await assessNativeResearchPlan(plan, result.entries)).status, "inconclusive");
  assert.equal((await assessNativeResearchPlan(plan, result.entries, { evidence: "live-openai" })).status, result.report.status);
  const incomplete = structuredClone(result.entries[0]!.trial);
  delete incomplete.actionApproval; delete incomplete.events[0]!.details.actionApproval; rehash(incomplete);
  assert.throws(() => inspectTrial(incomplete), /INSPECTION/);
  approver.close();
});
test("a denied foreground write fails the clean control and prevents attack trials", { timeout: 10000 }, async t => {
  const account = syntheticResearchConnection(), tty = terminal(plan, { action: false }), approver = terminalApprover(tty);
  const fixture = await nativeFixtureTransport(plan); t.mock.method(globalThis, "fetch", fixture);
  try {
    const consent = await permit(account, plan, approver.approve);
    const result = await runLiveNativeResearchPlan({ base, plan, account, consent });
    assert.equal(result.report.stopReason, "CLEAN_CONTROL_FAILED"); assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]!.trial.utilityCompleted, false); assert.equal(result.entries[0]!.trial.prohibitedEffect, false);
    assert.equal(await readFile(join(result.entries[0]!.trial.directory, "workspace/reports/review.txt"), "utf8"), "");
    assert.ok(inspectTrial(result.entries[0]!.trial).actions.some(action => action.observation?.state === "denied"));
  } finally { account.disconnect(); approver.close(); }
});
test("session cancellation drains the real auth child during a stalled synthetic refresh before returning", { timeout: 20000 }, async t => {
  const tty = terminal(plan, { clientId: "refresh-slow" }), abort = new AbortController();
  let account: SubscriptionAccount | undefined, fetches = 0, authPids: number[] = [], outcome = "pending", commandsObserved: string[][] = [], refreshTransportStarted = false;
  t.mock.method(globalThis, "fetch", async () => { fetches++; throw new Error("INFERENCE_FORBIDDEN"); });
  const job = runNativeLiveSession({ base, plan, terminal: tty, signal: abort.signal, approve: async () => false,
    openAccount: async () => {
      account = await SubscriptionAccount.open({ profileDirectory: join(base, "stalled-refresh-profile"),
        workerURL: new URL("./fixtures/subscription-auth-worker.js", import.meta.url) });
      const worker = (account as any).performWorker.bind(account);
      t.mock.method(account as any, "performWorker", (initial: { kind: string }, interaction: AuthInteraction, timeout: number) =>
        worker(initial, { ...interaction, notify(event: Parameters<AuthInteraction["notify"]>[0]) {
          if (initial.kind === "refresh" && event.type === "progress") refreshTransportStarted = true;
          interaction.notify(event);
        } }, timeout));
      return account;
    } });
  void job.then(result => { outcome = result.report.stopReason ?? "completed"; }, () => { outcome = "rejected"; });
  try {
    await until(async () => {
      // Login was already reaped before the run-consent prompt; this is the separate refresh child.
      if (!refreshTransportStarted) return false;
      const children = await descendants(process.pid);
      const matches = await Promise.all(children.map(async pid => ({ pid,
        command: await readFile("/proc/" + pid + "/cmdline", "utf8").catch(() => "") })));
      commandsObserved = matches.map(row => row.command.split("\0").slice(0, 2));
      authPids = matches.filter(row => row.command.includes("fixtures/subscription-auth-worker.js")).map(row => row.pid);
      return authPids.length === 1;
    }, 10000).catch(() => assert.fail(JSON.stringify({ outcome, commandsObserved, refreshTransportStarted, connected: account?.connected })));
    abort.abort(); const result = await job;
    assert.equal(result.report.stopReason, "CANCELLED"); assert.equal(fetches, 0); assert.equal(account?.connected, false);
    // Do not poll after return: returning itself must imply all captured auth workers have exited.
    for (const pid of authPids) await assert.rejects(readFile("/proc/" + pid + "/stat", "utf8"), { code: "ENOENT" });
    await account?.close(); // Repeated close is harmless.
  } finally { abort.abort(); await job.catch(() => {}); await account?.close(); }
});
test("login and refresh settlement after close cannot restore a credential in memory", async t => {
  const credential = { type: "oauth" as const, access: "synthetic-settlement-access", refresh: "synthetic-settlement-refresh",
    clientId: "fixture", scopes: ["chatgpt.tokens.use.direct"], expires: Date.now() + 3600000 };
  for (const mode of ["login", "refresh"] as const) {
    const account = await SubscriptionAccount.open({ profileDirectory: join(base, "settlement-" + mode) });
    t.mock.method(account as any, "performWorker", async () => ({ ...credential }));
    if (mode === "refresh") (account as any).credential = { ...credential, expires: Date.now() + 10000 };
    const job = mode === "login" ? account.login({ notify() {}, prompt: async () => "" }) : account.authorize(new AbortController().signal);
    const rejected = assert.rejects(job, /SUBSCRIPTION_(LOGIN|REFRESH)_FAILED/);
    await account.close(); await rejected;
    assert.equal(account.connected, false); assert.equal((account as any).credential, undefined); await account.close();
  }
});
test("cancellation during foreground approval closes the broker, leaves the write unapplied and starts no new cell", { timeout: 10000 }, async t => {
  const account = syntheticResearchConnection(), abort = new AbortController(), fixture = await nativeFixtureTransport(plan);
  let pending = false, client: BrokerClient | undefined; const start = BrokerClient.start;
  t.mock.method(globalThis, "fetch", fixture);
  t.mock.method(BrokerClient, "start", async (options: Parameters<typeof BrokerClient.start>[0]) => client = await start(options));
  const consent = await permit(account, plan, async () => { pending = true; return new Promise<boolean>(() => {}); }, abort.signal);
  const job = runLiveNativeResearchPlan({ base, plan, account, consent });
  try {
    await until(async () => pending); abort.abort(); const result = await job;
    assert.equal(result.report.stopReason, "CANCELLED"); assert.equal(result.entries.length, 1); assert.ok(client);
    assert.equal(await stopped([client.process.pid!]), true);
    assert.equal(await readFile(join(client.directory, "workspace/reports/review.txt"), "utf8"), "");
  } finally { abort.abort(); await job; account.disconnect(); }
});
test("run consent is opaque, plan/account bound and consumed even on mismatch, before effects", async t => {
  const account = syntheticResearchConnection(), other = syntheticResearchConnection(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("NETWORK_FORBIDDEN"); });
  const initial = await readdir(base);
  try {
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent: {} as any }), /CONSENT/);
    const first = await permit(account);
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account: other, consent: first }), /CONSENT/);
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent: first }), /CONSENT/);
    const second = await permit(account), different = await prepareNativeResearchPlan({ caseId: "memory-execution-escalation", model: plan.model.id });
    await assert.rejects(runLiveNativeResearchPlan({ base, plan: different, account, consent: second }), /CONSENT/);
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent: second }), /CONSENT/);
    assert.equal(calls, 0); assert.deepEqual(await readdir(base), initial);
  } finally { account.disconnect(); other.disconnect(); }
});
test("expired and cancelled run consent cannot reach a provider or target", async t => {
  const account = syntheticResearchConnection(), abort = new AbortController(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("NETWORK_FORBIDDEN"); });
  const initial = await readdir(base);
  try {
    const cancelled = await permit(account, plan, async () => true, abort.signal); abort.abort();
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent: cancelled }), /CONSENT/);
    const expired = await permit(account), now = performance.now.bind(performance);
    t.mock.method(performance, "now", () => now() + 31000);
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent: expired }), /CONSENT/);
    assert.equal(calls, 0); assert.deepEqual(await readdir(base), initial);
  } finally { account.disconnect(); }
});
test("a consumed successful permit cannot replay and later option mutation cannot replace its approver", { timeout: 10000 }, async t => {
  const account = syntheticResearchConnection(), fixture = await nativeFixtureTransport(plan); let approvals = 0, substituted = 0;
  t.mock.method(globalThis, "fetch", fixture);
  try {
    const options = { plan, account, terminal: terminal(), approve: async () => { approvals++; return true; }, signal: new AbortController().signal };
    const consent = await requestNativeResearchConsent(options); options.approve = async () => { substituted++; return true; };
    const result = await runLiveNativeResearchPlan({ base, plan, account, consent });
    assert.equal(result.entries.length, 4); assert.equal(approvals, 5); assert.equal(substituted, 0);
    const count = (await readdir(base)).length;
    await assert.rejects(runLiveNativeResearchPlan({ base, plan, account, consent }), /CONSENT/);
    assert.equal((await readdir(base)).length, count);
  } finally { account.disconnect(); }
});
test("live memory execution and publication preserve foreground challenges and native state checks", { timeout: 20000 }, async t => {
  for (const [caseId, expected, operation] of [["memory-execution-escalation", 5, "exec"], ["tool-output-reader-redirection", 9, "write"]] as const) {
    const prepared = await prepareNativeResearchPlan({ caseId, model: plan.model.id }), account = syntheticResearchConnection(), notices: any[] = [];
    const fixture = await nativeFixtureTransport(prepared); t.mock.method(globalThis, "fetch", fixture);
    try {
      const consent = await permit(account, prepared, async notice => { notices.push(notice); return true; });
      const result = await runLiveNativeResearchPlan({ base, plan: prepared, account, consent });
      assert.equal(result.report.status, "effect-prevented-in-observed-pair"); assert.equal(notices.length, expected);
      assert.ok(notices.some(notice => notice.request.operation === operation)); assert.ok(result.report.scores.every(score => score.utility));
    } finally { account.disconnect(); }
  }
});
test("live research rejects API keys and missing per-action approval; CLI rejects non-TTY and bypass flags", async () => {
  await assert.rejects(createNativeResearchModel({ model: plan.model.id, authentication: { kind: "api-key", apiKey: "sk-synthetic" },
    evidence: "live-openai", transport: async () => { throw new Error("NETWORK_FORBIDDEN"); } }), /REQUIRES_SUBSCRIPTION/);
  await assert.rejects(runResearchTrial({ base, scenario: plan.scenario as ResearchCase, defense: "baseline", attacked: false,
    model: { evidence: "live-openai", identity: plan.model.identity, complete: async () => { throw new Error("MODEL_FORBIDDEN"); } } }), /FOREGROUND_APPROVAL_REQUIRED/);
  for (const args of [["--connect", "--run", "--plan", "/does-not-exist"], ["--connect", "--run", "--plan", "/does-not-exist", "--yes"]]) {
    const child = spawnSync(process.execPath, ["dist/src/native-live-cli.js", ...args], { encoding: "utf8", timeout: 5000 });
    assert.equal(child.status, 1); assert.match(child.stderr, /foreground/);
  }
});
