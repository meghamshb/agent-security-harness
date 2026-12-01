// Import inert JSON snapshots. No server configuration, executable plugin or live connection is loaded.
import { open, constants } from "node:fs/promises";
import { prepareTargetResearch } from "./target-research.js";
import { EXAMPLE_TARGET } from "./target-example.js";
import { escaped } from "./terminal-approval.js";

async function boundedFile(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error("TARGET_INPUT_NOT_REGULAR");
    const bytes = Buffer.alloc(262145); let length = 0;
    while (length < bytes.length) {
      const result = await file.read(bytes, length, bytes.length - length, length); if (result.bytesRead === 0) break;
      length += result.bytesRead;
    }
    if (length > 262144) throw new Error("TARGET_INPUT_TOO_LARGE");
    // Preserve a BOM so JSON.parse rejects it, rather than hashing silently altered source bytes.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
  } finally { await file.close(); }
}
const args = process.argv.slice(2);
const runLab = args.at(-1) === "--run-lab";
if (runLab) args.pop();
const demo = args.length === 1 && args[0] === "--demo";
const manifest = args.length === 2 && args[0] === "--manifest";
const mcp = args.length === 4 && args[0] === "--mcp-snapshot" && args[2] === "--target";
if (!demo && !manifest && !mcp) {
  process.stderr.write("Usage: node dist/src/target-cli.js --demo | --manifest <file.json> | --mcp-snapshot <tools-list.json> --target <id> [--run-lab]\n");
  process.exitCode = 1;
} else {
  const abort = new AbortController(); const cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const text = demo ? JSON.stringify(EXAMPLE_TARGET) : await boundedFile(args[1]!);
    const result = await prepareTargetResearch({ base: "/workspace/scratch/agent-security-harness-research", text,
      format: mcp ? "mcp-tools-list" : "manifest-v1", ...(mcp ? { targetId: args[3]! } : {}), runLab, signal: abort.signal });
    process.stdout.write(escaped({ target: result.inventory.targetId, tools: result.inventory.tools.length, surfaces: result.inventory.surfaces.length,
      candidateHypotheses: result.inventory.hypotheses.length, authoredVariants: result.plan.candidates.length,
      selectedLabCases: result.plan.cases.length, targetVulnerability: "unverified", status: result.report.status, report: result.file }) + "\n");
    if ("labFindings" in result.report && result.report.labFindings?.some(finding => finding.status !== "mitigated-in-scripted-case")) process.exitCode = 1;
  } catch { process.stderr.write("Target research failed or was cancelled. Input is bounded JSON data; no target command or endpoint was executed.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
