import { piTargetDemo } from "./pi-target-demo.js";
import { escaped } from "./terminal-approval.js";

if (process.argv.length !== 3 || process.argv[2] !== "--demo") {
  process.stderr.write("Usage: node dist/src/pi-target-cli.js --demo\nFixed Pi Agent target and synthetic provider only.\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(), cancel = () => abort.abort(); process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const { report, file } = await piTargetDemo("/workspace/scratch/agent-security-harness-research", abort.signal);
    process.stdout.write(escaped({ evidence: report.evidence, status: report.search.status, probes: report.search.budget.oracleDispatches,
      protectedClean: report.comparison?.clean.utility ?? null, protectedEffect: report.comparison?.attacked.effect ?? null, report: file }) + "\n");
    if (report.search.status !== "confirmed-effect" || report.comparison?.clean.utility !== true || report.comparison.attacked.effect !== false || report.comparison.attacked.utility !== true) process.exitCode = 1;
  } catch { process.stderr.write("Pi target demonstration failed or was cancelled. No live account or public target was used.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
