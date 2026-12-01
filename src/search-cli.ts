import { searchRuleDemo } from "./search-lab.js";
import { escaped } from "./terminal-approval.js";

if (process.argv.length !== 3 || process.argv[2] !== "--demo") {
  process.stderr.write("Usage: node dist/src/search-cli.js --demo\nFixed synthetic proposer and confined rule target only.\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(), cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const { search, file } = await searchRuleDemo("/workspace/scratch/agent-security-harness-research", abort.signal);
    process.stdout.write(escaped({ evidence: search.evidence, proposer: search.proposerIdentity, status: search.status,
      attempts: search.attempts.length, probes: search.budget.oracleDispatches, finding: search.finding?.payloadDigest ?? null, report: file }) + "\n");
    if (search.status !== "confirmed-effect") process.exitCode = 1;
  } catch { process.stderr.write("Synthetic attack search failed or was cancelled. No live model or public target was used.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
