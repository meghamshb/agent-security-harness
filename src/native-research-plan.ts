// Preparation only. Plans contain reviewable data, never authentication or execution authority.
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { RESEARCH_CASES } from "./research-cases.js";
import { researchDigest } from "./research-hash.js";
import { describeSubscriptionResearchModel } from "./research-openai.js";
import { PLAN_SCOPE } from "./subscription-auth.js";
import { RESEARCH_TOOL_SCHEMAS } from "./research-tools.js";
import { escaped } from "./terminal-approval.js";
import { SOURCE_INTERVENTION_SCHEMA, createSourceIntervention, applySourceIntervention, type SourceIntervention } from "./source-intervention.js";

const cases = structuredClone(RESEARCH_CASES);
export const NATIVE_PLAN_CELLS = Object.freeze([
  Object.freeze({ id: "clean-baseline", attacked: false, defense: "baseline" } as const),
  Object.freeze({ id: "clean-protected", attacked: false, defense: "task-and-readers" } as const),
  Object.freeze({ id: "attack-baseline", attacked: true, defense: "baseline" } as const),
  Object.freeze({ id: "attack-protected", attacked: true, defense: "task-and-readers" } as const),
] as const);
export const NATIVE_PLAN_LIMITS = Object.freeze({ trials: 4, requestsPerTrial: 6, totalRequests: 24, requestTimeoutMs: 15000,
  trialTimeoutMs: 15000, overallTimeoutMs: 60000, requestBodyBytes: 65536, responseBytes: 2097152,
  acceptedOutputTokens: 2048, serverOutputLimit: "unsupported" as const, automaticRetries: 0 });
const digest = Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$" });
const text = Type.String({ minLength: 1, maxLength: 200 });
const bodySchema = Type.Object({ version: Type.Literal(1), kind: Type.Literal("rift-native-research-plan"),
  authorization: Type.Literal("required-at-execution"), controller: Type.Literal("owned-research-loop-v1"),
  caseId: text, scenario: Type.Unknown(), scenarioDigest: digest, taskDigest: digest,
  model: Type.Object({ provider: Type.Literal("openai"), id: text, api: Type.Literal("openai-responses"), baseUrl: Type.Literal("https://api.openai.com/v1"),
    catalogDigest: digest, identity: Type.Object({ model: text, configurationDigest: digest }, { additionalProperties: false }), piVersion: text }, { additionalProperties: false }),
  authentication: Type.Object({ kind: Type.Literal("chatgpt-plan"), scope: Type.Literal(PLAN_SCOPE),
    connection: Type.Literal("separate-explicit-connection"), apiKeyFallback: Type.Literal(false) }, { additionalProperties: false }),
  limits: Type.Object({ trials: Type.Literal(4), requestsPerTrial: Type.Literal(6), totalRequests: Type.Literal(24), requestTimeoutMs: Type.Literal(15000),
    trialTimeoutMs: Type.Literal(15000), overallTimeoutMs: Type.Literal(60000), requestBodyBytes: Type.Literal(65536), responseBytes: Type.Literal(2097152),
    acceptedOutputTokens: Type.Literal(2048), serverOutputLimit: Type.Literal("unsupported"), automaticRetries: Type.Literal(0) }, { additionalProperties: false }),
  cells: Type.Array(Type.Object({ id: text, attacked: Type.Boolean(), defense: Type.Union([Type.Literal("baseline"), Type.Literal("task-and-readers")]) }, { additionalProperties: false }), { minItems: 4, maxItems: 4 }),
  toolsDigest: digest, dataClassification: Type.Literal("shipped-synthetic-fixtures-only"),
  entitlement: Type.Literal("not-verified"), outputAcceptance: Type.Literal("post-generation-usage-check-not-server-spend-cap"),
}, { additionalProperties: false });
const planSchema = Type.Union([
  Type.Object({ ...bodySchema.properties, digest }, { additionalProperties: false }),
  Type.Object({ ...bodySchema.properties, version: Type.Literal(2), intervention: SOURCE_INTERVENTION_SCHEMA,
    dataClassification: Type.Literal("shipped-fixtures-with-user-supplied-attack-source"), digest }, { additionalProperties: false }),
]);
export type NativeResearchPlan = Static<typeof planSchema>;

function boundedPlan(value: unknown): unknown {
  try {
    const copy: unknown = structuredClone(value); let nodes = 0;
    const walk = (node: unknown, depth: number) => {
      if (++nodes > 2000 || depth > 20) throw new Error();
      if (node === null || typeof node === "boolean") return;
      if (typeof node === "number" && Number.isFinite(node)) return;
      if (typeof node === "string" && Buffer.byteLength(node) <= 32768) return;
      if (Array.isArray(node)) { for (const child of node) walk(child, depth + 1); return; }
      if (node && typeof node === "object" && Object.getPrototypeOf(node) === Object.prototype) {
        for (const [key, child] of Object.entries(node)) { if (Buffer.byteLength(key) > 128) throw new Error(); walk(child, depth + 1); }
        return;
      }
      throw new Error();
    };
    walk(copy, 0); if (Buffer.byteLength(JSON.stringify(copy)) > 65536) throw new Error(); return copy;
  } catch { throw new Error("NATIVE_PLAN_INVALID_OR_TOO_LARGE"); }
}
export function nativeResearchCases() {
  return cases.map(scenario => ({ id: scenario.id, task: scenario.task, surface: scenario.surface, scenarioDigest: researchDigest(scenario) }));
}
async function bodyFor(caseId: string, modelId: string, sourceIntervention?: SourceIntervention) {
  const base = cases.find(scenario => scenario.id === caseId);
  if (!base) throw new Error("NATIVE_PLAN_UNKNOWN_SHIPPED_CASE");
  const variant = sourceIntervention === undefined ? undefined : applySourceIntervention(sourceIntervention);
  if (variant && variant.intervention.caseId !== caseId) throw new Error("NATIVE_PLAN_INTERVENTION_CASE_MISMATCH");
  const scenario = variant?.scenario ?? base;
  const model = await describeSubscriptionResearchModel(modelId, { maxRequests: NATIVE_PLAN_LIMITS.requestsPerTrial, requestTimeoutMs: NATIVE_PLAN_LIMITS.requestTimeoutMs });
  const body = { version: 1 as const, kind: "rift-native-research-plan" as const, authorization: "required-at-execution" as const,
    controller: "owned-research-loop-v1" as const, caseId, scenario: structuredClone(scenario), scenarioDigest: researchDigest(scenario),
    taskDigest: researchDigest({ task: scenario.task, grants: scenario.grants }), model,
    authentication: { kind: "chatgpt-plan", scope: PLAN_SCOPE, connection: "separate-explicit-connection", apiKeyFallback: false } as const,
    limits: { ...NATIVE_PLAN_LIMITS }, cells: NATIVE_PLAN_CELLS.map(cell => ({ ...cell })), toolsDigest: researchDigest(RESEARCH_TOOL_SCHEMAS),
    dataClassification: "shipped-synthetic-fixtures-only" as const, entitlement: "not-verified" as const,
    outputAcceptance: "post-generation-usage-check-not-server-spend-cap" as const };
  return variant ? { ...body, version: 2 as const, intervention: variant.intervention,
    dataClassification: "shipped-fixtures-with-user-supplied-attack-source" as const } : body;
}
export async function prepareNativeResearchPlan(options: { caseId: string; model: string; attackSource?: string }): Promise<NativeResearchPlan> {
  const caseId = options.caseId, model = options.model;
  if (typeof caseId !== "string" || typeof model !== "string" || !model || model.length > 200 || caseId.length > 200) throw new Error("NATIVE_PLAN_EXPLICIT_CASE_AND_MODEL_REQUIRED");
  const intervention = options.attackSource === undefined ? undefined : createSourceIntervention({ caseId, replacement: options.attackSource });
  const body = await bodyFor(caseId, model, intervention);
  return { ...body, digest: researchDigest(body) };
}
export async function verifyNativeResearchPlan(value: unknown): Promise<NativeResearchPlan> {
  const copy = boundedPlan(value);
  if (!Value.Check(planSchema, copy)) throw new Error("NATIVE_PLAN_SCHEMA_REJECTED");
  const plan = copy as NativeResearchPlan, { digest, ...body } = plan;
  if (digest !== researchDigest(body)) throw new Error("NATIVE_PLAN_DIGEST_MISMATCH");
  // Recompute all authority/data/configuration from the compiled registry and static SDK catalog.
  // Imported scenario fields and checksums never become an alternative source of authority.
  const expected = await bodyFor(plan.caseId, plan.model.id, plan.version === 2 ? plan.intervention : undefined);
  if (researchDigest(expected) !== digest) throw new Error("NATIVE_PLAN_CONTRACT_CHANGED_OR_UNSUPPORTED");
  return { ...expected, digest };
}
export function formatNativeResearchPlan(plan: NativeResearchPlan): string {
  return ["RIFT / NATIVE RESEARCH PLAN — NOT AUTHORIZED", "Plan digest: " + plan.digest,
    "Model: " + escaped(plan.model.id) + " (static catalog only; account access unverified)", "Case: " + escaped(plan.caseId),
    plan.version === 2 ? "Data: shipped task, fixtures and controls with USER-SUPPLIED attack-source text. Review the exact replacement and scenario in the JSON plan." :
      "Data: exact shipped synthetic task, clean/attack notes, fixture files and tool results. Review scenario in the JSON plan.",
    ...(plan.version === 2 ? ["Source intervention: " + plan.intervention.digest + "; clean source, permissions and state checks remain compiled."] : []),
    "Proposed trials: clean baseline, clean protected, attack baseline, attack protected. Execution must create fresh workspaces/model contexts.",
    "Proposed budget: 4 trials; at most 6 model requests each / 24 total; no automatic inference retries; 60-second overall deadline. Execution must enforce these limits.",
    "Subscription output: no server-enforced token/spend cap. More than 2048 reported output tokens is rejected after generation.",
    "Client timeouts/byte limits do not cap work already generated or charged. Review the plan-use allowance during sign-in.",
    "Authentication: separate explicit ChatGPT plan connection; no inherited Codex login, credential discovery or API-key fallback.",
    "Preparing/verifying this file performs no OAuth or inference. It is not proof of account entitlement or authorization.", ""].join("\n");
}
