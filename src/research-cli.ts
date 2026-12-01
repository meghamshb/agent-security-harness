// Own research workflow; built-in synthetic targets only, no credentials or network calls.
import { readFile } from "node:fs/promises";
import { runResearchCampaign } from "./research-campaign.js";
import { verifyResearchTrace, type ResearchTrial } from "./research-kernel.js";

const args = process.argv.slice(2);
if (args.length === 2 && args[0] === "--verify-trace") {
  try {
    const raw = await readFile(args[1]!, "utf8");
    if (Buffer.byteLength(raw) > 1024 * 1024) throw new Error("ARTIFACT_TOO_LARGE");
    const trial = JSON.parse(raw) as ResearchTrial;
    const valid = Array.isArray(trial.events) && verifyResearchTrace(trial.events);
    process.stdout.write(JSON.stringify({ traceChainValid: valid,
      interpretation: "Hash-chain consistency only; no signature, external authenticity or semantic causation guarantee." }) + "\n");
    if (!valid) process.exitCode = 1;
  } catch { process.stderr.write("Research trace could not be verified.\n"); process.exitCode = 1; }
} else if (args.length !== 0) {
  process.stderr.write("Usage: node dist/src/research-cli.js [--verify-trace <research-trial.json>]\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(); const cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    process.stdout.write("Agent Cybersecurity Research Harness\nLocal controlled experiments; scripted model; real confined effects.\n");
    const { report, file } = await runResearchCampaign("/workspace/scratch/agent-security-harness-research", undefined, abort.signal);
    process.stdout.write(JSON.stringify({ findings: report.findings, evidenceFile: file }, null, 2) + "\n");
    if (report.findings.some(finding => finding.status !== "mitigated-in-scripted-case")) process.exitCode = 1;
  } catch { process.stderr.write("Research campaign failed or was cancelled; partial trials are not a successful evaluation.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
