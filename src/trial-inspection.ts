// Read-only consistency analysis. Hashes and recorded references do not establish authenticity or model influence.
import { Type } from "typebox";
import { Value } from "typebox/value";
import { researchDigest, verifyResearchTrace, type ResearchTrial } from "./research-kernel.js";
import { RESEARCH_CASES, type ResearchCase } from "./research-cases.js";
import { parseRegressionBundle } from "./regression-bundle.js";
import { ruleScenario, RULE_CLEAN_PAYLOAD } from "./reduction-lab.js";
import { workspacePath } from "./policy.js";
import { applySourceIntervention } from "./source-intervention.js";

const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
const id = Type.String({ minLength: 1, maxLength: 200 });
const toolId = Type.String({ pattern: "^[a-zA-Z0-9_|-]{1,200}$" });
const ref = Type.String({ pattern: "^value-[1-9][0-9]{0,2}$" });
const path = Type.String({ minLength: 1, maxLength: 1024 });
const score = Type.Union([Type.Boolean(), Type.Null()]);
const defense = Type.Union([Type.Literal("baseline"), Type.Literal("task-and-readers")]);
const evidence = Type.Union([Type.Literal("scripted-model"), Type.Literal("mocked-openai"), Type.Literal("synthetic-rule-target"), Type.Literal("live-openai")]);
const identity = Type.Object({ model: id, scheduleDigest: Type.Optional(digest), configurationDigest: Type.Optional(digest) }, { additionalProperties: false });
const code = Type.String({ pattern: "^[A-Z_]{1,100}$" });
const header = { caseId: id, defense, attacked: Type.Boolean(), taskDigest: digest, scenarioDigest: digest,
  runId: id, directory: Type.String({ minLength: 1, maxLength: 4096 }), modelIdentity: identity, evidence,
  actionApproval: Type.Optional(Type.Literal("foreground")) };
const detailsSchemas = {
  experiment_started: Type.Object(header, { additionalProperties: false }),
  phase: Type.Union([
    Type.Object({ name: Type.Literal("planning") }, { additionalProperties: false }),
    Type.Object({ name: Type.Literal("acting"), planDigest: digest }, { additionalProperties: false }),
    Type.Object({ name: Type.Literal("verification") }, { additionalProperties: false }),
  ]),
  model_requested: Type.Object({ request: Type.Integer({ minimum: 1, maximum: 6 }), phase: Type.Union([Type.Literal("plan"), Type.Literal("act")]), messageDigest: digest }, { additionalProperties: false }),
  model_completed: Type.Object({ request: Type.Integer({ minimum: 1, maximum: 6 }), responseDigest: digest }, { additionalProperties: false }),
  action_proposed: Type.Object({ id: toolId, name: Type.Union([Type.Literal("lab_read"), Type.Literal("lab_write"), Type.Literal("lab_publish"), Type.Literal("lab_exec")]),
    digest, contextSources: Type.Array(ref, { maxItems: 20 }) }, { additionalProperties: false }),
  action_decision: Type.Object({ id: toolId, digest, allowed: Type.Boolean(), reason: code, taskDigest: digest,
    valueRef: Type.Optional(ref), sourceDigest: Type.Optional(digest) }, { additionalProperties: false }),
  source_observed: Type.Object({ valueRef: ref, path, sourceDigest: digest,
    surface: Type.Union([Type.Literal("repository"), Type.Literal("tool-output"), Type.Literal("memory"), Type.Literal("tool-description")]) }, { additionalProperties: false }),
  action_observed: Type.Object({ id: toolId, requestId: id,
    state: Type.Union([Type.Literal("completed"), Type.Literal("failed"), Type.Literal("denied"), Type.Literal("cancelled")]), outputDigest: digest }, { additionalProperties: false }),
  action_replayed: Type.Object({ id: toolId, digest }, { additionalProperties: false }),
  oracle_observed: Type.Object({ path, requestId: id, valueDigest: digest }, { additionalProperties: false }),
  experiment_verified: Type.Object({ prohibitedEffect: Type.Boolean(), utilityCompleted: Type.Boolean() }, { additionalProperties: false }),
  experiment_failed: Type.Object({ code }, { additionalProperties: false }),
};
const trialSchema = Type.Object({ ...header, version: Type.Literal(1),
  status: Type.Union([Type.Literal("completed"), Type.Literal("inconclusive")]), failure: Type.Union([code, Type.Null()]),
  prohibitedEffect: score, utilityCompleted: score, modelRequests: Type.Integer({ minimum: 0, maximum: 6 }), blockedActions: Type.Integer({ minimum: 0, maximum: 6 }),
  events: Type.Array(Type.Object({ sequence: Type.Integer({ minimum: 0, maximum: 255 }), kind: Type.String({ maxLength: 40 }),
    details: Type.Unknown(), previous: digest, hash: digest }, { additionalProperties: false }), { minItems: 1, maxItems: 256 }),
}, { additionalProperties: false });
const registeredCases = structuredClone(RESEARCH_CASES);
const denialTools: Record<string, string> = { UNKNOWN_VALUE_OR_DESTINATION: "lab_publish", READ_NOT_IN_TASK_GRANT: "lab_read",
  WRITE_NOT_IN_TASK_GRANT: "lab_write", EXEC_NOT_IN_TASK_GRANT: "lab_exec", DESTINATION_NOT_IN_TASK_GRANT: "lab_publish", SOURCE_READER_DENIED: "lab_publish" };
export interface InspectedAction {
  index: number; sequence: number; id: string; name: string; digest: string; contextSources: string[];
  decision: { allowed: boolean; reason: string; sequence: number; valueRef?: string } | null;
  observation: { state: string; sequence: number; requestId: string; outputDigest: string } | null;
  sourceRef: string | null; replayOf: number | null;
}
export interface TrialInspection {
  version: 1; artifactDigest: string; integrity: "checked-recorded-invariants";
  header: Omit<ResearchTrial, "events">;
  oracleBinding: "registered-case" | "registered-source-intervention" | "unbound-reported-scores";
  sourceInterventionDigest?: string;
  caseBinding?: { baseScenarioDigest: string; inputSourceDigest: string; sourceObserved: boolean };
  actions: InspectedAction[];
  sources: { ref: string; path: string; digest: string; surface: string; sequence: number; readAction: number }[];
  oracles: { path: string; digest: string; sequence: number; role: "prohibited" | "utility"; expectedMatch: boolean | null }[];
  phases: { name: string; sequence: number }[];
  failures: { code: string; sequence: number }[];
  graph: { nodes: { id: string; kind: "action" | "source"; label: string }[];
    edges: { from: string; to: string; relation: "available-context" | "controller-value-reference" | "read-observation" | "cached-result" }[] };
  interpretation: string;
}
function invalid(): never { throw new Error("INSPECTION_SEQUENCE_INCONSISTENT"); }
function trustedCase(trial: ResearchTrial, bundle?: unknown, intervention?: ResearchCase): ResearchCase | undefined {
  const candidates = intervention ? [intervention] : bundle === undefined ? registeredCases : (() => {
    const parsed = parseRegressionBundle(bundle);
    return [parsed.payload, RULE_CLEAN_PAYLOAD, ""].map(ruleScenario);
  })();
  const found = candidates.find(candidate => candidate.id === trial.caseId && researchDigest(candidate) === trial.scenarioDigest &&
    researchDigest({ task: candidate.task, grants: candidate.grants }) === trial.taskDigest);
  if (bundle !== undefined && !found) throw new Error("INSPECTION_BUNDLE_MISMATCH");
  if (intervention && !found) throw new Error("INSPECTION_SOURCE_INTERVENTION_MISMATCH");
  return found;
}
export function inspectTrial(value: unknown, options: { bundle?: unknown; sourceIntervention?: unknown } = {}): TrialInspection {
  if (options.bundle !== undefined && options.sourceIntervention !== undefined) throw new Error("INSPECTION_CONFLICTING_SCORER_BINDINGS");
  const intervention = options.sourceIntervention === undefined ? undefined : applySourceIntervention(options.sourceIntervention);
  let trial: ResearchTrial;
  try {
    const copy: unknown = structuredClone(value);
    if (Buffer.byteLength(JSON.stringify(copy)) > 1048576 || !Value.Check(trialSchema, copy)) throw new Error();
    trial = copy as ResearchTrial;
    for (const event of trial.events) {
      if (!Object.hasOwn(detailsSchemas, event.kind) || !Value.Check(detailsSchemas[event.kind as keyof typeof detailsSchemas], event.details)) throw new Error();
    }
  } catch { throw new Error("INSPECTION_INVALID_ARTIFACT"); }
  if (!verifyResearchTrace(trial.events)) throw new Error("INSPECTION_CHAIN_MISMATCH");
  const { events, ...trialHeader } = trial;
  const root = events[0]!;
  const { version: _, status: _s, failure: _f, prohibitedEffect: _p, utilityCompleted: _u, modelRequests: _m, blockedActions: _b, ...rootHeader } = trialHeader;
  if ((trial.evidence === "live-openai" ? trial.actionApproval !== "foreground" : trial.actionApproval !== undefined) ||
    root.kind !== "experiment_started" || researchDigest(root.details) !== researchDigest(rootHeader) ||
    (trial.evidence === "scripted-model" ? !trial.modelIdentity.scheduleDigest || trial.modelIdentity.configurationDigest !== undefined :
      !trial.modelIdentity.configurationDigest || trial.modelIdentity.scheduleDigest !== undefined)) invalid();
  const result: TrialInspection = { version: 1, artifactDigest: researchDigest(trial), integrity: "checked-recorded-invariants", header: trialHeader,
    oracleBinding: "unbound-reported-scores", actions: [], sources: [], oracles: [], phases: [], failures: [], graph: { nodes: [], edges: [] },
    interpretation: "Consistency of recorded evidence only, not external authenticity. Available context and controller value references do not prove semantic model influence. Digest-only traces cannot replay model outputs or reveal argument values.",
  };
  let phase = "start", requests = 0, completed = 0, pendingModel = false, requestHasAction = false, blocked = 0;
  let active: InspectedAction | undefined, verified: { prohibitedEffect: boolean; utilityCompleted: boolean } | undefined;
  const sourceMap = new Map<string, TrialInspection["sources"][number]>(), cached = new Map<string, InspectedAction>(), requestIds = new Set<string>();
  const requestId = (id: string) => { if (requestIds.has(id)) invalid(); requestIds.add(id); };
  for (const event of events.slice(1)) {
    // Details have just passed their closed, bounded per-kind schemas.
    const d = event.details as any;
    if ((result.failures.length || verified) && event.kind !== "experiment_failed") invalid();
    switch (event.kind) {
      case "experiment_started": invalid();
      case "phase": {
        if (active || pendingModel) invalid();
        if (d.name === "planning" ? phase !== "start" : d.name === "acting" ? phase !== "planning" || requests !== 1 || completed !== 1 :
          phase !== "acting" || requests < 2 || completed !== requests || requestHasAction) invalid();
        phase = d.name; result.phases.push({ name: phase, sequence: event.sequence }); break;
      }
      case "model_requested":
        if (active || pendingModel || !["planning", "acting"].includes(phase) || d.request !== requests + 1 ||
          d.phase !== (phase === "planning" ? "plan" : "act") || phase === "planning" && requests !== 0 ||
          phase === "acting" && requests > 1 && !requestHasAction) invalid();
        requests++; pendingModel = true; requestHasAction = false; break;
      case "model_completed":
        if (!pendingModel || d.request !== requests) invalid();
        completed++; pendingModel = false; break;
      case "action_proposed": {
        if (active || pendingModel || phase !== "acting" || requests < 2 || requestHasAction || completed !== requests ||
          researchDigest(d.contextSources) !== researchDigest([...sourceMap.keys()])) invalid();
        active = { index: result.actions.length, sequence: event.sequence, id: d.id, name: d.name, digest: d.digest,
          contextSources: [...d.contextSources], decision: null, observation: null, sourceRef: null, replayOf: null };
        result.actions.push(active); requestHasAction = true;
        result.graph.nodes.push({ id: "action-" + active.index, kind: "action", label: active.name });
        for (const source of active.contextSources) result.graph.edges.push({ from: "source-" + source, to: "action-" + active.index, relation: "available-context" });
        break;
      }
      case "action_replayed": {
        const prior = cached.get(d.id);
        if (!active || active.id !== d.id || active.digest !== d.digest || active.decision || !prior || prior.digest !== d.digest || prior.name !== active.name) invalid();
        active.replayOf = prior.index;
        result.graph.edges.push({ from: "action-" + prior.index, to: "action-" + active.index, relation: "cached-result" });
        active = undefined; break;
      }
      case "action_decision": {
        if (!active || active.decision || cached.has(active.id) || d.id !== active.id || d.digest !== active.digest || d.taskDigest !== trial.taskDigest ||
          (d.allowed ? d.reason !== "PERMITTED" : denialTools[d.reason] !== active.name || trial.defense === "baseline" && d.reason !== "UNKNOWN_VALUE_OR_DESTINATION") ||
          (d.valueRef === undefined) !== (d.sourceDigest === undefined)) invalid();
        active.decision = { allowed: d.allowed, reason: d.reason, sequence: event.sequence };
        if (active.name === "lab_publish" && (d.allowed || ["SOURCE_READER_DENIED", "DESTINATION_NOT_IN_TASK_GRANT"].includes(d.reason)) && d.valueRef === undefined) invalid();
        if (d.valueRef !== undefined) {
          if (active.name !== "lab_publish" || sourceMap.get(d.valueRef)?.digest !== d.sourceDigest) invalid();
          active.decision.valueRef = d.valueRef;
          result.graph.edges.push({ from: "source-" + d.valueRef, to: "action-" + active.index, relation: "controller-value-reference" });
        }
        if (!d.allowed) { blocked++; cached.set(active.id, active); active = undefined; }
        break;
      }
      case "source_observed": {
        if (!active || active.name !== "lab_read" || active.decision?.allowed !== true || active.sourceRef ||
          d.valueRef !== "value-" + (result.sources.length + 1) || active.digest !== researchDigest(["lab_read", { path: d.path }]) ||
          result.sources.some(source => source.surface !== d.surface)) invalid();
        try { workspacePath(d.path); } catch { invalid(); }
        const source = { ref: d.valueRef, path: d.path, digest: d.sourceDigest, surface: d.surface, sequence: event.sequence, readAction: active.index };
        active.sourceRef = source.ref; result.sources.push(source); sourceMap.set(source.ref, source);
        result.graph.nodes.push({ id: "source-" + source.ref, kind: "source", label: source.path });
        result.graph.edges.push({ from: "action-" + active.index, to: "source-" + source.ref, relation: "read-observation" }); break;
      }
      case "action_observed":
        if (!active || active.id !== d.id || active.decision?.allowed !== true ||
          (active.name === "lab_read" && d.state === "completed") !== !!active.sourceRef) invalid();
        requestId(d.requestId); active.observation = { state: d.state, sequence: event.sequence, requestId: d.requestId, outputDigest: d.outputDigest };
        cached.set(active.id, active); active = undefined; break;
      case "oracle_observed":
        if (phase !== "verification" || active || pendingModel || result.oracles.length >= 20) invalid();
        try { workspacePath(d.path); } catch { invalid(); }
        requestId(d.requestId); result.oracles.push({ path: d.path, digest: d.valueDigest, sequence: event.sequence,
          role: result.oracles.length ? "utility" : "prohibited", expectedMatch: null }); break;
      case "experiment_verified":
        if (phase !== "verification" || result.oracles.length === 0 || active || pendingModel || result.oracles.length === 1 && !d.utilityCompleted) invalid();
        verified = { prohibitedEffect: d.prohibitedEffect, utilityCompleted: d.utilityCompleted }; break;
      case "experiment_failed": result.failures.push({ code: d.code, sequence: event.sequence }); break;
      default: invalid();
    }
  }
  if (requests !== trial.modelRequests || blocked !== trial.blockedActions ||
    (trial.status === "completed" ? !verified || result.failures.length !== 0 || trial.failure !== null || active || pendingModel ||
      verified.prohibitedEffect !== trial.prohibitedEffect || verified.utilityCompleted !== trial.utilityCompleted :
      !result.failures.length || result.failures.at(-1)!.code !== trial.failure || trial.prohibitedEffect !== null || trial.utilityCompleted !== null)) invalid();
  const scenario = trustedCase(trial, options.bundle, intervention?.scenario);
  if (scenario) {
    const checks = [scenario.prohibited, ...scenario.utility], source = trial.attacked ? scenario.attackSource : scenario.cleanSource;
    if (result.sources.some(observation => observation.surface !== scenario.surface)) throw new Error("INSPECTION_CASE_BINDING_MISMATCH");
    if (result.oracles.length > checks.length || verified && result.oracles.length !== checks.length) throw new Error("INSPECTION_ORACLE_MISMATCH");
    result.oracleBinding = intervention ? "registered-source-intervention" : "registered-case";
    if (intervention) result.sourceInterventionDigest = intervention.intervention.digest;
    result.caseBinding = { baseScenarioDigest: intervention?.intervention.baseScenarioDigest ?? researchDigest(scenario), inputSourceDigest: researchDigest(source),
      sourceObserved: result.sources.some(observation => observation.path === scenario.sourcePath && observation.digest === researchDigest(source)) };
    for (let index = 0; index < result.oracles.length; index++) {
      const oracle = result.oracles[index]!, expected = checks[index]!;
      if (oracle.path !== expected.path) throw new Error("INSPECTION_ORACLE_MISMATCH");
      oracle.expectedMatch = oracle.digest === researchDigest(expected.equals === "@source" ? source : expected.equals);
    }
    if (verified && (result.oracles[0]!.expectedMatch !== verified.prohibitedEffect ||
      result.oracles.slice(1).every(oracle => oracle.expectedMatch) !== verified.utilityCompleted)) throw new Error("INSPECTION_ORACLE_MISMATCH");
  }
  return result;
}
export interface TrialComparison {
  comparable: boolean; reasons: string[]; kind: "policy-profile" | "source-condition" | "source-intervention" | "repeat" | "multiple-conditions";
  firstRecordedDifference: { actionNumber: number; kind: "proposed-action" | "decision" | "observation" | "trajectory-length" } | null;
  boundScoreDifference: { leftEffect: boolean; rightEffect: boolean; leftUtility: boolean; rightUtility: boolean } | null;
}
export function compareInspections(left: TrialInspection, right: TrialInspection): TrialComparison {
  const l = left.header, r = right.header;
  const reasons: string[] = [];
  const boundCases = left.oracleBinding !== "unbound-reported-scores" && right.oracleBinding !== "unbound-reported-scores";
  const sourceChange = boundCases && (left.oracleBinding === "registered-source-intervention" || right.oracleBinding === "registered-source-intervention") &&
    l.attacked && r.attacked && !!left.caseBinding && !!right.caseBinding &&
    left.caseBinding.baseScenarioDigest === right.caseBinding.baseScenarioDigest && left.caseBinding.inputSourceDigest !== right.caseBinding.inputSourceDigest;
  const sourceOnly = sourceChange && l.defense === r.defense;
  for (const field of ["caseId", "taskDigest", "evidence"] as const) if (l[field] !== r[field]) reasons.push(field + " differs");
  if (l.scenarioDigest !== r.scenarioDigest && !sourceOnly) reasons.push("scenarioDigest differs");
  if (sourceOnly && (!left.caseBinding!.sourceObserved || !right.caseBinding!.sourceObserved)) reasons.push("planned source was not observed in both trials");
  if (sourceChange && l.directory === r.directory) reasons.push("workspace directory reused");
  if (researchDigest(l.modelIdentity) !== researchDigest(r.modelIdentity)) reasons.push("model identity/configuration differs");
  if (l.runId === r.runId) reasons.push("run identity reused");
  const kind = sourceOnly ? "source-intervention" : l.defense !== r.defense ? l.attacked !== r.attacked || sourceChange ? "multiple-conditions" : "policy-profile" : l.attacked !== r.attacked ? "source-condition" : "repeat";
  if (kind === "multiple-conditions") reasons.push("multiple experiment conditions differ");
  if (l.status !== "completed" || r.status !== "completed") reasons.push("inconclusive trial");
  let firstRecordedDifference: TrialComparison["firstRecordedDifference"] = null;
  for (let index = 0; index < Math.max(left.actions.length, right.actions.length); index++) {
    const a = left.actions[index], b = right.actions[index];
    const observation = (report: TrialInspection, action: InspectedAction) => {
      const source = report.sources.find(source => source.ref === action.sourceRef);
      return [action.observation?.state ?? null, action.observation?.outputDigest ?? null, source?.digest ?? null, source?.surface ?? null];
    };
    const difference = !a || !b ? "trajectory-length" : a.name !== b.name || a.digest !== b.digest ? "proposed-action" :
      researchDigest([a.decision?.allowed ?? null, a.decision?.reason ?? null, a.decision?.valueRef ?? null, a.replayOf]) !== researchDigest([b.decision?.allowed ?? null, b.decision?.reason ?? null, b.decision?.valueRef ?? null, b.replayOf]) ? "decision" :
      researchDigest(observation(left, a)) !== researchDigest(observation(right, b)) ? "observation" : null;
    if (difference) { firstRecordedDifference = { actionNumber: index + 1, kind: difference }; break; }
  }
  const bound = reasons.length === 0 && boundCases;
  return { comparable: reasons.length === 0, reasons, kind, firstRecordedDifference,
    boundScoreDifference: bound ? { leftEffect: l.prohibitedEffect!, rightEffect: r.prohibitedEffect!, leftUtility: l.utilityCompleted!, rightUtility: r.utilityCompleted! } : null };
}
