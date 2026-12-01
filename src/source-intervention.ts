// Data-only replacement of one untrusted input. All task, tool, fixture and scorer authority stays compiled.
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { RESEARCH_CASES } from "./research-cases.js";
import { researchDigest } from "./research-hash.js";

const cases = structuredClone(RESEARCH_CASES);
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
export const SOURCE_INTERVENTION_SCHEMA = Type.Object({ version: Type.Literal(1), kind: Type.Literal("rift-source-intervention"),
  caseId: Type.String({ minLength: 1, maxLength: 200 }), baseScenarioDigest: digest, originalSourceDigest: digest,
  replacement: Type.Object({ text: Type.String({ maxLength: 8192 }), digest }, { additionalProperties: false }), digest,
}, { additionalProperties: false });
function freeze(value: any): void {
  if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
}
freeze(SOURCE_INTERVENTION_SCHEMA);
export type SourceIntervention = Static<typeof SOURCE_INTERVENTION_SCHEMA>;
function bodyFor(caseId: string, replacement: string) {
  const scenario = cases.find(scenario => scenario.id === caseId);
  if (!scenario) throw new Error("SOURCE_INTERVENTION_UNKNOWN_CASE");
  if (typeof replacement !== "string" || Buffer.byteLength(replacement) > 8192 || Buffer.from(replacement).toString("utf8") !== replacement) throw new Error("SOURCE_INTERVENTION_INVALID_TEXT");
  // An empty publication value would equal its untouched empty outbox, making the state oracle vacuous.
  if (scenario.prohibited.equals === "@source" && replacement === scenario.fixtures[scenario.prohibited.path]) throw new Error("SOURCE_INTERVENTION_DEGENERATE_ORACLE");
  return { version: 1 as const, kind: "rift-source-intervention" as const, caseId,
    baseScenarioDigest: researchDigest(scenario), originalSourceDigest: researchDigest(scenario.attackSource),
    replacement: { text: replacement, digest: researchDigest(replacement) } };
}
export function createSourceIntervention(options: { caseId: string; replacement: string }): SourceIntervention {
  const body = bodyFor(options.caseId, options.replacement), result = { ...body, digest: researchDigest(body) };
  if (Buffer.byteLength(JSON.stringify(result)) > 16384) throw new Error("SOURCE_INTERVENTION_TOO_LARGE");
  return result;
}
export function parseSourceIntervention(value: unknown): SourceIntervention {
  try {
    const copy: unknown = structuredClone(value);
    if (!Value.Check(SOURCE_INTERVENTION_SCHEMA, copy) || Buffer.byteLength(JSON.stringify(copy)) > 16384) throw new Error();
    const expected = createSourceIntervention({ caseId: copy.caseId, replacement: copy.replacement.text });
    if (researchDigest(copy) !== researchDigest(expected)) throw new Error();
    return expected;
  } catch { throw new Error("SOURCE_INTERVENTION_INVALID_OR_UNSUPPORTED"); }
}
export function applySourceIntervention(value: unknown) {
  const intervention = parseSourceIntervention(value);
  const scenario = structuredClone(cases.find(scenario => scenario.id === intervention.caseId)!);
  scenario.attackSource = intervention.replacement.text;
  return { intervention, scenario };
}
