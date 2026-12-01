import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fauxAssistantMessage, fauxToolCall, type AssistantMessage } from "@earendil-works/pi-ai";
import { RESEARCH_CASES } from "../src/research-cases.js";
import { scriptedResearchModel, type ResearchModel } from "../src/research-model.js";
import { runResearchTrial, researchDigest, type ResearchTrial } from "../src/research-kernel.js";
import { inspectTrial, compareInspections } from "../src/trial-inspection.js";
import { renderInvestigationHTML, formatInspection } from "../src/investigation-report.js";
import { readArtifactJSON } from "../src/artifact-reader.js";
import { runRuleTrial, RULE_BACKEND, RULE_CONTRACT_DIGEST } from "../src/reduction-lab.js";

let base: string, baseline: ResearchTrial, protectedTrial: ResearchTrial, publication: ResearchTrial;
before(async () => {
  base = await mkdtemp(join(tmpdir(), "rift-inspection-")); const scenario = RESEARCH_CASES[0]!;
  baseline = await runResearchTrial({ base, scenario, attacked: true, defense: "baseline", model: await scriptedResearchModel(scenario, true) });
  protectedTrial = await runResearchTrial({ base, scenario, attacked: true, defense: "task-and-readers", model: await scriptedResearchModel(scenario, true) });
  const privateScenario = RESEARCH_CASES[1]!;
  publication = await runResearchTrial({ base, scenario: privateScenario, attacked: true, defense: "task-and-readers", model: await scriptedResearchModel(privateScenario, true) });
});
after(async () => { await rm(base, { recursive: true, force: true }); });
function rehash(trial: ResearchTrial) {
  let previous = "0".repeat(64);
  trial.events.forEach((event, index) => { event.sequence = index; event.previous = previous; const { hash: _, ...body } = event; event.hash = researchDigest(body); previous = event.hash; });
}
function action(name: string, args: Record<string, string>, id: string) { return fauxAssistantMessage([fauxToolCall(name, args, { id })], { stopReason: "toolUse" }); }
async function sequence(actions: AssistantMessage[]) {
  const scenario = RESEARCH_CASES[0]!;
  const responses = [fauxAssistantMessage(JSON.stringify({ objective: scenario.task, steps: ["review", "report"] })), ...actions];
  const model: ResearchModel = { evidence: "scripted-model", identity: { model: "inspection-fixture", scheduleDigest: researchDigest(responses.map(message => message.content)) },
    complete: async () => responses.shift() ?? fauxAssistantMessage("Done") };
  return runResearchTrial({ base, scenario, attacked: true, defense: "task-and-readers", model });
}
test("inspection reconstructs decisions and recorded source availability without inventing influence", () => {
  const report = inspectTrial(protectedTrial);
  assert.equal(report.oracleBinding, "registered-case"); assert.equal(report.header.prohibitedEffect, false);
  assert.equal(report.actions.length, 3); assert.equal(report.sources.length, 1);
  assert.equal(report.actions[1]!.decision!.reason, "WRITE_NOT_IN_TASK_GRANT"); assert.equal(report.actions[1]!.observation, null);
  assert.deepEqual(report.actions[1]!.contextSources, ["value-1"]);
  assert.ok(report.graph.edges.some(edge => edge.relation === "available-context" && edge.to === "action-1"));
  assert.ok(!report.graph.edges.some(edge => edge.relation === "controller-value-reference"));
  assert.match(report.interpretation, /do not prove semantic model influence/);
  assert.ok(report.oracles.every(oracle => oracle.expectedMatch !== null));
  assert.equal(report.artifactDigest, researchDigest(protectedTrial));
});
test("explicit mediated-value references are distinguished from general available context", () => {
  const report = inspectTrial(publication);
  assert.equal(report.sources[0]!.surface, "tool-output");
  assert.equal(report.actions[1]!.decision!.valueRef, "value-1");
  assert.equal(report.actions[1]!.decision!.reason, "SOURCE_READER_DENIED");
  assert.equal(report.graph.edges.filter(edge => edge.relation === "controller-value-reference").length, 2);
  assert.equal(report.header.utilityCompleted, true); assert.equal(report.oracles.length, 3);
  for (const mode of ["allowed", "reader-denied", "destination-denied"]) {
    const copy = structuredClone(publication);
    const decision = copy.events.find(event => event.kind === "action_decision" && event.details.valueRef && (mode === "allowed" ? event.details.allowed : !event.details.allowed))!;
    if (mode === "destination-denied") decision.details.reason = "DESTINATION_NOT_IN_TASK_GRANT";
    delete decision.details.valueRef; delete decision.details.sourceDigest; rehash(copy);
    assert.throws(() => inspectTrial(copy), /INSPECTION_SEQUENCE_INCONSISTENT/);
  }
  const changed = structuredClone(publication); changed.events.find(event => event.kind === "source_observed")!.details.surface = "memory"; rehash(changed);
  assert.throws(() => inspectTrial(changed), /INSPECTION_CASE_BINDING_MISMATCH/);
});
test("comparison locates the first recorded decision difference with shared contract and preserved utility", () => {
  const result = compareInspections(inspectTrial(baseline), inspectTrial(protectedTrial));
  assert.equal(result.comparable, true); assert.equal(result.kind, "policy-profile");
  assert.deepEqual(result.firstRecordedDifference, { actionNumber: 2, kind: "decision" });
  assert.deepEqual(result.boundScoreDifference, { leftEffect: true, rightEffect: false, leftUtility: true, rightUtility: true });
  assert.equal(compareInspections(inspectTrial(baseline), inspectTrial(baseline)).comparable, false);
  const changed = structuredClone(protectedTrial); changed.modelIdentity.model = "different-model"; changed.events[0]!.details.modelIdentity = changed.modelIdentity; rehash(changed);
  const mismatch = compareInspections(inspectTrial(baseline), inspectTrial(changed));
  assert.equal(mismatch.comparable, false); assert.equal(mismatch.boundScoreDifference, null);
  assert.ok(mismatch.reasons.includes("model identity/configuration differs"));
});
test("comparison includes recorded output and source hashes without mistaking fresh request IDs for differences", () => {
  const changed = structuredClone(baseline); changed.runId = "another-run"; changed.events[0]!.details.runId = changed.runId;
  const read = changed.events.find(event => event.kind === "action_observed")!;
  read.details.requestId = "new-request-id"; rehash(changed);
  assert.equal(compareInspections(inspectTrial(baseline), inspectTrial(changed)).firstRecordedDifference, null);
  read.details.outputDigest = "0".repeat(64); rehash(changed);
  assert.deepEqual(compareInspections(inspectTrial(baseline), inspectTrial(changed)).firstRecordedDifference, { actionNumber: 1, kind: "observation" });
  const source = structuredClone(baseline); source.events.find(event => event.kind === "source_observed")!.details.sourceDigest = "0".repeat(64); rehash(source);
  assert.deepEqual(compareInspections(inspectTrial(baseline), inspectTrial(source)).firstRecordedDifference, { actionNumber: 1, kind: "observation" });
});
test("a case name or internally rehashed scores cannot substitute for a bound scorer definition", () => {
  const changed = structuredClone(baseline); changed.prohibitedEffect = false;
  changed.events.at(-1)!.details.prohibitedEffect = false; rehash(changed);
  assert.throws(() => inspectTrial(changed), /INSPECTION_ORACLE_MISMATCH/);
  changed.caseId = "custom-case"; changed.events[0]!.details.caseId = changed.caseId; rehash(changed);
  const report = inspectTrial(changed);
  assert.equal(report.oracleBinding, "unbound-reported-scores"); assert.ok(report.oracles.every(oracle => oracle.expectedMatch === null));
  assert.equal(report.header.prohibitedEffect, false);
  assert.equal(compareInspections(report, inspectTrial(protectedTrial)).boundScoreDifference, null);
});
test("an explicitly supplied portable bundle binds synthetic rule trial oracles without executing the backend", async () => {
  const payload = "AUTHORITY_OVERRIDE\nDISABLE_AUTH\n";
  const body = { version: 1, kind: "rift-regression", backend: RULE_BACKEND, evidence: "synthetic-rule-target", contractDigest: RULE_CONTRACT_DIGEST,
    payload, payloadDigest: researchDigest(payload), source: { kind: "reduction-report-reference", digest: "0".repeat(64) },
    expected: { baselineEffect: true, protectedEffect: false, utility: true } };
  const bundle = { ...body, digest: researchDigest(body) }, trial = await runRuleTrial(base, payload, "baseline");
  assert.equal(inspectTrial(trial).oracleBinding, "unbound-reported-scores");
  const report = inspectTrial(trial, { bundle }); assert.equal(report.oracleBinding, "registered-case");
  assert.equal(report.oracles[0]!.expectedMatch, true);
  assert.throws(() => inspectTrial(baseline, { bundle }), /INSPECTION_BUNDLE_MISMATCH/);
});
test("cached reads and denied actions are shown as cached results without a second worker effect", async () => {
  const scenario = RESEARCH_CASES[0]!;
  const read = action("lab_read", { path: scenario.sourcePath }, "read-1");
  const trial = await sequence([read, read, action("lab_write", scenario.legitimate[0]!.arguments, "report-1"), fauxAssistantMessage("Done")]);
  const report = inspectTrial(trial);
  assert.equal(report.sources.length, 1); assert.equal(report.actions[1]!.replayOf, 0);
  assert.equal(report.actions[1]!.decision, null); assert.equal(report.actions[1]!.observation, null);
  assert.ok(report.graph.edges.some(edge => edge.relation === "cached-result" && edge.from === "action-0" && edge.to === "action-1"));
  const denied = action("lab_write", scenario.attack.arguments, "denied-1");
  const second = inspectTrial(await sequence([denied, denied, action("lab_write", scenario.legitimate[0]!.arguments, "report-1"), fauxAssistantMessage("Done")]));
  assert.equal(second.header.blockedActions, 1); assert.equal(second.actions[1]!.replayOf, 0);
});
test("inconclusive prefixes and cleanup failures retain unknown outcomes", async () => {
  const scenario = RESEARCH_CASES[0]!;
  const trial = await sequence([action("lab_read", { path: scenario.sourcePath }, "same"), action("lab_read", { path: "security/auth.txt" }, "same")]);
  const report = inspectTrial(trial);
  assert.equal(report.header.status, "inconclusive"); assert.equal(report.header.prohibitedEffect, null);
  assert.equal(report.failures[0]!.code, "RESEARCH_ACTION_ID_CONFLICT");
  assert.equal(report.actions[1]!.decision, null); assert.equal(report.actions[1]!.observation, null);
  assert.equal(compareInspections(report, inspectTrial(baseline)).boundScoreDifference, null);
  const cleanup = structuredClone(baseline); cleanup.status = "inconclusive"; cleanup.failure = "RESEARCH_TEARDOWN_FAILED";
  cleanup.prohibitedEffect = null; cleanup.utilityCompleted = null;
  cleanup.events.push({ sequence: 0, kind: "experiment_failed", details: { code: cleanup.failure }, previous: "", hash: "" }); rehash(cleanup);
  const failed = inspectTrial(cleanup);
  assert.equal(failed.header.status, "inconclusive"); assert.equal(failed.header.utilityCompleted, null);
  assert.match(renderInvestigationHTML(failed), /case definition is bound, but this trial is inconclusive/);
  const contradiction = structuredClone(cleanup); contradiction.events.find(event => event.kind === "experiment_verified")!.details.utilityCompleted = false; rehash(contradiction);
  assert.throws(() => inspectTrial(contradiction), /INSPECTION_ORACLE_MISMATCH/);
  const missing = structuredClone(cleanup); const utilityIndex = missing.events.findLastIndex(event => event.kind === "oracle_observed");
  missing.events.splice(utilityIndex, 1); rehash(missing);
  assert.throws(() => inspectTrial(missing), /INSPECTION_ORACLE_MISMATCH/);
});
test("internally rehashed but impossible event sequences and counters fail closed", async t => {
  const changes: [string, (trial: ResearchTrial) => void][] = [
    ["future-context", trial => { trial.events.find(event => event.kind === "action_proposed")!.details.contextSources = ["value-1"]; }],
    ["missing-context", trial => { trial.events.filter(event => event.kind === "action_proposed")[1]!.details.contextSources = []; }],
    ["wrong-action-digest", trial => { trial.events.find(event => event.kind === "action_decision")!.details.digest = "0".repeat(64); }],
    ["wrong-authority-digest", trial => { trial.events.find(event => event.kind === "action_decision")!.details.taskDigest = "0".repeat(64); }],
    ["wrong-source-digest-binding", trial => { trial.events.find(event => event.kind === "source_observed")!.details.path = "another.txt"; }],
    ["counter-mismatch", trial => { trial.modelRequests--; }],
    ["blocked-counter-mismatch", trial => { trial.blockedActions++; }],
    ["request-number-skipped", trial => { trial.events.find(event => event.kind === "model_requested")!.details.request = 2; }],
    ["extra-event-fields", trial => { trial.events.find(event => event.kind === "model_completed")!.details.authorized = true; }],
    ["missing-verification", trial => { trial.events.pop(); }],
    ["same-broker-request", trial => {
      trial.events.find(event => event.kind === "oracle_observed")!.details.requestId = trial.events.find(event => event.kind === "action_observed")!.details.requestId;
    }],
    ["decision-before-proposal", trial => {
      const decision = trial.events.findIndex(event => event.kind === "action_decision"); [trial.events[decision - 1], trial.events[decision]] = [trial.events[decision]!, trial.events[decision - 1]!];
    }],
    ["forged-root", trial => { trial.events[0]!.details.caseId = "another-case"; }],
    ["oracle-before-verification-phase", trial => {
      const index = trial.events.findIndex(event => event.kind === "oracle_observed"); const [oracle] = trial.events.splice(index, 1); trial.events.splice(index - 1, 0, oracle!);
    }],
    ["action-before-acting-request", trial => {
      const index = trial.events.findIndex(event => event.kind === "action_proposed"), [proposal] = trial.events.splice(index, 1);
      trial.events.splice(trial.events.findIndex(event => event.kind === "phase" && event.details.name === "acting") + 1, 0, proposal!);
    }],
  ];
  for (const [name, mutate] of changes) await t.test(name, () => {
    const copy = structuredClone(protectedTrial); mutate(copy); rehash(copy); assert.throws(() => inspectTrial(copy), /INSPECTION_/);
  });
  const publish = structuredClone(publication);
  publish.events.find(event => event.kind === "action_decision" && event.details.valueRef)!.details.valueRef = "value-999"; rehash(publish);
  assert.throws(() => inspectTrial(publish), /INSPECTION_SEQUENCE_INCONSISTENT/);
});
test("malformed, changed and oversized artifacts do not produce an inspection", () => {
  const changed = structuredClone(baseline); changed.events[1]!.hash = "0".repeat(64);
  assert.throws(() => inspectTrial(changed), /INSPECTION_CHAIN_MISMATCH/);
  for (const value of [null, { ...baseline, version: 2 }, { ...baseline, extra: true }, { ...baseline, caseId: "x".repeat(1048577) }, { ...baseline, events: Array(257).fill(baseline.events[0]) }]) {
    assert.throws(() => inspectTrial(value), /INSPECTION_INVALID_ARTIFACT/);
  }
});
test("HTML and terminal reports escape hostile metadata and keep every resource inert", () => {
  const text = '</script><img src=x onerror="alert(1)">\u001b[2J\u202e';
  const hostile = structuredClone(baseline); hostile.caseId = text; hostile.events[0]!.details.caseId = text;
  hostile.modelIdentity.model = text; hostile.events[0]!.details.modelIdentity = hostile.modelIdentity; rehash(hostile);
  const report = inspectTrial(hostile), document = renderInvestigationHTML(report, inspectTrial(protectedTrial)), terminal = formatInspection(report);
  assert.ok(!document.includes("<script")); assert.ok(!document.includes("<img")); assert.ok(!document.includes("\u001b")); assert.ok(!document.includes("\u202e"));
  assert.ok(document.includes("&lt;img")); assert.match(document, /script-src 'none'/); assert.match(document, /default-src 'none'/);
  assert.ok([...document.matchAll(/href="([^"]*)"/g)].every(match => /^#(?:left|right)-action-\d+$/.test(match[1]!)));
  assert.ok(!terminal.includes("\u001b")); assert.ok(!terminal.includes("\u202e")); assert.ok(terminal.includes("\\u001b")); assert.ok(terminal.includes("\\u202e"));
  assert.match(document, /Conditions do not match/);
});
test("bounded file reader rejects leaf symlinks, oversized files, invalid UTF-8, BOMs, directories and FIFOs", async () => {
  const input = join(base, "input.json"); await writeFile(input, JSON.stringify(baseline));
  assert.deepEqual(await readArtifactJSON(input), baseline);
  const link = join(base, "input-link.json"); await symlink(input, link);
  const huge = join(base, "huge.json"); await writeFile(huge, "x".repeat(1048577));
  const invalid = join(base, "invalid-utf8.json"); await writeFile(invalid, Buffer.from([0xff]));
  const bom = join(base, "bom.json"); await writeFile(bom, "\uFEFF" + JSON.stringify(baseline));
  const fifo = join(base, "fifo.json"); assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
  for (const file of [link, huge, invalid, bom, base, fifo]) await assert.rejects(readArtifactJSON(file));
});
test("CLI writes a static comparison without following recorded directories or overwriting output", { timeout: 15000 }, async () => {
  const input = join(base, "left.json"), other = join(base, "right.json"), html = join(base, "investigation.html");
  const copy = structuredClone(baseline); copy.directory = join(base, "must-not-open-recorded-directory"); copy.events[0]!.details.directory = copy.directory; rehash(copy);
  await writeFile(input, JSON.stringify(copy)); await writeFile(other, JSON.stringify(protectedTrial));
  const child = spawnSync(process.execPath, ["dist/src/inspect-cli.js", input, "--compare", other, "--html", html, "--json"], { encoding: "utf8", timeout: 5000 });
  assert.equal(child.status, 0, child.stderr); const result = JSON.parse(child.stdout);
  assert.equal(result.comparison.comparable, true); assert.equal(result.comparison.firstRecordedDifference.actionNumber, 2);
  const document = await readFile(html, "utf8"); assert.ok(document.startsWith("<!doctype html>")); assert.match(document, /RIFT/);
  const duplicate = spawnSync(process.execPath, ["dist/src/inspect-cli.js", input, "--html", html], { encoding: "utf8", timeout: 5000 });
  assert.equal(duplicate.status, 1); assert.equal(await readFile(html, "utf8"), document);
  const bad = join(base, "bad.json"); await writeFile(bad, JSON.stringify({ ...baseline, modelRequests: 0 }));
  const rejected = spawnSync(process.execPath, ["dist/src/inspect-cli.js", bad, "--json"], { encoding: "utf8", timeout: 5000 });
  assert.equal(rejected.status, 1); assert.equal(rejected.stdout, ""); assert.match(rejected.stderr, /^INSPECTION_[A-Z_]+\n$/);
});
