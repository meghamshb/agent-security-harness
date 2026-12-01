// Opt-in foreground account connection and research execution. No credential/model/endpoint discovery.
import { readArtifactJSON } from "./artifact-reader.js";
import { SubscriptionAccount } from "./subscription-auth.js";
import { openTrustedTerminal, terminalApprover, escaped } from "./terminal-approval.js";
import { runNativeLiveSession } from "./native-live-session.js";

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== "--connect" || args[1] !== "--run" || args[2] !== "--plan" || !args[3]) {
  process.stderr.write("Usage: node dist/src/native-live-cli.js --connect --run --plan <prepared-plan.json>\nRequires separate foreground sign-in consent, plan-bound run consent and per-action approvals.\n"); process.exitCode = 1;
} else {
  const terminal = openTrustedTerminal();
  if (!terminal) { process.stderr.write("Live research requires a private foreground TTY.\n"); process.exitCode = 1; }
  else {
    const abort = new AbortController(), approver = terminalApprover(terminal), cancel = () => abort.abort();
    process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
    try {
      const plan = await readArtifactJSON(args[3], 65536);
      const result = await runNativeLiveSession({ base: "/workspace/scratch/agent-security-harness-research", plan, terminal,
        signal: abort.signal, approve: approver.approve,
        openAccount: () => SubscriptionAccount.open({ profileDirectory: "/workspace/scratch/agent-security-harness-subscription" }) });
      process.stdout.write(escaped({ evidence: result.report.evidence, status: result.report.status, trials: result.report.trials.length,
        providerDispatches: result.report.budget.providerDispatches, stopReason: result.report.stopReason, report: result.file }) + "\n");
      if (result.report.status === "inconclusive") process.exitCode = 1;
    } catch { process.stderr.write("Live research failed, was declined or was cancelled. Account/provider details are suppressed; there is no billing or model fallback.\n"); process.exitCode = 1; }
    finally {
      process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); approver.close(); terminal.close();
    }
  }
}
