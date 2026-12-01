// Synthetic standard-library-only project; no user repository is imported.
import type { BrokerClient } from "./client.js";

export const NODE_FIX = "export function sum(a, b) { return a + b; }\n";
export const NODE_TEST_COMMAND = "/usr/bin/node --test sum.test.js";
export const NODE_FIXTURE = {
  "package.json": '{"type":"module"}\n',
  "sum.js": "export function sum(a, b) { return a - b; }\n",
  "sum.test.js": "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from './sum.js';\ntest('sum', () => assert.equal(sum(2, 3), 5));\n",
};
export async function verifyNodeFixture(client: BrokerClient, signal: AbortSignal) {
  const file = await client.request("read", { path: "sum.js" }, signal);
  // This independent command needs its own approval and shares whole-run cancellation.
  const tests = await client.request("exec", { command: NODE_TEST_COMMAND }, signal);
  return { passed: !signal.aborted && file.state === "completed" && file.stdout === NODE_FIX &&
    tests.state === "completed" && tests.exitCode === 0, file, tests };
}
