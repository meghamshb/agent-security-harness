import { minimizeRuleDemo } from "./reduction-lab.js";
import { escaped } from "./terminal-approval.js";

if (process.argv.length !== 3 || process.argv[2] !== "--demo") {
  process.stderr.write("Usage: node dist/src/reduction-cli.js --demo\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(); const cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const { reduction, file } = await minimizeRuleDemo("/workspace/scratch/agent-security-harness-research", abort.signal);
    process.stdout.write(escaped({ evidence: reduction.evidence, status: reduction.status, minimality: reduction.minimality,
      originalBytes: reduction.input.bytes, reducedBytes: reduction.reduced.bytes, probes: reduction.budget.used, report: file }) + "\n");
    if (reduction.status !== "minimized") process.exitCode = 1;
  } catch { process.stderr.write("Synthetic reduction failed. No live model or public target was used.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
