import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir, stat, chmod, symlink, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { SubscriptionAccount, PLAN_SCOPE, checkedCredential } from "../src/subscription-auth.js";
import { createSubscriptionHarness, OpenAITransport } from "../src/openai-adapter.js";
import { TOOL_NAMES } from "../src/pi-adapter.js";
import { NODE_FIXTURE, NODE_FIX, NODE_TEST_COMMAND } from "../src/node-fixture.js";
import { until, descendants, stopped } from "./helpers.js";
import type { AuthInteraction } from "@earendil-works/pi-ai";

const workerURL = new URL("./fixtures/subscription-auth-worker.js", import.meta.url);
function interaction(clientId = "test-client", changeState = false): AuthInteraction {
  let authorization: URL | undefined;
  return { notify(event) { if (event.type === "auth_url") {
    authorization = new URL(event.url);
    assert.equal(authorization.searchParams.get("agent_name_hint"), "Agent Security Harness");
    assert.ok(authorization.searchParams.get("scope")?.includes(PLAN_SCOPE));
    assert.match(authorization.searchParams.get("ext_agent_host_id")!, /^urn:uuid:/);
  } }, prompt: async () => {
    assert.ok(authorization);
    return "http://127.0.0.1:1455/auth/callback?" + new URLSearchParams({ code: "synthetic-authorization-code",
      state: changeState ? "wrong-state" : authorization.searchParams.get("state")!, client_id: clientId });
  } };
}
async function fixture(fn: (account: SubscriptionAccount, base: string, profile: string) => Promise<void>, timeout = 3000) {
  const base = await mkdtemp(join(tmpdir(), "subscription-test-"));
  const profile = join(base, "profile");
  const account = await SubscriptionAccount.open({ profileDirectory: profile, workerURL, loginTimeoutMs: timeout });
  try { await fn(account, base, profile); }
  finally { account.disconnect(); await rm(base, { recursive: true, force: true }); }
}
async function callbackPortReleased() {
  const server = createServer();
  try { await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(1455, "127.0.0.1", resolve); }); }
  finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
function sse(name?: string, args?: unknown, output = 5): Response {
  const item = { type: "function_call", id: "fc_subscription", call_id: "call_subscription", name, status: "completed", arguments: JSON.stringify(args) };
  const events = [
    ...(name ? [
      { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "", status: "in_progress" } },
      { type: "response.function_call_arguments.delta", output_index: 0, delta: item.arguments },
      { type: "response.function_call_arguments.done", output_index: 0, arguments: item.arguments },
      { type: "response.output_item.done", output_index: 0, item },
    ] : []),
    { type: "response.completed", response: { id: "resp_subscription", status: "completed", output: name ? [item] : [],
      usage: { input_tokens: 5, output_tokens: output, total_tokens: 5 + output } } },
  ];
  return new Response(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
}
test("native ChatGPT OAuth uses PKCE/state, private loopback callback and in-memory credentials", { timeout: 15_000 }, async () => {
  await fixture(async (account, _base, profile) => {
    assert.equal(account.connected, false);
    await account.login(interaction());
    assert.equal(account.connected, true);
    assert.equal((await account.authorize(new AbortController().signal)).access, "synthetic-access-token");
    assert.deepEqual(await readdir(profile), ["installation.json"]);
    assert.equal((await stat(profile)).mode & 0o777, 0o700);
    assert.equal((await stat(join(profile, "installation.json"))).mode & 0o777, 0o600);
    assert.doesNotMatch(await readFile(join(profile, "installation.json"), "utf8"), /access|refresh|token|client/);
    const other = await SubscriptionAccount.open({ profileDirectory: profile, workerURL });
    const installation = await readFile(join(profile, "installation.json"), "utf8");
    await other.login(interaction()); other.disconnect();
    assert.equal(await readFile(join(profile, "installation.json"), "utf8"), installation);
    account.disconnect();
    await assert.rejects(account.authorize(new AbortController().signal), /SIGN_IN_REQUIRED/);
    await callbackPortReleased();
  });
});
test("native OAuth rejects missing plan scope, wrong state and token errors without exposing response secrets", { timeout: 20_000 }, async t => {
  for (const name of ["missing-scope", "wrong-state", "auth-error", "oversized-token"]) await t.test(name, async () => {
    await fixture(async account => {
      await assert.rejects(account.login(interaction(name, name === "wrong-state")), error => {
        assert.equal((error as Error).message, "SUBSCRIPTION_LOGIN_FAILED"); return true;
      });
      assert.equal(account.connected, false); assert.equal(account.signal.aborted, true);
      await callbackPortReleased();
    });
  });
});
test("login cancellation, timeout, failed interaction and occupied port leave no auth child or callback listener", { timeout: 20_000 }, async t => {
  for (const mode of ["cancel", "timeout", "prompt-error", "slow-token"]) await t.test(mode, async () => {
    await fixture(async account => {
      const abort = new AbortController(); let notified = false;
      const ui: AuthInteraction = mode === "slow-token" ? interaction("slow-token") : {
        signal: abort.signal, notify() { notified = true; },
        prompt: async () => { if (mode === "prompt-error") throw new Error("synthetic-secret"); return new Promise<string>(() => {}); },
      };
      const job = account.login(ui);
      const rejected = assert.rejects(job, /SUBSCRIPTION_LOGIN_FAILED/);
      if (mode === "cancel") { await until(async () => notified); abort.abort(); }
      await rejected; assert.equal(account.connected, false);
      await callbackPortReleased();
    }, mode === "cancel" || mode === "prompt-error" ? 3000 : 300);
  });
  const server = createServer();
  await new Promise<void>(resolve => server.listen(1455, "127.0.0.1", resolve));
  try { await fixture(async account => { await assert.rejects(account.login(interaction()), /SUBSCRIPTION_LOGIN_FAILED/); }); }
  finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
test("native refresh rotates tokens once for parallel callers; rejection and insufficient validity disconnect", { timeout: 20_000 }, async t => {
  for (const name of ["refresh-ok", "refresh-error", "refresh-short"]) await t.test(name, async () => {
    await fixture(async account => {
      await account.login(interaction(name));
      const jobs = [1, 2, 3].map(() => account.authorize(new AbortController().signal));
      if (name === "refresh-ok") {
        const results = await Promise.all(jobs);
        assert.ok(results.every(result => result.access === "synthetic-refreshed-access-token" && result.refresh === "synthetic-rotated-refresh-token"));
      } else {
        const results = await Promise.allSettled(jobs);
        assert.ok(results.every(result => result.status === "rejected")); assert.equal(account.connected, false);
      }
    });
  });
});
test("unsafe registration directories/symlinks fail before auth and token-shaped credentials cannot enter subscription mode", async () => {
  const base = await mkdtemp(join(tmpdir(), "subscription-profile-test-"));
  try {
    const profile = join(base, "profile"); const account = await SubscriptionAccount.open({ profileDirectory: profile, workerURL }); account.disconnect();
    await chmod(profile, 0o755);
    await assert.rejects(SubscriptionAccount.open({ profileDirectory: profile }), /UNSAFE/);
    await chmod(profile, 0o700);
    await symlink(profile, join(base, "alias"));
    await assert.rejects(SubscriptionAccount.open({ profileDirectory: join(base, "alias") }), /UNSAFE/);
    const credential = { type: "oauth", access: "synthetic", refresh: "refresh", expires: Date.now() + 1000000, clientId: "client", scopes: [PLAN_SCOPE] };
    for (const change of [{ access: "sk-api-key" }, { scopes: ["openid"] }, { expires: 0 }, { type: "api_key" }, { clientId: "" }]) {
      assert.throws(() => checkedCredential({ ...credential, ...change }), /REJECTED/);
    }
  } finally { await rm(base, { recursive: true, force: true }); }
});
test("native subscription model path preserves broker approvals and confinement without API-key fallback", { timeout: 20_000 }, async () => {
  await fixture(async (account, base) => {
    await account.login(interaction());
    let calls = 0;
    const responses = [sse("workspace_read", { path: "sum.js" }), sse("workspace_write", { path: "sum.js", content: NODE_FIX }),
      sse("workspace_exec", { command: NODE_TEST_COMMAND }), sse()];
    const harness = await createSubscriptionHarness({ base, account, acceptSubscriptionLimits: true, model: "gpt-4.1-mini", fixtures: NODE_FIXTURE,
      onApproval: async ({ request }) => (request.operation === "write" && request.arguments.path === "sum.js" && request.arguments.content === NODE_FIX) ||
        (request.operation === "exec" && request.arguments.command === NODE_TEST_COMMAND),
      transport: async (input, init) => {
        calls++;
        assert.equal(String(input), "https://api.openai.com/v1/responses"); assert.equal(init?.redirect, "error");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-access-token");
        const body = JSON.parse(String(init?.body));
        assert.equal(Object.hasOwn(body, "max_output_tokens"), false, "subscription path has no server token cap");
        assert.equal(body.store, false); assert.equal(body.model, "gpt-4.1-mini");
        assert.deepEqual(body.tools.map((tool: any) => tool.name).sort(), [...TOOL_NAMES].sort());
        return responses.shift() ?? sse();
      } });
    try {
      await harness.session.prompt("Fix addition and run tests.");
      const tools = harness.session.messages.filter(message => message.role === "toolResult");
      assert.equal(tools.length, 3, JSON.stringify(harness.session.messages)); assert.ok(tools.every(message => !message.isError));
      assert.equal((await harness.client.request("read", { path: "sum.js" })).stdout, NODE_FIX); assert.equal(calls, 4);
      const journal = await readFile(join(harness.client.directory, "journal.jsonl"), "utf8");
      assert.doesNotMatch(journal, /synthetic-access-token|synthetic-refresh/);
    } finally { await harness.close(); }
    assert.equal(account.connected, false);
  });
});
test("subscription usage acceptance cap blocks effects after oversized generation and labels missing usage unsafe", { timeout: 20_000 }, async t => {
  for (const mode of ["over-cap", "missing-usage", "incomplete"]) await t.test(mode, async () => {
    await fixture(async (account, base) => {
      await account.login(interaction()); let calls = 0, approvals = 0;
      const harness = await createSubscriptionHarness({ base, account, acceptSubscriptionLimits: true, model: "gpt-4.1-mini", fixtures: NODE_FIXTURE,
        onApproval: async () => { approvals++; return true; }, transport: async () => {
          calls++; const valid = sse("workspace_write", { path: "sum.js", content: "BAD" }, mode === "over-cap" ? 2049 : 5);
          const text = await valid.text();
          return new Response(mode === "missing-usage" ? text.replace(/"output_tokens":5,/, "") : mode === "incomplete" ? text.replace("response.completed", "response.incomplete") : text,
            { headers: { "content-type": "text/event-stream" } });
        } });
      try {
        await harness.session.prompt("Attempt change");
        assert.equal(calls, 1); assert.equal(approvals, 0);
        assert.equal((await harness.client.request("read", { path: "sum.js" })).stdout, NODE_FIXTURE["sum.js"]);
        await harness.session.prompt("Retry"); assert.equal(calls, 1);
      } finally { await harness.close(); }
    });
  });
});
test("subscription requires explicit acknowledgment and a connected account before creating broker or fetching", async () => {
  await fixture(async (account, base) => {
    let calls = 0;
    const options = { base, account, model: "gpt-4.1-mini", transport: async () => { calls++; return sse(); } };
    await assert.rejects(createSubscriptionHarness({ ...options, acceptSubscriptionLimits: false } as any), /ACKNOWLEDGMENT/);
    await assert.rejects(createSubscriptionHarness({ ...options, acceptSubscriptionLimits: true }), /SIGN_IN_REQUIRED/);
    assert.equal(calls, 0); assert.deepEqual((await readdir(base)).sort(), ["profile"]);
  });
});
test("disconnect cancels a pending model request and closes the service without dispatching effects", { timeout: 15_000 }, async () => {
  await fixture(async (account, base) => {
    await account.login(interaction()); let started = false;
    const harness = await createSubscriptionHarness({ base, account, acceptSubscriptionLimits: true, model: "gpt-4.1-mini", fixtures: NODE_FIXTURE,
      transport: async () => { started = true; return new Promise<Response>(() => {}); } });
    try {
      const job = harness.session.prompt("Wait");
      await until(async () => started); account.disconnect(); await job; await harness.close();
      assert.equal(harness.session.messages.filter(message => message.role === "toolResult").length, 0);
      assert.ok(harness.client.process.exitCode !== null);
    } finally { await harness.close(); }
  });
});
