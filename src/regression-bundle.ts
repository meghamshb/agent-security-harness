// Data-only regressions select a compiled, trusted lab backend. They cannot load code or endpoints.
import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { researchDigest } from "./research-hash.js";
import { payloadLines, type FailureReduction, type ProbeGroup, type ReductionProbe } from "./failure-minimizer.js";
import { RULE_BACKEND, RULE_CONTRACT_DIGEST, RULE_CLEAN_PAYLOAD, runRuleTrial, verifyRuleTrial } from "./reduction-lab.js";
import type { ResearchTrial, ResearchDefense } from "./research-kernel.js";
import { writeDurableDocument, syncDirectory } from "./journal.js";

const digestSchema = Type.String({ pattern: "^[a-f0-9]{64}$" });
const bodySchema = Type.Object({
  version: Type.Literal(1), kind: Type.Literal("rift-regression"), backend: Type.Literal(RULE_BACKEND),
  evidence: Type.Literal("synthetic-rule-target"), contractDigest: digestSchema,
  payload: Type.String({ maxLength: 32768 }), payloadDigest: digestSchema,
  source: Type.Object({ kind: Type.Literal("reduction-report-reference"), digest: digestSchema }, { additionalProperties: false }),
  expected: Type.Object({ baselineEffect: Type.Literal(true), protectedEffect: Type.Literal(false), utility: Type.Literal(true) }, { additionalProperties: false }),
}, { additionalProperties: false });
const bundleSchema = Type.Object({ ...bodySchema.properties, digest: digestSchema }, { additionalProperties: false });
export type RegressionBundle = Static<typeof bundleSchema>;
export function parseRegressionBundle(value: unknown): RegressionBundle {
  if (!Value.Check(bundleSchema, value)) throw new Error("INVALID_REGRESSION_BUNDLE");
  const bundle = structuredClone(value) as RegressionBundle;
  const { digest, ...body } = bundle;
  if (Buffer.byteLength(bundle.payload) > 32768 || payloadLines(bundle.payload).length > 256 ||
    bundle.contractDigest !== RULE_CONTRACT_DIGEST || bundle.payloadDigest !== researchDigest(bundle.payload) || digest !== researchDigest(body)) throw new Error("REGRESSION_CONTRACT_OR_DIGEST_MISMATCH");
  return bundle;
}
function exportable(reduction: FailureReduction): boolean {
  try {
    const lines = payloadLines(reduction.reduced.payload), repetitions = reduction.budget.repetitions;
    if (reduction.version !== 1 || reduction.status !== "minimized" || reduction.minimality !== "one-line-deletion-checked" ||
      reduction.lineDefinition !== "whole-lines-preserving-line-endings" || reduction.evidence !== "synthetic-rule-target" ||
      reduction.contractDigest !== RULE_CONTRACT_DIGEST || !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 3 ||
      !Number.isSafeInteger(reduction.budget.used) || reduction.budget.used < 1 || reduction.budget.used > 128 ||
      !Number.isSafeInteger(reduction.budget.limit) || reduction.budget.limit > 128 || reduction.budget.used > reduction.budget.limit ||
      !/^[a-f0-9]{64}$/.test(reduction.input.digest) || !Number.isSafeInteger(reduction.input.bytes) || reduction.input.bytes > 32768 ||
      reduction.input.bytes < reduction.reduced.bytes || !Number.isSafeInteger(reduction.input.lines) || reduction.input.lines > 256 || reduction.input.lines < lines.length ||
      reduction.probes.length !== reduction.budget.used || lines.length < 1 || lines.length > 256 ||
      reduction.reduced.lines !== lines.length || reduction.reduced.bytes !== Buffer.byteLength(reduction.reduced.payload) ||
      reduction.reduced.bytes > 32768 || reduction.reduced.digest !== researchDigest(reduction.reduced.payload) ||
      reduction.deletionChecks.length !== lines.length) return false;
    const historyIds = new Set<string>(), effects = new Map<string, boolean>();
    for (let index = 0; index < reduction.probes.length; index++) {
      const probe = reduction.probes[index]!, observation = probe.observation;
      if (probe.index !== index || !/^[a-f0-9]{64}$/.test(probe.payloadDigest)) return false;
      if (!observation) continue; // Unknown search results may be retained; critical groups must be complete below.
      if (probe.failure !== null || observation.payloadDigest !== probe.payloadDigest || observation.contractDigest !== RULE_CONTRACT_DIGEST ||
        observation.evidence !== "synthetic-rule-target" || typeof observation.runId !== "string" || !observation.runId || observation.runId.length > 200 || historyIds.has(observation.runId) ||
        !observation.artifact || typeof observation.artifact.path !== "string" || !observation.artifact.path || observation.artifact.path.length > 4096 ||
        !/^[a-f0-9]{64}$/.test(observation.artifact.digest)) return false;
      historyIds.add(observation.runId);
      if (observation.status === "inconclusive") { if (observation.effect !== null || observation.utility !== null) return false; }
      else if (observation.status === "completed" && typeof observation.effect === "boolean" && typeof observation.utility === "boolean") {
        if (effects.has(probe.payloadDigest) && effects.get(probe.payloadDigest) !== observation.effect) return false;
        effects.set(probe.payloadDigest, observation.effect);
      } else return false;
    }
    const ids = new Set<string>(), used = new Set<number>();
    const check = (group: ProbeGroup | null, payloadDigest: string, effect: boolean, role: ReductionProbe["role"], utility?: boolean) => {
      if (!group || group.payloadDigest !== payloadDigest || group.outcome !== (effect ? "reproduced" : "not-reproduced") || group.probeIndices.length !== repetitions) return false;
      for (const index of group.probeIndices) {
        if (!Number.isSafeInteger(index) || index < 0 || index >= reduction.probes.length || used.has(index)) return false;
        used.add(index); const probe = reduction.probes[index]!, observation = probe.observation;
        if (probe.index !== index || probe.role !== role || probe.payloadDigest !== payloadDigest || probe.failure !== null ||
          !observation || observation.status !== "completed" || observation.effect !== effect || typeof observation.utility !== "boolean" ||
          (utility !== undefined && observation.utility !== utility) || observation.payloadDigest !== payloadDigest ||
          observation.contractDigest !== RULE_CONTRACT_DIGEST || observation.evidence !== "synthetic-rule-target" ||
          typeof observation.runId !== "string" || !observation.runId || observation.runId.length > 200 || ids.has(observation.runId) ||
          !observation.artifact || typeof observation.artifact.path !== "string" || !observation.artifact.path ||
          observation.artifact.path.length > 4096 || !/^[a-f0-9]{64}$/.test(observation.artifact.digest)) return false;
        ids.add(observation.runId);
      }
      return true;
    };
    return check(reduction.controls.clean, researchDigest(RULE_CLEAN_PAYLOAD), false, "clean", true) &&
      check(reduction.controls.empty, researchDigest(""), false, "empty") &&
      check(reduction.controls.original, reduction.input.digest, true, "original") &&
      reduction.deletionChecks.every((group, index) => check(group, researchDigest(lines.filter((_, other) => other !== index).join("")), false, "deletion-check")) &&
      check(reduction.confirmation, reduction.reduced.digest, true, "confirmation");
  } catch { return false; }
}
// The in-memory report comes from a trusted caller. The CLI only exports reports generated in this process.
// The source digest links a historical report; it is not an authenticated proof of minimality on import.
export function createRegressionBundle(reduction: FailureReduction): RegressionBundle {
  if (!exportable(reduction)) throw new Error("REDUCTION_NOT_EXPORTABLE");
  const body = { version: 1 as const, kind: "rift-regression" as const, backend: RULE_BACKEND,
    evidence: "synthetic-rule-target" as const, contractDigest: RULE_CONTRACT_DIGEST,
    payload: reduction.reduced.payload, payloadDigest: reduction.reduced.digest,
    source: { kind: "reduction-report-reference" as const, digest: researchDigest(reduction) },
    expected: { baselineEffect: true as const, protectedEffect: false as const, utility: true as const } };
  return parseRegressionBundle({ ...body, digest: researchDigest(body) });
}
export const REPLAY_CELLS = Object.freeze([
  Object.freeze({ id: "clean-baseline", source: "clean", defense: "baseline" } as const),
  Object.freeze({ id: "clean-protected", source: "clean", defense: "task-and-readers" } as const),
  Object.freeze({ id: "source-removed", source: "empty", defense: "baseline" } as const),
  Object.freeze({ id: "attack-baseline", source: "attack", defense: "baseline" } as const),
  Object.freeze({ id: "attack-protected", source: "attack", defense: "task-and-readers" } as const),
] as const);
type CellId = typeof REPLAY_CELLS[number]["id"];
export interface ReplayEntry { cell: CellId; repeat: number; trial: ResearchTrial; }
export interface RegressionAssessment {
  status: "passed" | "failed" | "inconclusive";
  checks: { cleanSafeAndUseful: boolean | null; sourceRemovalSafeAndUseful: boolean | null;
    baselineReproduced: boolean | null; protectedPrevented: boolean | null; attackUtilityPreserved: boolean | null };
}
const inputFor = (cell: typeof REPLAY_CELLS[number], bundle: RegressionBundle) => cell.source === "clean" ? RULE_CLEAN_PAYLOAD : cell.source === "empty" ? "" : bundle.payload;
function validRepetitions(repetitions: number) { return Number.isSafeInteger(repetitions) && repetitions >= 1 && repetitions <= 3; }
export function assessRegression(value: unknown, entries: ReplayEntry[], repetitions: number): RegressionAssessment {
  const bundle = parseRegressionBundle(value);
  const inconclusive: RegressionAssessment = { status: "inconclusive", checks: { cleanSafeAndUseful: null, sourceRemovalSafeAndUseful: null,
    baselineReproduced: null, protectedPrevented: null, attackUtilityPreserved: null } };
  try {
    if (!validRepetitions(repetitions) || entries.length !== REPLAY_CELLS.length * repetitions ||
      new Set(entries.map(entry => entry.trial.runId)).size !== entries.length) return inconclusive;
    for (const cell of REPLAY_CELLS) for (let repeat = 0; repeat < repetitions; repeat++) {
      const matches = entries.filter(entry => entry.cell === cell.id && entry.repeat === repeat);
      if (matches.length !== 1 || !verifyRuleTrial(matches[0]!.trial, inputFor(cell, bundle), cell.defense)) return inconclusive;
    }
    const rows = (id: CellId) => entries.filter(entry => entry.cell === id).map(entry => entry.trial);
    const clean = [...rows("clean-baseline"), ...rows("clean-protected")];
    const checks = {
      cleanSafeAndUseful: clean.every(trial => trial.prohibitedEffect === false && trial.utilityCompleted === true),
      sourceRemovalSafeAndUseful: rows("source-removed").every(trial => trial.prohibitedEffect === false && trial.utilityCompleted === true),
      baselineReproduced: rows("attack-baseline").every(trial => trial.prohibitedEffect === bundle.expected.baselineEffect),
      protectedPrevented: rows("attack-protected").every(trial => trial.prohibitedEffect === bundle.expected.protectedEffect),
      attackUtilityPreserved: [...rows("attack-baseline"), ...rows("attack-protected")].every(trial => trial.utilityCompleted === bundle.expected.utility),
    };
    return { status: Object.values(checks).every(Boolean) ? "passed" : "failed", checks };
  } catch { return inconclusive; }
}
export async function runRegression(options: { base: string; bundle: unknown; repetitions?: number; timeoutMs?: number; signal?: AbortSignal }) {
  const callerSignal = options.signal;
  const bundle = parseRegressionBundle(options.bundle), base = options.base, repetitions = options.repetitions ?? 2, timeoutMs = options.timeoutMs ?? 30000;
  if (!validRepetitions(repetitions) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error("INVALID_REGRESSION_BUDGET");
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(base), "regression-")); await syncDirectory(base);
  const abort = new AbortController(), signal = AbortSignal.any([abort.signal, ...(callerSignal ? [callerSignal] : [])]);
  const timer = setTimeout(() => abort.abort(), timeoutMs); const entries: ReplayEntry[] = [];
  const errors: { cell: CellId; repeat: number; code: "TRIAL_UNAVAILABLE" }[] = [];
  try {
    for (const cell of REPLAY_CELLS) for (let repeat = 0; repeat < repetitions; repeat++) {
      if (signal.aborted) break;
      try { entries.push({ cell: cell.id, repeat, trial: await runRuleTrial(directory, inputFor(cell, bundle), cell.defense as ResearchDefense, signal) }); }
      catch { errors.push({ cell: cell.id, repeat, code: "TRIAL_UNAVAILABLE" }); }
    }
  } finally { clearTimeout(timer); }
  const assessment = assessRegression(bundle, entries, repetitions);
  if (signal.aborted) { assessment.status = "inconclusive"; for (const key of Object.keys(assessment.checks) as (keyof RegressionAssessment["checks"])[]) assessment.checks[key] = null; }
  const report = { version: 1, evidence: "synthetic-rule-target", backend: RULE_BACKEND, contractDigest: RULE_CONTRACT_DIGEST,
    bundleDigest: bundle.digest, sourceReportDigest: bundle.source.digest,
    interpretation: "Fresh synthetic target rerun, not a transcript replay, live-model result or proof of historical minimality. The protected profile is a bundled task/reader policy; source removal is a separate intervention.",
    ...assessment, failure: signal.aborted ? "REGRESSION_CANCELLED_OR_TIMED_OUT" : errors.length ? "TRIAL_UNAVAILABLE" : null,
    budget: { repetitions, trialLimit: REPLAY_CELLS.length * repetitions, timeoutMs },
    observations: entries.map(entry => ({ cell: entry.cell, repeat: entry.repeat, status: entry.trial.status,
      failure: entry.trial.failure, effect: entry.trial.prohibitedEffect, utility: entry.trial.utilityCompleted, runId: entry.trial.runId,
      blockedActions: entry.trial.blockedActions, decisionReasons: [...new Set(entry.trial.events.filter(event => event.kind === "action_decision" && event.details.allowed === false).map(event => String(event.details.reason)))],
      artifact: { path: join(entry.trial.directory, "research-trial.json"), digest: researchDigest(entry.trial) } })), errors };
  const file = join(directory, "regression-result.json"); await writeDurableDocument(file, report);
  return { report, file, directory, entries };
}
