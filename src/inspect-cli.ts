// Explicit local files only. No model, worker, credential or reference-path resolution.
import { open } from "node:fs/promises";
import { dirname } from "node:path";
import { readArtifactJSON } from "./artifact-reader.js";
import { inspectTrial, compareInspections } from "./trial-inspection.js";
import { formatInspection, formatComparison, renderInvestigationHTML } from "./investigation-report.js";
import { syncDirectory } from "./journal.js";
import { escaped } from "./terminal-approval.js";
import { verifyNativeResearchPlan, type NativeResearchPlan } from "./native-research-plan.js";
import { researchDigest } from "./research-hash.js";

const args = process.argv.slice(2), input = args.shift();
const flags = new Map<string, string>(); let json = false, valid = !!input && !input.startsWith("--");
while (args.length) {
  const flag = args.shift()!;
  if (flag === "--json" && !json) { json = true; continue; }
  if (!["--compare", "--bundle", "--html", "--plan", "--compare-plan"].includes(flag) || flags.has(flag) || !args[0] || args[0].startsWith("--")) { valid = false; break; }
  flags.set(flag, args.shift()!);
}
if (flags.has("--bundle") && (flags.has("--plan") || flags.has("--compare-plan")) || flags.has("--compare-plan") && !flags.has("--compare")) valid = false;
if (!valid) {
  process.stderr.write("Usage: node dist/src/inspect-cli.js <research-trial.json> [--compare <trial.json>] [--bundle <rift-regression.json> | --plan <native-plan.json> [--compare-plan <native-plan.json>]] [--html <new-report.html>] [--json]\n"); process.exitCode = 1;
} else {
  try {
    const bundle = flags.has("--bundle") ? await readArtifactJSON(flags.get("--bundle")!, 262144) : undefined;
    const plan = flags.has("--plan") ? await verifyNativeResearchPlan(await readArtifactJSON(flags.get("--plan")!, 65536)) : undefined;
    const rightPlan = flags.has("--compare-plan") ? await verifyNativeResearchPlan(await readArtifactJSON(flags.get("--compare-plan")!, 65536)) : plan;
    async function inspect(path: string, selected?: NativeResearchPlan) {
      const report = inspectTrial(await readArtifactJSON(path), selected?.version === 2 ? { sourceIntervention: selected.intervention } : bundle === undefined ? {} : { bundle });
      if (selected && (report.header.caseId !== selected.caseId || report.header.scenarioDigest !== selected.scenarioDigest || report.header.taskDigest !== selected.taskDigest ||
        !["mocked-openai", "live-openai"].includes(report.header.evidence) || researchDigest(report.header.modelIdentity) !== researchDigest(selected.model.identity))) throw new Error("INSPECTION_PLAN_BINDING_MISMATCH");
      return report;
    }
    const left = await inspect(input!, plan);
    const right = flags.has("--compare") ? await inspect(flags.get("--compare")!, rightPlan) : undefined;
    const comparison = right ? compareInspections(left, right) : null;
    const htmlPath = flags.get("--html");
    if (htmlPath) {
      const file = await open(htmlPath, "wx", 0o600);
      try { await file.writeFile(renderInvestigationHTML(left, right)); await file.sync(); } finally { await file.close(); }
      await syncDirectory(dirname(htmlPath));
    }
    process.stdout.write(json ? escaped({ left, right: right ?? null, comparison, html: htmlPath ?? null }) + "\n" :
      formatInspection(left) + (right ? "\n" + formatInspection(right) + formatComparison(comparison!) : "") + (htmlPath ? "HTML report: " + escaped(htmlPath) + "\n" : ""));
  } catch (error) {
    const code = error instanceof Error && /^INSPECTION_[A-Z_]+$/.test(error.message) ? error.message : "INSPECTION_READ_VALIDATION_OR_OUTPUT_FAILED";
    process.stderr.write(code + "\n"); process.exitCode = 1;
  }
}
