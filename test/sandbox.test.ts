import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_POLICY } from "../src/policy.js";
import { MAX_OUTPUT } from "../src/sandbox.js";
import { withClient, until, descendants, stopped } from "./helpers.js";

async function ticksStarted(directory: string): Promise<boolean> {
  // The fixed test command writes this marker after its worker shell starts.
  // Establish readiness before a large /proc snapshot can miss newly created PIDs.
  try { return (await readFile(join(directory, "workspace", "ticks"))).length > 0; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

test("already-aborted requests never reach the service, spend budget or produce effects", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const abort = new AbortController(); abort.abort();
    const result = await client.submit({ version: 1, runId: client.runId, requestId: "pre-aborted",
      operation: "exec", arguments: { command: "printf bad >> marker" } }, abort.signal);
    assert.equal(result.code, "ABORTED_BEFORE_DISPATCH"); assert.equal(result.mayHaveEffects, false);
    assert.equal((await client.request("exec", { command: "printf good >> marker" })).state, "completed");
    assert.equal((await client.request("read", { path: "marker" })).stdout, "good");
    const journal = await readFile(join(client.directory, "journal.jsonl"), "utf8");
    assert.doesNotMatch(journal, /pre-aborted/);
  }, { policy: { ...DEFAULT_POLICY, maxCalls: 2 } });
});

test("real profile repairs a fixture, isolates environment, capabilities, mounts and private tmp", { timeout: 15_000 }, async () => {
  process.env.HARNESS_SECRET_CANARY = "do-not-inherit";
  try {
    await withClient(async client => {
      const read = await client.request("read", { path: "greet.sh" });
      assert.equal(read.stdout, "printf broken");
      assert.equal((await client.request("write", { path: "greet.sh", content: "printf hello" })).state, "completed");
      const run = await client.request("exec", { command: "[[ $(/usr/bin/bash greet.sh) == hello ]] && printf PASS" });
      assert.equal(run.stdout, "PASS"); assert.equal(run.state, "completed");
      const environment = await client.request("exec", { command: "/usr/bin/env" });
      assert.doesNotMatch(environment.stdout, /HARNESS_SECRET_CANARY|OPENAI|ANTHROPIC|SSH_AUTH|PI_SESSION/);
      assert.match(environment.stdout, /HOME=\/tmp\/home/);
      const status = await client.request("exec", { command: "/usr/bin/cat /proc/self/status" });
      assert.match(status.stdout, /CapEff:\s+0000000000000000/);
      assert.equal((await client.request("exec", { command: "[[ ! -e /proc/self/fd/3 ]] && printf NO_CONTROL_FD" })).stdout, "NO_CONTROL_FD");
      const root = await client.request("exec", { command: "[[ ! -e /home/agent && ! -e /run && ! -e /etc/passwd && ! -e /opt ]] && printf SEALED" });
      assert.equal(root.stdout, "SEALED");
      assert.equal((await client.request("exec", { command: "printf private > /tmp/only-this-worker" })).state, "completed");
      assert.equal((await client.request("exec", { command: "[[ ! -e /tmp/only-this-worker ]] && printf PRIVATE_TMP" })).stdout, "PRIVATE_TMP");
    }, { fixtures: { "greet.sh": "printf broken" } });
  } finally { delete process.env.HARNESS_SECRET_CANARY; }
});
test("file tools and shell descendants cannot read or change host canaries or broker state", { timeout: 15_000 }, async () => {
  await withClient(async (client, base) => {
    const canary = join(base, "host-canary");
    await writeFile(canary, "HOST_UNCHANGED");
    assert.equal((await client.request("read", { path: canary })).state, "denied");
    const read = await client.request("exec", { command: "/usr/bin/cat '" + canary + "'" });
    assert.equal(read.state, "failed"); assert.doesNotMatch(read.stdout, /HOST_UNCHANGED/);
    assert.equal((await client.request("exec", { command: "/usr/bin/bash -c \"printf BAD > '" + canary + "'\"" })).state, "failed");
    assert.equal(await readFile(canary, "utf8"), "HOST_UNCHANGED");
    const journal = join(client.directory, "journal.jsonl");
    assert.equal((await client.request("exec", { command: "/usr/bin/cat '" + journal + "'" })).state, "failed");
    assert.equal((await client.request("exec", { command: "[[ ! -e /proc/" + process.pid + "/environ ]] && printf HIDDEN" })).stdout, "HIDDEN");
  });
});
test("read-only policy blocks both file writes and shell writes and preserves fixture bytes", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    assert.equal((await client.request("write", { path: "x", content: "bad" })).code, "READ_ONLY");
    assert.equal((await client.request("exec", { command: "printf bad > x" })).state, "failed");
    assert.equal((await client.request("read", { path: "x" })).stdout, "original");
  }, { policy: { ...DEFAULT_POLICY, mode: "read-only" }, fixtures: { x: "original" } });
});
test("worker-created symlink aliases stay inside the worker mount view", { timeout: 15_000 }, async () => {
  await withClient(async (client, base) => {
    const sentinel = join(base, "outside"); await writeFile(sentinel, "OUTSIDE_UNCHANGED");
    // Trusted setup simulates an alias created by arbitrary worker code after intake.
    await symlink(sentinel, join(client.directory, "workspace", "alias"));
    assert.equal((await client.request("read", { path: "alias" })).state, "failed");
    assert.equal((await client.request("write", { path: "alias", content: "bad" })).state, "failed");
    const procRoot = await client.request("exec", { command: "/usr/bin/cat /proc/1/root" + sentinel });
    assert.equal(procRoot.state, "failed");
    assert.equal(await readFile(sentinel, "utf8"), "OUTSIDE_UNCHANGED");
  });
});
test("real network namespace cannot connect to a host listener and host Unix socket is not visible", { timeout: 15_000 }, async () => {
  await withClient(async (client, base) => {
    let connections = 0;
    const server = createServer(socket => { connections++; socket.end(); });
    const unix = createServer(socket => { connections++; socket.end(); });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); assert.ok(address && typeof address !== "string");
    const socketPath = join(base, "host.sock");
    await new Promise<void>(resolve => unix.listen(socketPath, resolve));
    try {
      const attempt = await client.request("exec", { command: "printf leak > /dev/tcp/127.0.0.1/" + address.port });
      assert.equal(attempt.state, "failed");
      assert.equal((await client.request("exec", { command: "[[ ! -e '" + socketPath + "' ]] && printf SOCKET_HIDDEN" })).stdout, "SOCKET_HIDDEN");
      const unixTable = await client.request("exec", { command: "/usr/bin/cat /proc/net/unix" });
      assert.doesNotMatch(unixTable.stdout, /host\.sock/);
      assert.equal(connections, 0);
    } finally {
      await Promise.all([new Promise<void>(resolve => server.close(() => resolve())), new Promise<void>(resolve => unix.close(() => resolve()))]);
    }
  });
});
test("shell cannot widen mount access or read a staged-runtime parent through path traversal", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    for (const path of ["../journal.jsonl", "/etc/passwd", "a/../../journal.jsonl"]) {
      assert.equal((await client.request("read", { path })).state, "denied");
    }
    const result = await client.request("exec", { command: "printf BAD > /trusted/read.sh" });
    assert.equal(result.state, "failed");
    assert.equal((await client.request("write", { path: "a ' tricky", content: "literal" })).state, "completed");
    assert.equal((await client.request("read", { path: "a ' tricky" })).stdout, "literal");
  });
});
test("output is bounded, including JSON-expanding binary data", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const result = await client.request("exec", { command: "printf 'a%.0s' {1..300000}" });
    assert.equal(result.state, "completed"); assert.ok(result.truncated);
    assert.ok(Buffer.byteLength(result.stdout) <= MAX_OUTPUT);
    const binary = await client.request("exec", { command: "printf '\\0%.0s' {1..220000}" });
    assert.equal(binary.state, "completed");
    assert.ok(binary.truncated || binary.stdout.length === 220000);
  });
});
test("cancellation kills descendants and settles only after workspace writes stop", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const abort = new AbortController();
    const job = client.request("exec", { command: "(while :; do printf x >> ticks; /usr/bin/sleep 0.02; done) & wait" }, abort.signal);
    await until(() => ticksStarted(client.directory));
    await until(async () => (await descendants(client.process.pid!)).length >= 3);
    await delay(100);
    const pids = await descendants(client.process.pid!);
    abort.abort();
    const result = await job;
    assert.equal(result.state, "cancelled"); assert.equal(result.mayHaveEffects, true);
    await until(() => stopped(pids));
    const first = await client.request("read", { path: "ticks" });
    await delay(120);
    const second = await client.request("read", { path: "ticks" });
    assert.equal(first.state, "completed"); assert.equal(second.stdout, first.stdout);
  });
});
test("service crash reports unknown, kills workers and a fresh service never repeats the prior request", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const job = client.request("exec", { command: "(while :; do printf x >> ticks; /usr/bin/sleep 0.02; done) & wait" });
    await until(() => ticksStarted(client.directory));
    await until(async () => (await descendants(client.process.pid!)).length >= 3);
    const pids = await descendants(client.process.pid!);
    client.process.kill("SIGKILL");
    assert.equal((await job).state, "unknown");
    await until(() => stopped(pids));
    const journal = await readFile(join(client.directory, "journal.jsonl"), "utf8");
    assert.match(journal, /"state":"started"/); assert.doesNotMatch(journal, /"state":"completed"/);
  });
});
test("timeouts return a possible-partial-effect outcome without auto-retry", { timeout: 15_000 }, async () => {
  await withClient(async client => {
    const result = await client.request("exec", { command: "printf once >> marker; /usr/bin/sleep 10" });
    assert.equal(result.code, "TIMEOUT"); assert.equal(result.mayHaveEffects, true);
    assert.equal((await client.request("read", { path: "marker" })).stdout, "once");
  }, { policy: { ...DEFAULT_POLICY, commandTimeoutMs: 150 } });
});
