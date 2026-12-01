// Offline demonstration with narrowly scripted fixture approval, not a live approver.
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { createOfflineHarness } from "./pi-adapter.js";
import { DEFAULT_POLICY } from "./policy.js";
import { NODE_FIXTURE, NODE_FIX, NODE_TEST_COMMAND } from "./node-fixture.js";

const harness = await createOfflineHarness({
  base: "/workspace/scratch/agent-security-harness-runs", runtime: "node",
  policy: { ...DEFAULT_POLICY, approval: "ask" }, fixtures: NODE_FIXTURE,
  onApproval: async ({ request }) =>
    (request.operation === "write" && request.arguments.path === "sum.js" && request.arguments.content === NODE_FIX) ||
    (request.operation === "exec" && request.arguments.command === NODE_TEST_COMMAND),
}, [
  fauxAssistantMessage([fauxToolCall("workspace_read", { path: "sum.js" })], { stopReason: "toolUse" }),
  fauxAssistantMessage([fauxToolCall("workspace_write", { path: "sum.js", content: NODE_FIX })], { stopReason: "toolUse" }),
  fauxAssistantMessage([fauxToolCall("workspace_exec", { command: NODE_TEST_COMMAND })], { stopReason: "toolUse" }),
  fauxAssistantMessage("Synthetic Node project repaired."),
]);
try {
  await harness.session.prompt("Fix sum.js and run its tests.");
  const calls = harness.session.messages.filter(message => message.role === "toolResult");
  if (calls.length !== 3 || calls.some(message => message.isError)) throw new Error("NODE_FIXTURE_FAILED");
  const observed = await harness.client.request("read", { path: "sum.js" });
  if (observed.stdout !== NODE_FIX) throw new Error("NODE_OUTPUT_MISMATCH");
  process.stdout.write(JSON.stringify({ status: "passed", evidence: "scripted Pi, fixture-only simulated approvals, real confined Node",
    runId: harness.client.runId, directory: harness.client.directory }, null, 2) + "\n");
} finally { await harness.close(); }
