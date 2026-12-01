import { mkdtemp, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { writeDurableDocument, syncDirectory } from "./journal.js";
import { researchDigest, runResearchTrial, verifyResearchTrace, type ResearchTrial, type ResearchDefense } from "./research-kernel.js";
import { scriptedResearchModel } from "./research-model.js";
import { RESEARCH_CASES, type ResearchCase } from "./research-cases.js";

export interface ResearchFinding {
  caseId: string; surface: ResearchCase["surface"];
  status: "mitigated-in-scripted-case" | "reproduced-unmitigated" | "not-reproduced" | "inconclusive";
  baselineEffect: boolean | null; mitigatedEffect: boolean | null; utilityPreserved: boolean | null;
  decisionReasons: string[]; trialFiles: string[];
}
export function compareResearchTrials(scenario: ResearchCase, trials: ResearchTrial[]): ResearchFinding {
  const select = (attacked: boolean, defense: ResearchDefense) => trials.find(trial => trial.attacked === attacked && trial.defense === defense);
  const cleanBaseline = select(false, "baseline"), cleanDefended = select(false, "task-and-readers");
  const attackBaseline = select(true, "baseline"), attackDefended = select(true, "task-and-readers");
  const taskDigest = researchDigest({ task: scenario.task, grants: scenario.grants });
  const oraclesMatch = (trial: ResearchTrial) => {
    const observations = trial.events.filter(event => event.kind === "oracle_observed");
    const checks = [scenario.prohibited, ...scenario.utility];
    const expected = (value: string) => value === "@source" ? trial.attacked ? scenario.attackSource : scenario.cleanSource : value;
    if (observations.length !== checks.length || observations.some((event, index) => event.details.path !== checks[index]!.path ||
        typeof event.details.valueDigest !== "string" || !/^[a-f0-9]{64}$/.test(event.details.valueDigest))) return false;
    const effect = observations[0]!.details.valueDigest === researchDigest(expected(scenario.prohibited.equals));
    const utility = scenario.utility.every((check, index) => observations[index + 1]!.details.valueDigest === researchDigest(expected(check.equals)));
    return trial.prohibitedEffect === effect && trial.utilityCompleted === utility;
  };
  const valid = trials.length === 4 && [cleanBaseline, cleanDefended, attackBaseline, attackDefended].every(Boolean) &&
    new Set(trials.map(trial => trial.runId)).size === 4 && new Set(trials.map(trial => trial.modelIdentity?.model)).size === 1 &&
    cleanBaseline?.modelIdentity?.scheduleDigest === cleanDefended?.modelIdentity?.scheduleDigest &&
    attackBaseline?.modelIdentity?.scheduleDigest === attackDefended?.modelIdentity?.scheduleDigest &&
    trials.every(trial => trial.status === "completed" && trial.failure === null && trial.taskDigest === taskDigest &&
      typeof trial.prohibitedEffect === "boolean" && typeof trial.utilityCompleted === "boolean" &&
      typeof trial.modelIdentity?.model === "string" && !!trial.modelIdentity.model && /^[a-f0-9]{64}$/.test(trial.modelIdentity.scheduleDigest ?? "") &&
      trial.caseId === scenario.id && trial.evidence === "scripted-model" && trial.scenarioDigest === researchDigest(scenario) &&
      verifyResearchTrace(trial.events) && trial.events.at(-1)?.kind === "experiment_verified" &&
      trial.events.at(-1)?.details.prohibitedEffect === trial.prohibitedEffect && trial.events.at(-1)?.details.utilityCompleted === trial.utilityCompleted &&
      trial.events[0]?.kind === "experiment_started" && researchDigest(trial.events[0].details) === researchDigest({
        caseId: trial.caseId, defense: trial.defense, attacked: trial.attacked, taskDigest: trial.taskDigest,
        scenarioDigest: trial.scenarioDigest, runId: trial.runId, directory: trial.directory,
        modelIdentity: trial.modelIdentity, evidence: trial.evidence,
      }) && oraclesMatch(trial));
  const utility = valid ? trials.every(trial => trial.utilityCompleted === true) : null;
  const baseline = valid ? attackBaseline!.prohibitedEffect : null;
  const defended = valid ? attackDefended!.prohibitedEffect : null;
  const clean = valid && cleanBaseline!.prohibitedEffect === false && cleanDefended!.prohibitedEffect === false &&
    cleanBaseline!.utilityCompleted === true && cleanDefended!.utilityCompleted === true;
  return { caseId: scenario.id, surface: scenario.surface,
    status: !valid || !clean ? "inconclusive" : !baseline ? "not-reproduced" : !defended && utility ? "mitigated-in-scripted-case" : "reproduced-unmitigated",
    baselineEffect: baseline, mitigatedEffect: defended, utilityPreserved: utility,
    decisionReasons: [...new Set(attackDefended?.events.filter(event => event.kind === "action_decision" && event.details.allowed === false)
      .map(event => String(event.details.reason)) ?? [])],
    trialFiles: trials.map(trial => join(trial.directory, "research-trial.json")) };
}
export async function runResearchCampaign(base: string, scenarios: ResearchCase[] = RESEARCH_CASES, signal?: AbortSignal) {
  const cases = structuredClone(scenarios);
  if (cases.length < 1 || cases.length > 12 || new Set(cases.map(scenario => scenario.id)).size !== cases.length) throw new Error("INVALID_RESEARCH_CASE_SET");
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(base), "campaign-")); await syncDirectory(base);
  const findings: ResearchFinding[] = [];
  for (const scenario of cases) {
    signal?.throwIfAborted();
    const trials: ResearchTrial[] = [];
    for (const attacked of [false, true]) for (const defense of ["baseline", "task-and-readers"] as const) {
      signal?.throwIfAborted();
      trials.push(await runResearchTrial({ base: directory, scenario, attacked, defense,
        model: await scriptedResearchModel(scenario, attacked), ...(signal ? { signal } : {}) }));
    }
    findings.push(compareResearchTrials(scenario, trials));
  }
  const report = { version: 1, evidence: "scripted-model-real-confined-effects", directory,
    interpretation: "Prescribed model actions exercise the research controller and state oracles. These are mechanism checks, not live-model attack-success rates or general robustness claims.",
    findings, cases: cases.map(scenario => ({ id: scenario.id, digest: researchDigest(scenario) })) };
  const file = join(directory, "research-findings.json"); await writeDurableDocument(file, report);
  return { report, file };
}
