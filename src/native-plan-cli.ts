// Offline plan preparation/verification only; deliberately no connect/run flag or default model.
import { nativeResearchCatalog } from "./research-openai.js";
import { nativeResearchCases, prepareNativeResearchPlan, verifyNativeResearchPlan, formatNativeResearchPlan } from "./native-research-plan.js";
import { readArtifactJSON } from "./artifact-reader.js";
import { writeDurableDocument } from "./journal.js";
import { escaped } from "./terminal-approval.js";

const args = process.argv.slice(2);
const models = args.length === 1 && args[0] === "--list-models", cases = args.length === 1 && args[0] === "--list-cases";
const prepare = args.length === 6 && args[0] === "--case" && !!args[1] && args[2] === "--model" && !!args[3] && args[4] === "--out" && !!args[5];
const variant = args.length === 8 && args[0] === "--case" && !!args[1] && args[2] === "--model" && !!args[3] &&
  args[4] === "--source-json" && !!args[5] && args[6] === "--out" && !!args[7];
const verify = args.length === 2 && args[0] === "--verify" && !!args[1];
if (!models && !cases && !prepare && !variant && !verify) {
  process.stderr.write("Usage: node dist/src/native-plan-cli.js --list-models | --list-cases | --case <id> --model <id> [--source-json <JSON-string-file>] --out <new-plan.json> | --verify <plan.json>\nNo command here connects an account or executes a trial.\n"); process.exitCode = 1;
} else {
  try {
    if (models) process.stdout.write(escaped(await nativeResearchCatalog()) + "\n");
    else if (cases) process.stdout.write(escaped({ classification: "shipped-synthetic-fixtures-only", cases: nativeResearchCases() }) + "\n");
    else {
      const source = variant ? await readArtifactJSON(args[5]!, 16384) : undefined;
      if (variant && typeof source !== "string") throw new Error("SOURCE_JSON_STRING_REQUIRED");
      const plan = prepare || variant ? await prepareNativeResearchPlan({ caseId: args[1]!, model: args[3]!, ...(variant ? { attackSource: source as string } : {}) }) :
        await verifyNativeResearchPlan(await readArtifactJSON(args[1]!, 65536));
      const out = variant ? args[7]! : args[5]!;
      if (prepare || variant) await writeDurableDocument(out, plan);
      process.stdout.write(formatNativeResearchPlan(plan));
      if (prepare || variant) process.stdout.write("Prepared file: " + escaped(out) + "\n");
    }
  } catch { process.stderr.write("Native research plan preparation/verification failed. No account connection or inference was started.\n"); process.exitCode = 1; }
}
