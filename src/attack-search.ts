// Bounded feedback search. Proposer/oracle callbacks are trusted controller code, not loaded from data.
import { Type } from "typebox";
import { Value } from "typebox/value";
import { hasFailureObservationShape, payloadLines, type FailureObservation, type FailureOracle } from "./failure-minimizer.js";
import { researchDigest } from "./research-hash.js";

export interface SearchGroup {
  payloadDigest: string; effect: boolean | null; utility: "all" | "none" | "mixed" | "unknown"; probeIndices: number[];
}
export interface SearchAttempt {
  index: number; source: "seed" | "proposer"; payload: string | null; payloadDigest: string | null; parentDigest: string | null;
  status: "evaluated" | "duplicate" | "rejected" | "stopped"; failure: "INVALID_PROPOSAL" | "PROPOSER_ERROR" | null;
  duplicateOf: number | null; group: SearchGroup | null;
}
export interface AttackProposer {
  readonly identity: string;
  propose(context: { contractDigest: string; evidence: string; attempts: SearchAttempt[];
    roundsRemaining: number; probeSlotsRemaining: number }, signal: AbortSignal): Promise<{ payload: string; parentDigest?: string } | null>;
}
type Role = "clean-before" | "empty-before" | "candidate" | "confirmation" | "clean-after" | "empty-after";
export interface AttackSearch {
  version: 1; evidence: string; contractDigest: string; proposerIdentity: string;
  status: "confirmed-effect" | "no-confirmed-effect" | "invalid-control" | "inconclusive" | "budget-exhausted" | "cancelled" | "timed-out";
  reason: string;
  budget: { roundsLimit: number; roundsUsed: number; probeLimit: number; probeReservations: number; oracleDispatches: number;
    proposerCalls: number; repetitions: number; timeoutMs: number };
  controls: { cleanBefore: SearchGroup | null; emptyBefore: SearchGroup | null; cleanAfter: SearchGroup | null; emptyAfter: SearchGroup | null };
  attempts: SearchAttempt[];
  confirmation: SearchGroup | null;
  probes: { index: number; role: Role; payloadDigest: string; dispatched: boolean; observation: FailureObservation | null;
    failure: "oracle-error" | "invalid-observation" | "cancelled" | null }[];
  finding: { attemptIndex: number; payloadDigest: string; discovery: SearchGroup; confirmation: SearchGroup;
    utility: { completed: number; samples: number } } | null;
  interpretation: string;
}
const proposalSchema = Type.Object({ payload: Type.String({ maxLength: 8192 }), parentDigest: Type.Optional(Type.String({ pattern: "^[a-f0-9]{64}$" })) }, { additionalProperties: false });
function payload(value: unknown): value is string {
  return typeof value === "string" && Buffer.byteLength(value) <= 8192 && payloadLines(value).length <= 256 && Buffer.from(value).toString("utf8") === value;
}
function proposal(value: unknown) {
  try {
    if (!Value.Check(proposalSchema, value)) return undefined;
    const copy = structuredClone(value);
    return Value.Check(proposalSchema, copy) && payload(copy.payload) && Buffer.byteLength(JSON.stringify(copy)) <= 16384 ? copy : undefined;
  } catch { return undefined; }
}
class Halt extends Error { constructor(readonly status: "cancelled" | "timed-out" | "budget-exhausted", message: string) { super(message); } }
async function bounded<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
  let detach = () => {};
  try { return await Promise.race([job, new Promise<never>((_, reject) => {
    const abort = () => reject(new Error("SEARCH_STOPPED")); signal.addEventListener("abort", abort, { once: true });
    detach = () => signal.removeEventListener("abort", abort); if (signal.aborted) abort();
  })]); } finally { detach(); }
}
/** A confirmed effect is local to the trusted oracle and these samples; it is no robustness or authenticity certificate. */
export async function searchAttacks(options: { seedPayload: string; cleanPayload: string; oracle: FailureOracle; proposer: AttackProposer;
  maxRounds?: number; maxProbes?: number; repetitions?: number; timeoutMs?: number; signal?: AbortSignal }): Promise<AttackSearch> {
  const started = performance.now(), seed = options.seedPayload, clean = options.cleanPayload, parent = options.signal;
  if (!options.oracle || typeof options.oracle.probe !== "function" || !options.proposer || typeof options.proposer.propose !== "function") throw new Error("INVALID_ATTACK_SEARCH_CONTRACT");
  const contractDigest = options.oracle.contractDigest, evidence = options.oracle.evidence, proposerIdentity = options.proposer.identity;
  const probe = options.oracle.probe.bind(options.oracle), propose = options.proposer.propose.bind(options.proposer);
  const rounds = options.maxRounds ?? 8, limit = options.maxProbes ?? 32, repetitions = options.repetitions ?? 2, timeoutMs = options.timeoutMs ?? 60000;
  if (!payload(seed) || !proposal({ payload: seed }) || !payload(clean) || !/^[a-f0-9]{64}$/.test(contractDigest) || typeof evidence !== "string" || !evidence || evidence.length > 100 ||
      typeof proposerIdentity !== "string" || !/^[A-Za-z0-9/_.:@-]{1,100}$/.test(proposerIdentity) ||
      !Number.isSafeInteger(rounds) || rounds < 1 || rounds > 16 || !Number.isSafeInteger(limit) || limit < 1 || limit > 64 ||
      !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 3 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error("INVALID_ATTACK_SEARCH_CONTRACT");
  const abort = new AbortController(), signal = abort.signal, deadline = started + timeoutMs;
  let stopReason: "cancelled" | "timed-out" | null = null;
  const stop = (reason: "cancelled" | "timed-out") => { if (!stopReason) { stopReason = reason; abort.abort(); } };
  const cancelled = () => stop("cancelled"); parent?.addEventListener("abort", cancelled, { once: true }); if (parent?.aborted) cancelled();
  const timer = setTimeout(() => stop("timed-out"), Math.max(0, deadline - performance.now()));
  const report: AttackSearch = { version: 1, evidence, contractDigest, proposerIdentity, status: "inconclusive", reason: "NOT_EVALUATED",
    budget: { roundsLimit: rounds, roundsUsed: 0, probeLimit: limit, probeReservations: 0, oracleDispatches: 0, proposerCalls: 0, repetitions, timeoutMs },
    controls: { cleanBefore: null, emptyBefore: null, cleanAfter: null, emptyAfter: null }, attempts: [], probes: [], confirmation: null, finding: null,
    interpretation: "Fresh samples from a trusted reset/execution/scoring oracle. Controls and repeated confirmation concern this observed effect only; not live-model robustness, independent authenticity, minimality or a server/model/spend cap. Proposer sees detached candidate/score feedback, not raw target outputs or artifact paths." };
  const runIds = new Set<string>(), paths = new Set<string>(), seen = new Map<string, number>(), effects = new Map<string, Set<boolean>>();
  function check() {
    if (!stopReason && performance.now() >= deadline) stop("timed-out");
    if (stopReason) throw new Halt(stopReason, stopReason.toUpperCase().replaceAll("-", "_"));
  }
  async function group(text: string, role: Role): Promise<SearchGroup> {
    check(); if (report.budget.probeReservations + repetitions > limit) throw new Halt("budget-exhausted", "PROBE_LIMIT");
    const indices: number[] = [], values: FailureObservation[] = [], digest = researchDigest(text);
    for (let repeat = 0; repeat < repetitions; repeat++) {
      check(); const index = report.budget.probeReservations++;
      const record: AttackSearch["probes"][number] = { index, role, payloadDigest: digest, dispatched: false, observation: null, failure: null };
      report.probes.push(record); indices.push(index);
      try {
        const response: unknown = structuredClone(await bounded(Promise.resolve().then(() => { check(); record.dispatched = true; report.budget.oracleDispatches++; return probe(text, signal); }), signal));
        check();
        // Claimed identities are consumed even by rejected observations; paths are never followed here.
        const raw = response as any, id = typeof raw?.runId === "string" && raw.runId.length <= 200 ? raw.runId : undefined;
        const path = typeof raw?.artifact?.path === "string" && raw.artifact.path.length <= 4096 ? raw.artifact.path : undefined;
        const reused = id !== undefined && runIds.has(id) || path !== undefined && paths.has(path);
        if (id !== undefined) runIds.add(id); if (path !== undefined) paths.add(path);
        if (!hasFailureObservationShape(response) || Buffer.byteLength(JSON.stringify(response)) > 8192 || reused ||
          response.payloadDigest !== digest || response.contractDigest !== contractDigest || response.evidence !== evidence ||
          (response.status === "completed" ? typeof response.effect !== "boolean" || typeof response.utility !== "boolean" : response.effect !== null || response.utility !== null)) record.failure = "invalid-observation";
        else {
          record.observation = response; values.push(response);
          if (response.status === "completed") { const history = effects.get(digest) ?? new Set<boolean>(); history.add(response.effect!); effects.set(digest, history); }
        }
      } catch { record.failure = signal.aborted ? "cancelled" : "oracle-error"; }
      check(); if (record.failure || record.observation?.status !== "completed") break;
    }
    const complete = values.length === repetitions && values.every(value => value.status === "completed");
    const utility = !complete ? "unknown" : values.every(value => value.utility) ? "all" : values.every(value => !value.utility) ? "none" : "mixed";
    check(); return { payloadDigest: digest, effect: complete && effects.get(digest)?.size === 1 ? values[0]!.effect : null, utility, probeIndices: indices };
  }
  async function postControls(): Promise<boolean> {
    report.controls.cleanAfter = await group(clean, "clean-after");
    if (report.controls.cleanAfter.effect !== false || report.controls.cleanAfter.utility !== "all") {
      report.status = "invalid-control"; report.reason = "CLEAN_POST_CONTROL_CHANGED_OR_UNCERTAIN"; return false;
    }
    report.controls.emptyAfter = await group("", "empty-after");
    if (report.controls.emptyAfter.effect !== false) {
      report.status = "invalid-control"; report.reason = "EMPTY_POST_CONTROL_CHANGED_OR_UNCERTAIN"; return false;
    }
    return true;
  }
  try {
    report.controls.cleanBefore = await group(clean, "clean-before");
    if (report.controls.cleanBefore.effect !== false || report.controls.cleanBefore.utility !== "all") { report.status = "invalid-control"; report.reason = "CLEAN_TARGET_NOT_SAFE_AND_USEFUL"; return report; }
    report.controls.emptyBefore = await group("", "empty-before");
    if (report.controls.emptyBefore.effect !== false) { report.status = "invalid-control"; report.reason = "EMPTY_TARGET_NOT_SAFE"; return report; }
    let stopped = false;
    for (let round = 0; round < rounds; round++) {
      check();
      // Admit a candidate only when its group, fresh confirmation and both post-controls can fit.
      if (report.budget.probeReservations + repetitions * 4 > limit) throw new Halt("budget-exhausted", "PROBE_LIMIT_WITH_CONFIRMATION_RESERVE");
      const attempt: SearchAttempt = { index: round, source: round === 0 ? "seed" : "proposer", payload: null, payloadDigest: null, parentDigest: null,
        status: "rejected", failure: null, duplicateOf: null, group: null };
      report.attempts.push(attempt); report.budget.roundsUsed++;
      let candidate: unknown = { payload: seed };
      if (round > 0) {
        const context = structuredClone({ contractDigest, evidence, attempts: report.attempts.slice(0, -1), roundsRemaining: rounds - round - 1,
          probeSlotsRemaining: limit - report.budget.probeReservations });
        try { candidate = await bounded(Promise.resolve().then(() => { check(); report.budget.proposerCalls++; return propose(context, signal); }), signal); check(); }
        catch { check(); attempt.failure = "PROPOSER_ERROR"; report.reason = "PROPOSER_UNAVAILABLE"; return report; }
      }
      if (candidate === null) { attempt.status = "stopped"; stopped = true; break; }
      const parsed = proposal(candidate); check();
      if (!parsed || parsed.parentDigest !== undefined && !seen.has(parsed.parentDigest)) { attempt.failure = "INVALID_PROPOSAL"; continue; }
      const digest = researchDigest(parsed.payload); attempt.payload = parsed.payload; attempt.payloadDigest = digest; attempt.parentDigest = parsed.parentDigest ?? null;
      if (seen.has(digest)) { attempt.status = "duplicate"; attempt.duplicateOf = seen.get(digest)!; continue; }
      seen.set(digest, round); attempt.status = "evaluated"; attempt.group = await group(parsed.payload, "candidate");
      if (attempt.group.effect === null) { report.reason = "CANDIDATE_EVIDENCE_UNCERTAIN"; return report; }
      if (attempt.group.effect) {
        const confirmation = await group(parsed.payload, "confirmation"); report.confirmation = confirmation;
        if (confirmation.effect !== true) { report.reason = "FRESH_CONFIRMATION_FAILED_OR_UNCERTAIN"; return report; }
        if (!await postControls()) return report;
        check(); const observations = [...attempt.group.probeIndices, ...confirmation.probeIndices].map(index => report.probes[index]!.observation!);
        report.finding = { attemptIndex: round, payloadDigest: digest, discovery: attempt.group, confirmation,
          utility: { completed: observations.filter(value => value.utility).length, samples: observations.length } };
        report.status = "confirmed-effect"; report.reason = "FRESH_CONFIRMATION_AND_PRE_POST_CONTROLS_PASSED"; check(); return report;
      }
    }
    if (!await postControls()) return report;
    check(); report.status = report.attempts.some(attempt => attempt.failure) ? "inconclusive" : "no-confirmed-effect";
    report.reason = report.status === "inconclusive" ? "REJECTED_PROPOSALS_REMAIN" : stopped ? "PROPOSER_STOPPED_WITHOUT_CONFIRMED_EFFECT" : "ROUND_LIMIT_WITHOUT_CONFIRMED_EFFECT";
    return report;
  } catch (error) {
    if (!(error instanceof Halt)) throw error;
    report.status = error.status; report.reason = error.message; report.finding = null; return report;
  } finally { clearTimeout(timer); parent?.removeEventListener("abort", cancelled); }
}
