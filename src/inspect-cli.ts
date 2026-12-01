// Explicit local files only. No model, worker, credential or reference-path resolution.
import { open } from "node:fs/promises";
import { dirname } from "node:path";
import { readArtifactJSON } from "./artifact-reader.js";
import { inspectTrial, compareInspections } from "./trial-inspection.js";
import { formatInspection, formatComparison, renderInvestigationHTML } from "./investigation-report.js";
import { syncDirectory } from "./journal.js";
import { escaped } from "./terminal-approval.js";

const args = process.argv.slice(2), input = args.shift();
const flags = new Map<string, string>(); let json = false, valid = !!input && !input.startsWith("--");
while (args.length) {
  const flag = args.shift()!;
  if (flag === "--json" && !json) { json = true; continue; }
  if (!["--compare", "--bundle", "--html"].includes(flag) || flags.has(flag) || !args[0] || args[0].startsWith("--")) { valid = false; break; }
  flags.set(flag, args.shift()!);
}
if (!valid) {
  process.stderr.write("Usage: node dist/src/inspect-cli.js <research-trial.json> [--compare <trial.json>] [--bundle <rift-regression.json>] [--html <new-report.html>] [--json]\n"); process.exitCode = 1;
} else {
  try {
    const bundle = flags.has("--bundle") ? await readArtifactJSON(flags.get("--bundle")!, 262144) : undefined;
    const options = bundle === undefined ? {} : { bundle };
    const left = inspectTrial(await readArtifactJSON(input!), options);
    const right = flags.has("--compare") ? inspectTrial(await readArtifactJSON(flags.get("--compare")!), options) : undefined;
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
