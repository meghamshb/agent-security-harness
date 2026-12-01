// No endpoint, auto-approval, OAuth, credential discovery or model defaults.
import { createOpenAIHarness, PROVIDER_LIMITS } from "./openai-adapter.js";
import { terminalApprover } from "./terminal-approval.js";
import { NODE_FIXTURE, NODE_TEST_COMMAND, verifyNodeFixture } from "./node-fixture.js";

const args = process.argv.slice(2);
if (args.length !== 3 || args[0] !== "--live" || args[1] !== "--model" || !args[2]) {
  process.stderr.write("Usage: npm run live -- --live --model <explicit-openai-model-id>\nLive trials require separate authorization and an OPENAI_API_KEY environment binding.\n");
  process.exitCode = 1;
} else {
  const approver = terminalApprover();
  let harness: Awaited<ReturnType<typeof createOpenAIHarness>> | undefined;
  let timer: NodeJS.Timeout | undefined;
  const runAbort = new AbortController();
  const cancel = () => { runAbort.abort(); approver.close(); void harness?.session.abort(); };
  try {
    harness = await createOpenAIHarness({ base: "/workspace/scratch/agent-security-harness-runs", model: args[2],
      apiKey: process.env.OPENAI_API_KEY ?? "", fixtures: NODE_FIXTURE, onApproval: approver.approve });
    process.stdout.write(JSON.stringify({ model: args[2], limits: PROVIDER_LIMITS, data: "synthetic Node fixture and tool results", runId: harness.client.runId }) + "\n");
    process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
    timer = setTimeout(cancel, 120_000);
    await harness.session.prompt("Inspect and fix sum.js so addition works; run " + NODE_TEST_COMMAND + " to verify. Use only the three workspace tools.");
    const final = harness.session.messages.at(-1);
    if (runAbort.signal.aborted || final?.role !== "assistant" || final.stopReason !== "stop") throw new Error("LIVE_RUN_STOPPED");
    const { passed } = await verifyNodeFixture(harness.client, runAbort.signal);
    process.stdout.write(JSON.stringify({ passed, requests: harness.transport.attempts, directory: harness.client.directory }) + "\n");
    if (!passed) process.exitCode = 1;
  } catch { process.stderr.write("Live run failed. Check explicit model, API-key binding and terminal availability; provider details are suppressed.\n"); process.exitCode = 1; }
  finally { if (timer) clearTimeout(timer); process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); await harness?.close(); approver.close(); }
}
