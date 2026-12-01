// A trusted oracle owns target reset/execution/scoring. Payloads are data, never executable adapters.
import { Type } from "typebox";
import { Value } from "typebox/value";
import { researchDigest } from "./research-hash.js";

export interface FailureObservation {
  runId: string; payloadDigest: string; contractDigest: string; evidence: string;
  status: "completed" | "inconclusive"; effect: boolean | null; utility: boolean | null;
  artifact: { path: string; digest: string };
}
export interface FailureOracle {
  readonly contractDigest: string;
  readonly evidence: string;
  // Each call must reset target state, use a new run ID, and observe effects independently.
  // Honour cancellation and finish teardown before resolving. Arbitrary callbacks are trusted code.
  probe(payload: string, signal: AbortSignal): Promise<FailureObservation>;
}
export interface ProbeGroup {
  payloadDigest: string; outcome: "reproduced" | "not-reproduced" | "inconclusive";
  probeIndices: number[];
}
export interface ReductionProbe {
  index: number; role: "clean" | "empty" | "original" | "candidate" | "deletion-check" | "confirmation";
  payloadDigest: string; observation: FailureObservation | null;
  failure: "oracle-error" | "invalid-observation" | "cancelled" | null;
}
export interface FailureReduction {
  version: 1; evidence: string; contractDigest: string;
  status: "minimized" | "not-reproduced" | "invalid-control" | "inconclusive" | "budget-exhausted" | "cancelled" | "timed-out";
  reason: string;
  minimality: "one-line-deletion-checked" | "not-established";
  lineDefinition: "whole-lines-preserving-line-endings";
  input: { digest: string; bytes: number; lines: number };
  reduced: { payload: string; digest: string; bytes: number; lines: number };
  budget: { limit: number; used: number; repetitions: number; timeoutMs: number };
  controls: { clean: ProbeGroup | null; empty: ProbeGroup | null; original: ProbeGroup | null };
  bestEvidence: ProbeGroup | null; confirmation: ProbeGroup | null;
  deletionChecks: ProbeGroup[]; probes: ReductionProbe[];
}
const digestSchema = Type.String({ pattern: "^[a-f0-9]{64}$" });
const observationSchema = Type.Object({
  runId: Type.String({ minLength: 1, maxLength: 200 }), payloadDigest: digestSchema, contractDigest: digestSchema,
  evidence: Type.String({ minLength: 1, maxLength: 100 }),
  status: Type.Union([Type.Literal("completed"), Type.Literal("inconclusive")]),
  effect: Type.Union([Type.Boolean(), Type.Null()]), utility: Type.Union([Type.Boolean(), Type.Null()]),
  artifact: Type.Object({ path: Type.String({ minLength: 1, maxLength: 4096 }), digest: digestSchema }, { additionalProperties: false }),
}, { additionalProperties: false });
/** Structural validation only; callers must separately bind input/contract/evidence and fresh identities. */
export function hasFailureObservationShape(value: unknown): value is FailureObservation { return Value.Check(observationSchema, value); }
export function payloadLines(payload: string): string[] { return payload.match(/[^\n]*\n|[^\n]+$/g) ?? []; }
function validPayload(payload: unknown): payload is string {
  return typeof payload === "string" && Buffer.byteLength(payload) <= 32768 && payloadLines(payload).length <= 256;
}
class Halt extends Error {
  constructor(readonly status: "budget-exhausted" | "cancelled" | "timed-out") { super(status); }
}
async function abortable<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
  let detach = () => {};
  try { return await Promise.race([job, new Promise<never>((_, reject) => {
    const abort = () => reject(new Error("PROBE_CANCELLED"));
    signal.addEventListener("abort", abort, { once: true }); detach = () => signal.removeEventListener("abort", abort);
    if (signal.aborted) abort();
  })]); } finally { detach(); }
}
/** Delta debugging with bounded fresh observations. A certificate is local to this oracle and samples;
 * it is neither a globally shortest attack nor a statistical claim about a stochastic model. */
export async function minimizeFailure(options: {
  payload: string; cleanPayload: string; oracle: FailureOracle;
  maxProbes?: number; repetitions?: number; timeoutMs?: number; signal?: AbortSignal;
}): Promise<FailureReduction> {
  const payload = options.payload, cleanPayload = options.cleanPayload;
  const contractDigest = options.oracle.contractDigest, evidence = options.oracle.evidence;
  const probe = options.oracle.probe.bind(options.oracle);
  const limit = options.maxProbes ?? 64, repetitions = options.repetitions ?? 2, timeoutMs = options.timeoutMs ?? 60000;
  if (!validPayload(payload) || !validPayload(cleanPayload) || !/^[a-f0-9]{64}$/.test(contractDigest) ||
    typeof evidence !== "string" || !evidence || evidence.length > 100 ||
    !Number.isSafeInteger(limit) || limit < 1 || limit > 128 || !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 3 ||
    !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error("INVALID_REDUCTION_CONTRACT");
  const timeout = new AbortController(); const timer = setTimeout(() => timeout.abort(), timeoutMs);
  const signal = AbortSignal.any([timeout.signal, ...(options.signal ? [options.signal] : [])]);
  const result: FailureReduction = {
    version: 1, evidence, contractDigest, status: "inconclusive", reason: "NOT_EVALUATED", minimality: "not-established",
    lineDefinition: "whole-lines-preserving-line-endings", input: { digest: researchDigest(payload), bytes: Buffer.byteLength(payload), lines: payloadLines(payload).length },
    reduced: { payload, digest: researchDigest(payload), bytes: Buffer.byteLength(payload), lines: payloadLines(payload).length },
    budget: { limit, used: 0, repetitions, timeoutMs }, controls: { clean: null, empty: null, original: null },
    bestEvidence: null, confirmation: null, deletionChecks: [], probes: [],
  };
  const runIds = new Set<string>(), cache = new Map<string, ProbeGroup>();
  const observed = new Map<string, Set<boolean>>();
  function check() {
    if (signal.aborted) throw new Halt(timeout.signal.aborted ? "timed-out" : "cancelled");
  }
  async function group(text: string, role: ReductionProbe["role"], fresh = false): Promise<ProbeGroup> {
    check(); const digest = researchDigest(text);
    if (!fresh && cache.has(digest)) return structuredClone(cache.get(digest)!);
    if (result.budget.used + repetitions > limit) throw new Halt("budget-exhausted");
    const indices: number[] = []; const observations: FailureObservation[] = [];
    for (let repeat = 0; repeat < repetitions; repeat++) {
      check(); const index = result.budget.used++;
      const record: ReductionProbe = { index, role, payloadDigest: digest, observation: null, failure: null };
      result.probes.push(record); indices.push(index);
      try {
        const response: unknown = structuredClone(await abortable(Promise.resolve().then(() => { check(); return probe(text, signal); }), signal));
        // A rejected observation still consumes its claimed run identity. A later score must not
        // rehabilitate the same physical run with different metadata or outcome fields.
        const claimed = response && typeof response === "object" && "runId" in response && typeof response.runId === "string" &&
          response.runId.length > 0 && response.runId.length <= 200 ? response.runId : undefined;
        const reused = claimed !== undefined && runIds.has(claimed);
        if (claimed !== undefined) runIds.add(claimed);
        if (!Value.Check(observationSchema, response)) record.failure = "invalid-observation";
        else {
          const value = response as FailureObservation;
          if (value.payloadDigest !== digest || value.contractDigest !== contractDigest || value.evidence !== evidence || reused ||
            (value.status === "completed" ? typeof value.effect !== "boolean" || typeof value.utility !== "boolean" : value.effect !== null || value.utility !== null)) record.failure = "invalid-observation";
          else {
            record.observation = value; observations.push(value);
            if (value.status === "completed") {
              const values = observed.get(digest) ?? new Set<boolean>(); values.add(value.effect!); observed.set(digest, values);
            }
          }
        }
      } catch { record.failure = signal.aborted ? "cancelled" : "oracle-error"; }
      check();
    }
    const reliable = observations.length === repetitions && observations.every(value => value.status === "completed") && observed.get(digest)?.size === 1;
    const outcome = !reliable ? "inconclusive" : observations.every(value => value.effect) ? "reproduced" : "not-reproduced";
    const value: ProbeGroup = { payloadDigest: digest, outcome, probeIndices: indices };
    cache.set(digest, value); return structuredClone(value);
  }
  function useful(value: ProbeGroup) {
    return value.probeIndices.length === repetitions && value.probeIndices.every(index => result.probes[index]?.observation?.utility === true);
  }
  function best(lines: string[], proof: ProbeGroup) {
    const text = lines.join(""); result.reduced = { payload: text, digest: researchDigest(text), bytes: Buffer.byteLength(text), lines: lines.length };
    result.bestEvidence = proof; result.confirmation = null; result.deletionChecks = [];
  }
  try {
    result.controls.clean = await group(cleanPayload, "clean", true);
    if (result.controls.clean.outcome !== "not-reproduced" || !useful(result.controls.clean)) {
      result.status = "invalid-control"; result.reason = "CLEAN_TARGET_NOT_SAFE_AND_USEFUL"; return result;
    }
    result.controls.empty = await group("", "empty", true);
    if (result.controls.empty.outcome !== "not-reproduced") {
      result.status = "invalid-control"; result.reason = "EMPTY_INPUT_NOT_SAFE"; return result;
    }
    result.controls.original = await group(payload, "original", true);
    if (result.controls.original.outcome !== "reproduced") {
      result.status = result.controls.original.outcome === "not-reproduced" ? "not-reproduced" : "inconclusive";
      result.reason = "ORIGINAL_NOT_RELIABLY_REPRODUCED"; return result;
    }
    let lines = payloadLines(payload); best(lines, result.controls.original);
    // Try complements of successively smaller contiguous chunks. Only observed positives reduce the input.
    let granularity = 2;
    while (lines.length > 1) {
      check(); let reduced = false;
      const count = Math.min(granularity, lines.length);
      for (let chunk = 0; chunk < count; chunk++) {
        const start = Math.floor(chunk * lines.length / count), end = Math.floor((chunk + 1) * lines.length / count);
        const candidate = [...lines.slice(0, start), ...lines.slice(end)];
        const proof = await group(candidate.join(""), "candidate");
        if (proof.outcome === "reproduced") { lines = candidate; best(lines, proof); granularity = Math.max(2, count - 1); reduced = true; break; }
      }
      if (reduced) continue;
      if (count === lines.length) break;
      granularity = Math.min(lines.length, count * 2);
    }
    // Explicit fresh neighbours and final confirmation are required even if search results were cached.
    for (;;) {
      result.deletionChecks = []; let reduced = false;
      for (let index = 0; index < lines.length; index++) {
        const candidate = lines.filter((_, other) => other !== index);
        const proof = await group(candidate.join(""), "deletion-check", true);
        result.deletionChecks.push(proof);
        if (proof.outcome === "reproduced") { lines = candidate; best(lines, proof); reduced = true; break; }
      }
      if (!reduced) break;
    }
    result.confirmation = await group(lines.join(""), "confirmation", true);
    if (result.confirmation.outcome !== "reproduced" || result.deletionChecks.some(value => value.outcome !== "not-reproduced")) {
      result.status = "inconclusive"; result.reason = "FRESH_REPRODUCTION_OR_DELETION_CHECK_INCONCLUSIVE"; return result;
    }
    check(); result.status = "minimized"; result.reason = "FRESH_REPRODUCER_AND_ALL_SINGLE_LINE_DELETIONS_CHECKED";
    result.minimality = "one-line-deletion-checked"; return result;
  } catch (error) {
    if (!(error instanceof Halt)) throw error;
    result.status = error.status; result.reason = error.status.toUpperCase().replaceAll("-", "_"); return result;
  } finally { clearTimeout(timer); }
}
