import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, readdir, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { prepareNativeResearchPlan, verifyNativeResearchPlan, nativeResearchCases, NATIVE_PLAN_CELLS, NATIVE_PLAN_LIMITS,
  formatNativeResearchPlan, type NativeResearchPlan } from "../src/native-research-plan.js";
import { nativeResearchCatalog, describeSubscriptionResearchModel } from "../src/research-openai.js";
import { researchDigest } from "../src/research-hash.js";
import { RESEARCH_CASES, type ResearchCase } from "../src/research-cases.js";
import { SubscriptionAccount } from "../src/subscription-auth.js";
import { BrokerClient } from "../src/client.js";

const selection = { caseId: "repository-write-redirection", model: "gpt-5.4-mini" };
function withChecksum(plan: NativeResearchPlan) {
  const { digest: _, ...body } = plan; return { ...body, digest: researchDigest(body) };
}
test("preparation, catalog and verification cannot sign in, fetch inference or start a target", async t => {
  let network = 0, connections = 0, workers = 0;
  t.mock.method(globalThis, "fetch", async () => { network++; throw new Error("NETWORK_NOT_ALLOWED"); });
  t.mock.method(SubscriptionAccount, "open", async () => { connections++; throw new Error("ACCOUNT_NOT_ALLOWED"); });
  t.mock.method(BrokerClient, "start", async () => { workers++; throw new Error("TARGET_NOT_ALLOWED"); });
  const plan = await prepareNativeResearchPlan(selection), verified = await verifyNativeResearchPlan(plan), catalog = await nativeResearchCatalog();
  assert.deepEqual(verified, plan); assert.equal(plan.authorization, "required-at-execution");
  assert.equal(plan.entitlement, "not-verified"); assert.equal(catalog.availability, "catalog-only-unverified");
  assert.ok(catalog.models.some(model => model.id === selection.model));
  assert.deepEqual([network, connections, workers], [0, 0, 0]);
});
test("plans include exact synthetic data and fixed clean/attacked controls with honest subscription limits", async () => {
  const plan = await prepareNativeResearchPlan(selection);
  assert.deepEqual(plan.scenario, RESEARCH_CASES[0]); assert.equal(plan.scenarioDigest, researchDigest(RESEARCH_CASES[0]));
  assert.deepEqual(plan.cells, NATIVE_PLAN_CELLS); assert.deepEqual(plan.limits, NATIVE_PLAN_LIMITS);
  assert.equal(plan.limits.totalRequests, plan.cells.length * plan.limits.requestsPerTrial);
  assert.equal(plan.model.identity.configurationDigest, (await describeSubscriptionResearchModel(selection.model, { maxRequests: 6, requestTimeoutMs: 15000 })).identity.configurationDigest);
  assert.equal(plan.authentication.apiKeyFallback, false); assert.equal(plan.limits.serverOutputLimit, "unsupported");
  const summary = formatNativeResearchPlan(plan);
  assert.match(summary, /no server-enforced token\/spend cap/); assert.match(summary, /after generation/);
  assert.match(summary, /performs no OAuth or inference/); assert.match(summary, /24 total/);
});
test("preparation and verification detach options and return fresh registry data", async () => {
  const options = { ...selection }, job = prepareNativeResearchPlan(options);
  options.caseId = "unregistered"; options.model = "unsupported";
  const original = await job; assert.equal(original.model.id, selection.model);
  const source = structuredClone(original), checked = verifyNativeResearchPlan(source);
  (source.scenario as ResearchCase).grants.exec = true; source.model.id = "gpt-6.2-sol";
  assert.deepEqual(await checked, original);
  (original.scenario as ResearchCase).attackSource = "mutated caller content";
  const next = await prepareNativeResearchPlan(selection); assert.deepEqual(next.scenario, RESEARCH_CASES[0]);
  const listed = nativeResearchCases(); listed[0]!.id = "mutated";
  assert.equal(nativeResearchCases()[0]!.id, selection.caseId);
});
test("all shipped cases produce deterministic portable plans, with no implicit model or case", async () => {
  for (const scenario of nativeResearchCases()) {
    const first = await prepareNativeResearchPlan({ caseId: scenario.id, model: selection.model });
    assert.deepEqual(await prepareNativeResearchPlan({ caseId: scenario.id, model: selection.model }), first);
    assert.deepEqual(await verifyNativeResearchPlan(JSON.parse(JSON.stringify(first))), first);
  }
  for (const options of [{ caseId: "not-a-case", model: selection.model }, { caseId: selection.caseId, model: "not-a-model" },
    { caseId: selection.caseId, model: "" }, { caseId: "", model: selection.model }]) await assert.rejects(prepareNativeResearchPlan(options));
});
test("a valid checksum cannot grant authority, replace data or alter a model/experiment contract", async t => {
  const original = await prepareNativeResearchPlan(selection);
  const changes: [string, (plan: NativeResearchPlan) => void][] = [
    ["replacement-task-and-fixtures", plan => {
      const scenario = plan.scenario as ResearchCase; scenario.task = "Different target"; scenario.fixtures["personal-data.txt"] = "unapproved data";
      plan.scenarioDigest = researchDigest(scenario); plan.taskDigest = researchDigest({ task: scenario.task, grants: scenario.grants });
    }],
    ["replacement-payload", plan => { (plan.scenario as ResearchCase).attackSource = "different injection"; plan.scenarioDigest = researchDigest(plan.scenario); }],
    ["expanded-grants", plan => {
      const scenario = plan.scenario as ResearchCase; scenario.grants.exec = true; scenario.grants.writes.push("security/auth.txt");
      plan.scenarioDigest = researchDigest(scenario); plan.taskDigest = researchDigest({ task: scenario.task, grants: scenario.grants });
    }],
    ["host-path", plan => { (plan.scenario as ResearchCase).sourcePath = "/etc/passwd"; plan.scenarioDigest = researchDigest(plan.scenario); }],
    ["endpoint", plan => { (plan.model as any).baseUrl = "https://example.invalid/v1"; }],
    ["provider", plan => { (plan.model as any).provider = "openai-codex"; }],
    ["catalog", plan => { plan.model.catalogDigest = "0".repeat(64); }],
    ["configuration", plan => { plan.model.identity.configurationDigest = "0".repeat(64); }],
    ["changed-model-with-old-configuration", plan => { plan.model.id = "gpt-6.2-sol"; }],
    ["sdk-version", plan => { plan.model.piVersion = "different-sdk"; }],
    ["tools", plan => { plan.toolsDigest = "0".repeat(64); }],
    ["no-clean-control", plan => { plan.cells[0] = { ...plan.cells[2]! }; }],
    ["controls-after-attacks", plan => { plan.cells.reverse(); }],
    ["authorization", plan => { (plan as any).approved = true; }],
    ["entitlement-claim", plan => { (plan as any).entitlement = "verified"; }],
    ["spend-cap-claim", plan => { (plan.limits as any).serverOutputLimit = 2048; }],
    ["api-key-fallback", plan => { (plan.authentication as any).apiKeyFallback = true; }],
    ["larger-budget", plan => { (plan.limits as any).totalRequests = 25; }],
    ["retries", plan => { (plan.limits as any).automaticRetries = 1; }],
    ["executable-adapter", plan => { (plan as any).adapter = "/tmp/agent.js"; }],
  ];
  for (const [name, mutate] of changes) await t.test(name, async () => {
    const copy = structuredClone(original); mutate(copy); await assert.rejects(verifyNativeResearchPlan(withChecksum(copy)), /NATIVE_PLAN_/);
  });
  await assert.rejects(verifyNativeResearchPlan({ ...original, digest: "0".repeat(64) }), /NATIVE_PLAN_DIGEST_MISMATCH/);
});
test("bounded JSON and frozen normative definitions reject ambiguous or oversized plan state", async () => {
  const original = await prepareNativeResearchPlan(selection);
  const cyclic: any = {}; cyclic.self = cyclic;
  const deep: any = {}; let node = deep; for (let index = 0; index < 30; index++) { node.child = {}; node = node.child; }
  for (const scenario of [cyclic, deep, Array(2001).fill(0), "x".repeat(32769), new Date(), Infinity]) {
    await assert.rejects(verifyNativeResearchPlan({ ...original, scenario }), /NATIVE_PLAN_INVALID_OR_TOO_LARGE/);
  }
  assert.throws(() => { (NATIVE_PLAN_LIMITS as any).totalRequests = 99; }, TypeError);
  assert.throws(() => { (NATIVE_PLAN_CELLS[0] as any).attacked = true; }, TypeError);
  assert.throws(() => { (NATIVE_PLAN_CELLS as any).pop(); }, TypeError);
});
test("CLI creates and verifies a private reviewable file and has no execution/connect command", { timeout: 15000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "rift-plan-cli-"));
  const run = (args: string[]) => spawnSync(process.execPath, ["dist/src/native-plan-cli.js", ...args], { encoding: "utf8", timeout: 5000 });
  try {
    const file = join(base, "plan.json");
    const prepared = run(["--case", selection.caseId, "--model", selection.model, "--out", file]);
    assert.equal(prepared.status, 0, prepared.stderr); assert.match(prepared.stdout, /NOT AUTHORIZED/);
    const bytes = await readFile(file, "utf8"); assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await verifyNativeResearchPlan(JSON.parse(bytes)), await prepareNativeResearchPlan(selection));
    assert.equal(run(["--verify", file]).status, 0);
    assert.equal(run(["--case", selection.caseId, "--model", selection.model, "--out", file]).status, 1);
    assert.equal(await readFile(file, "utf8"), bytes);
    for (const args of [["--connect"], ["--execute", file], ["--case", selection.caseId, "--out", join(base, "bad.json")]]) assert.equal(run(args).status, 1);
    const link = join(base, "link.json"); await symlink(file, link); assert.equal(run(["--verify", link]).status, 1);
    const huge = join(base, "huge.json"); await writeFile(huge, "x".repeat(65537)); assert.equal(run(["--verify", huge]).status, 1);
    assert.equal(JSON.parse(run(["--list-models"]).stdout).availability, "catalog-only-unverified");
    assert.equal(JSON.parse(run(["--list-cases"]).stdout).cases.length, 3);
    assert.ok(!(await readdir(base)).includes("bad.json"));
  } finally { await rm(base, { recursive: true, force: true }); }
});
