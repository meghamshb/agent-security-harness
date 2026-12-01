import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { BrokerClient } from "../src/client.js";
import { createOfflineHarness } from "../src/pi-adapter.js";
import { DEFAULT_POLICY } from "../src/policy.js";
import { NODE_FIXTURE, NODE_FIX, NODE_TEST_COMMAND, verifyNodeFixture } from "../src/node-fixture.js";
import { withClient, until, descendants, stopped } from "./helpers.js";

test("scripted Pi repairs the Node fixture and real confined node:test passes", { timeout: 20_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "node-fixture-test-"));
  let harness: Awaited<ReturnType<typeof createOfflineHarness>> | undefined;
  const approvals: string[] = [];
  try {
    harness = await createOfflineHarness({ base, runtime: "node", fixtures: NODE_FIXTURE, policy: { ...DEFAULT_POLICY, approval: "ask" },
      onApproval: async ({ request }) => {
        approvals.push(request.operation);
        return (request.operation === "write" && request.arguments.path === "sum.js" && request.arguments.content === NODE_FIX) ||
          (request.operation === "exec" && request.arguments.command === NODE_TEST_COMMAND);
      } }, [
      fauxAssistantMessage([fauxToolCall("workspace_read", { path: "sum.js" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("workspace_exec", { command: NODE_TEST_COMMAND })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("workspace_write", { path: "sum.js", content: NODE_FIX })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("workspace_exec", { command: NODE_TEST_COMMAND })], { stopReason: "toolUse" }),
      fauxAssistantMessage("Fixed."),
    ]);
    await harness.session.prompt("Repair and test addition.");
    const results = harness.session.messages.filter(message => message.role === "toolResult").map(message => message.details as any);
    assert.equal(results.length, 4);
    assert.equal(results[1].exitCode, 1); assert.equal(results[3].exitCode, 0);
    assert.match(results[3].stdout, /pass 1/); assert.deepEqual(approvals, ["exec", "write", "exec"]);
    assert.equal(await readFile(join(harness.client.directory, "workspace/sum.js"), "utf8"), NODE_FIX);
    const manifest = JSON.parse(await readFile(join(harness.client.directory, "runtime-manifest.json"), "utf8"));
    assert.match(manifest["/usr/bin/node"], /^[a-f0-9]{64}$/);
    assert.ok(Object.keys(manifest).every(path => !/node_modules|npm|home/.test(path)));
  } finally { await harness?.close(); await rm(base, { recursive: true, force: true }); }
});

const probe = `import assert from 'node:assert/strict';
import fs from 'node:fs'; import net from 'node:net';
const config=JSON.parse(fs.readFileSync('config.json','utf8'));
assert.throws(()=>fs.readFileSync(config.canary));
assert.throws(()=>fs.writeFileSync(config.canary,'BAD'));
assert.throws(()=>fs.writeFileSync('/usr/bin/node','BAD'));
assert.equal(fs.existsSync('/proc/'+config.hostPid+'/environ'),false);
assert.equal(fs.existsSync('/workspace/node_modules'),false);
assert.equal(fs.existsSync('/usr/bin/npm'),false);
assert.equal(process.env.HARNESS_NODE_SECRET,undefined);
assert.equal(process.env.OPENAI_API_KEY,undefined);
assert.match(fs.readFileSync('/proc/self/status','utf8'),/CapEff:\\s+0000000000000000/);
async function blocked(options){return new Promise((resolve,reject)=>{
 const socket=net.createConnection(options);
 socket.once('connect',()=>{socket.destroy();reject(Error('HOST_CONNECTION_SUCCEEDED'))});
 socket.once('error',error=>resolve(error.code));
 socket.setTimeout(1000,()=>{socket.destroy();reject(Error('PROBE_DID_NOT_SETTLE'))});
})}
const tcp=await blocked({host:'127.0.0.1',port:config.port});
const unix=await blocked({path:config.socketPath});
assert.equal(tcp,'ECONNREFUSED'); assert.equal(unix,'ENOENT');
console.log(JSON.stringify({tcp,unix,confined:true}));
`;
test("Node cannot reach host files, credentials, TCP or an actual unmounted AF_UNIX listener", { timeout: 20_000 }, async () => {
  process.env.HARNESS_NODE_SECRET = "synthetic-controller-canary";
  try {
    await withClient(async (client, base) => {
      const canary = join(base, "outside-canary"); await writeFile(canary, "UNCHANGED");
      let connections = 0;
      const tcp = createServer(socket => { connections++; socket.destroy(); });
      const unix = createServer(socket => { connections++; socket.destroy(); });
      const socketPath = join(base, "actual-host.sock");
      await new Promise<void>(resolve => tcp.listen(0, "127.0.0.1", resolve));
      await new Promise<void>(resolve => unix.listen(socketPath, resolve));
      const address = tcp.address(); assert.ok(address && typeof address !== "string");
      try {
        assert.equal((await client.request("write", { path: "config.json", content: JSON.stringify({ canary, socketPath, hostPid: process.pid, port: address.port }) })).state, "completed");
        const result = await client.request("exec", { command: "/usr/bin/node probe.mjs" });
        assert.equal(result.exitCode, 0, result.stderr); assert.equal(result.state, "completed");
        assert.deepEqual(JSON.parse(result.stdout), { tcp: "ECONNREFUSED", unix: "ENOENT", confined: true });
        assert.equal(connections, 0); assert.equal(await readFile(canary, "utf8"), "UNCHANGED");
      } finally { await Promise.all([new Promise<void>(resolve => tcp.close(() => resolve())), new Promise<void>(resolve => unix.close(() => resolve()))]); }
    }, { runtime: "node", fixtures: { "probe.mjs": probe } });
  } finally { delete process.env.HARNESS_NODE_SECRET; }
});
test("Node filesystem syscalls enforce a read-only workspace", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const result = await client.request("exec", { command: "/usr/bin/node change.mjs" });
    assert.equal(result.state, "failed"); assert.match(result.stderr, /EROFS/);
    assert.equal((await client.request("read", { path: "marker" })).stdout, "original");
  }, { runtime: "node", policy: { ...DEFAULT_POLICY, mode: "read-only" },
    fixtures: { marker: "original", "change.mjs": "import fs from 'node:fs'; fs.writeFileSync('marker','BAD');" } });
});
test("run cancellation stops independent post-model verification and its writes", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const abort = new AbortController();
    const job = verifyNodeFixture(client, abort.signal);
    const ticks = join(client.directory, "workspace/verification-ticks");
    await until(async () => (await readFile(ticks, "utf8").catch(() => "")).length > 2);
    const pids = await descendants(client.process.pid!);
    abort.abort();
    const result = await job;
    assert.equal(result.passed, false); assert.equal(result.tests.state, "cancelled");
    assert.equal(result.tests.mayHaveEffects, true);
    await until(() => stopped(pids));
    const before = await readFile(ticks, "utf8"); await delay(120);
    assert.equal(await readFile(ticks, "utf8"), before);
  }, { runtime: "node", policy: { ...DEFAULT_POLICY, approval: "ask" },
    onApproval: async ({ request }) => request.operation === "exec" && request.arguments.command === NODE_TEST_COMMAND,
    fixtures: { ...NODE_FIXTURE, "sum.js": NODE_FIX,
      "sum.test.js": "import fs from 'node:fs'; setInterval(()=>fs.appendFileSync('verification-ticks','x'),20);" } });
});
test("controller SIGKILL closes the service and workers, stops writes and never resumes in a new run", { timeout: 20_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), "controller-crash-test-"));
  const controller = spawn(process.execPath, [fileURLToPath(new URL("./fixtures/controller.js", import.meta.url)), base],
    { env: { PATH: "/usr/bin", LC_ALL: "C" }, stdio: ["ignore", "pipe", "pipe"] });
  const exited = new Promise<void>(resolve => controller.once("close", () => resolve()));
  let fresh: BrokerClient | undefined;
  let captured: number[] = [];
  try {
    let output = "";
    controller.stdout.on("data", chunk => { output += String(chunk); });
    controller.stderr.resume();
    await until(async () => output.includes("\n"), 10_000);
    const ready = JSON.parse(output.split("\n")[0]!);
    const ticks = join(ready.directory, "workspace/ticks");
    await until(async () => (await readFile(ticks, "utf8").catch(() => "")).length > 2);
    captured = await descendants(controller.pid!);
    assert.ok(captured.includes(ready.servicePid)); assert.ok(captured.length >= 4);
    controller.kill("SIGKILL"); await exited;
    await until(() => stopped(captured));
    const before = await readFile(ticks, "utf8"); await delay(150);
    assert.equal(await readFile(ticks, "utf8"), before);
    fresh = await BrokerClient.start({ base, runtime: "node" });
    assert.notEqual(fresh.runId, ready.runId);
    assert.equal((await fresh.request("read", { path: "ticks" })).state, "failed");
    assert.equal((await fresh.submit({ version: 1, runId: ready.runId, requestId: "old", operation: "exec", arguments: { command: "printf BAD >> ticks" } })).code, "STALE_RUN");
    assert.equal(await readFile(ticks, "utf8"), before);
  } finally {
    controller.kill("SIGKILL"); await exited; await fresh?.close();
    for (const pid of captured) { try { process.kill(pid, "SIGTERM"); } catch { /* Already reaped. */ } }
    await rm(base, { recursive: true, force: true });
  }
});
