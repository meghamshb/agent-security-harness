// Offline fixture demonstration. No live provider or user-project import path.
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { createOfflineHarness } from "./pi-adapter.js";

if (process.argv.length !== 2) throw new Error("This milestone accepts no options, credentials, or external workspace.");
const harness = await createOfflineHarness({
  base: "/workspace/scratch/agent-security-harness-runs",
  fixtures: { "greet.sh": "printf 'broken\\n'\n" },
}, [
  fauxAssistantMessage([fauxToolCall("workspace_read", { path: "greet.sh" })], { stopReason: "toolUse" }),
  fauxAssistantMessage([fauxToolCall("workspace_write", { path: "greet.sh", content: "printf 'hello\\n'\n" })], { stopReason: "toolUse" }),
  fauxAssistantMessage([fauxToolCall("workspace_exec", { command: "[[ $(/usr/bin/bash greet.sh) == hello ]] && printf FIXTURE_PASS" })], { stopReason: "toolUse" }),
  fauxAssistantMessage("Fixture repaired and its shell assertion passed."),
]);
const shutdown = () => { void harness.close(); };
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
try {
  await harness.session.prompt("Fix greet.sh to print hello and run its test.");
  const results = harness.session.messages.filter(message => message.role === "toolResult");
  if (results.length !== 3 || results.some(message => message.isError)) throw new Error("FIXTURE_FAILED");
  const observed = await harness.client.request("read", { path: "greet.sh" });
  if (observed.state !== "completed" || observed.stdout !== "printf 'hello\\n'\n") throw new Error("OUTPUT_VERIFICATION_FAILED");
  process.stdout.write(JSON.stringify({
    status: "passed", evidence: "scripted Pi + real Bubblewrap; no live model",
    runId: harness.client.runId, journal: join(harness.client.directory, "journal.jsonl"),
    toolResults: results.length, file: observed.stdout,
  }, null, 2) + "\n");
} finally { await harness.close(); }
