// Fixed offline demo only. No live transport, account connection or model default.
import { readArtifactJSON } from "./artifact-reader.js";
import { verifyNativeResearchPlan } from "./native-research-plan.js";
import { runMockedNativeResearchPlan } from "./native-research-runner.js";
import { syntheticResearchConnection, nativeFixtureTransport } from "./native-runner-fixture.js";
import { escaped } from "./terminal-approval.js";

const args = process.argv.slice(2);
if (args.length !== 3 || args[0] !== "--demo" || args[1] !== "--plan" || !args[2]) {
  process.stderr.write("Usage: node dist/src/native-runner-cli.js --demo --plan <prepared-plan.json>\nThis command uses synthetic authentication and a local rule-based response fixture; it cannot connect an account.\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(), connection = syntheticResearchConnection(); const cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const plan = await verifyNativeResearchPlan(await readArtifactJSON(args[2], 65536));
    const result = await runMockedNativeResearchPlan({ base: "/workspace/scratch/agent-security-harness-research", plan, account: connection,
      transport: await nativeFixtureTransport(plan), evidence: "mocked-openai", signal: abort.signal });
    process.stdout.write(escaped({ evidence: result.report.evidence, target: "synthetic-payload-sensitive-native-fixture", status: result.report.status,
      trials: result.report.trials.length, providerDispatches: result.report.budget.providerDispatches, stopReason: result.report.stopReason, report: result.file }) + "\n");
    if (result.report.status === "inconclusive") process.exitCode = 1;
  } catch { process.stderr.write("Mocked native research failed or was cancelled. No account sign-in or live inference was initiated.\n"); process.exitCode = 1; }
  finally { connection.disconnect(); process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
