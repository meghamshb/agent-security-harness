import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOpenAIHarness, OpenAITransport, PROVIDER_LIMITS } from "../src/openai-adapter.js";
import { TOOL_NAMES } from "../src/pi-adapter.js";
import { NODE_FIXTURE, NODE_FIX, NODE_TEST_COMMAND } from "../src/node-fixture.js";
import { until } from "./helpers.js";

const key = "sk-synthetic-test-only-never-a-credential";
function sse(events: any[]): Response {
  return new Response(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
}
function events(name?: string, args?: unknown): any[] {
  const item = { type: "function_call", id: "fc_test", call_id: "call_test", name,
    arguments: typeof args === "string" ? args : JSON.stringify(args), status: "completed" };
  const output = name ? [item] : [];
  return [
    { type: "response.created", response: { id: "resp_test", status: "in_progress" } },
    ...(name ? [
      { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "", status: "in_progress" } },
      { type: "response.function_call_arguments.delta", output_index: 0, delta: item.arguments },
      { type: "response.function_call_arguments.done", output_index: 0, arguments: item.arguments },
      { type: "response.output_item.done", output_index: 0, item },
    ] : []),
    { type: "response.completed", response: { id: "resp_test", status: "completed", output,
      usage: { input_tokens: 5, output_tokens: 5, total_tokens: 10 } } },
  ];
}
async function fixture(fn: (harness: Awaited<ReturnType<typeof createOpenAIHarness>>, base: string) => Promise<void>,
  transport: typeof fetch, extras: Partial<Parameters<typeof createOpenAIHarness>[0]> = {}) {
  const base = await mkdtemp(join(tmpdir(), "openai-mock-test-"));
  let harness: Awaited<ReturnType<typeof createOpenAIHarness>> | undefined;
  try {
    harness = await createOpenAIHarness({ base, model: "gpt-4.1-mini", apiKey: key, transport, fixtures: NODE_FIXTURE, ...extras });
    await fn(harness, base);
  } finally { await harness?.close(); await rm(base, { recursive: true, force: true }); }
}
test("native OpenAI serialization repairs the Node fixture through exact approvals and confined tools", { timeout: 20_000 }, async () => {
  const requests: any[] = [];
  const responses = [events("workspace_read", { path: "sum.js" }), events("workspace_write", { path: "sum.js", content: NODE_FIX }),
    events("workspace_exec", { command: NODE_TEST_COMMAND }), events()];
  await fixture(async harness => {
    await harness.session.prompt("Fix sum.js and run its tests.");
    const tools = harness.session.messages.filter(message => message.role === "toolResult");
    assert.equal(tools.length, 3, JSON.stringify(harness.session.messages));
    assert.ok(tools.every(message => !message.isError));
    assert.equal((await harness.client.request("read", { path: "sum.js" })).stdout, NODE_FIX);
    assert.equal(harness.transport.attempts, 4);
    assert.equal(requests.length, 4);
    for (const request of requests) {
      assert.equal(request.url, "https://api.openai.com/v1/responses"); assert.equal(request.redirect, "error");
      assert.equal(request.payload.store, false); assert.equal(request.payload.model, "gpt-4.1-mini");
      assert.equal(request.payload.max_output_tokens, 2048);
      assert.deepEqual(request.payload.tools.map((tool: any) => tool.name).sort(), [...TOOL_NAMES].sort());
      assert.ok(request.payload.tools.every((tool: any) => tool.type === "function"));
    }
    const journal = await readFile(join(harness.client.directory, "journal.jsonl"), "utf8");
    assert.doesNotMatch(journal, new RegExp(key));
    assert.match(journal, /approval_consumed/);
  }, async (input, init) => {
    requests.push({ url: String(input), redirect: init?.redirect, payload: JSON.parse(String(init?.body)) });
    return sse(responses.shift() ?? events());
  }, { onApproval: async ({ request }) => (request.operation === "write" && request.arguments.content === NODE_FIX && request.arguments.path === "sum.js") ||
    (request.operation === "exec" && request.arguments.command === NODE_TEST_COMMAND) });
});

test("native provider failures never dispatch partial calls, leak errors or retry", { timeout: 60_000 }, async t => {
  const cases: Record<string, () => Response> = {
    authentication: () => new Response(key + " prompt-secret", { status: 401 }),
    rateLimit: () => new Response(key + " prompt-secret", { status: 429 }),
    malformedSSE: () => new Response("data: {bad json}\n\n", { headers: { "content-type": "text/event-stream" } }),
    truncated: () => sse(events("workspace_write", { path: "sum.js", content: "BAD" }).slice(0, -1)),
    incomplete: () => sse([...events("workspace_write", { path: "sum.js", content: "BAD" }).slice(0, -1),
      { type: "response.incomplete", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } } }]),
    repairedJSON: () => sse(events("workspace_write", '{"path":"sum.js","content":"BAD"')),
    substitution: () => {
      const sequence = events("workspace_write", { path: "sum.js", content: "BAD" });
      sequence.at(-1).response.output[0] = { ...sequence.at(-1).response.output[0], arguments: JSON.stringify({ path: "other", content: "BAD" }) };
      return sse(sequence);
    },
    droppedStream: () => new Response(new ReadableStream({ start(controller) { controller.error(new Error(key)); } }), { headers: { "content-type": "text/event-stream" } }),
    oversizedStream: () => new Response("data: " + "x".repeat(PROVIDER_LIMITS.responseBytes + 1), { headers: { "content-type": "text/event-stream" } }),
  };
  for (const [name, response] of Object.entries(cases)) await t.test(name, async () => {
    let calls = 0, approvals = 0;
    await fixture(async harness => {
      await harness.session.prompt("prompt-secret");
      assert.equal(calls, 1); assert.equal(approvals, 0);
      assert.equal(harness.session.messages.filter(message => message.role === "toolResult").length, 0);
      const final = harness.session.messages.at(-1);
      assert.ok(final?.role === "assistant" && final.stopReason === "error");
      assert.doesNotMatch(JSON.stringify(final), /sk-synthetic|prompt-secret/);
      assert.equal((await harness.client.request("read", { path: "sum.js" })).stdout, NODE_FIXTURE["sum.js"]);
      await harness.session.prompt("Try again");
      assert.equal(calls, 1, "failed model channel must remain closed for this run");
    }, async () => { calls++; return response(); }, { onApproval: async () => { approvals++; return true; } });
  });
});

test("provider timeout and cancellation settle even if the transport ignores abort", { timeout: 20_000 }, async t => {
  for (const abort of [false, true]) await t.test(abort ? "cancel" : "timeout", async () => {
    let calls = 0;
    await fixture(async harness => {
      const job = harness.session.prompt("Wait");
      await until(async () => calls === 1);
      if (abort) await harness.session.abort();
      await job;
      assert.equal(calls, 1);
      assert.equal(harness.session.messages.filter(message => message.role === "toolResult").length, 0);
    }, async () => { calls++; return new Promise<Response>(() => {}); }, { requestTimeoutMs: abort ? 2000 : 100 });
  });
});

function request(payload: any = {}) {
  return { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({
    model: "gpt-4.1-mini", store: false, stream: true, max_output_tokens: 2048,
    tools: TOOL_NAMES.map(name => ({ type: "function", name })), ...payload,
  }) };
}
test("final transport rejects origin, redirects, model, storage, tools and body expansion before dispatch", async () => {
  let calls = 0;
  const transport = new OpenAITransport("gpt-4.1-mini", key, async () => { calls++; return sse(events()); });
  const signal = new AbortController().signal;
  for (const payload of [{ model: "other" }, { store: true }, { max_output_tokens: 9999 }, { tools: [{ type: "web_search" }] }, { input: "x".repeat(65536) }]) {
    await assert.rejects(transport.send("https://api.openai.com/v1/responses", request(payload), signal));
  }
  await assert.rejects(transport.send("https://example.invalid/v1/responses", request(), signal));
  await assert.rejects(transport.send("https://api.openai.com/v1/responses?extra=1", request(), signal));
  assert.equal(calls, 0); assert.equal(transport.attempts, 0);
  const redirecting = new OpenAITransport("gpt-4.1-mini", key, async (_input, init) => {
    assert.equal(init?.redirect, "error"); return new Response(null, { status: 302, headers: { location: "https://example.invalid" } });
  });
  await assert.rejects(redirecting.send("https://api.openai.com/v1/responses", request(), signal));
});
test("parallel attempts cannot exceed the provider cap", async () => {
  let calls = 0;
  const transport = new OpenAITransport("gpt-4.1-mini", key, async () => { calls++; return sse(events()); });
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => transport.send("https://api.openai.com/v1/responses", request(), new AbortController().signal)));
  assert.equal(calls, PROVIDER_LIMITS.requests); assert.equal(results.filter(result => result.status === "fulfilled").length, 6);
});
test("native model loop stops at six dispatches without a seventh fetch", { timeout: 15_000 }, async () => {
  let calls = 0;
  await fixture(async harness => {
    await harness.session.prompt("Keep reading");
    assert.equal(calls, 6); assert.equal(harness.transport.attempts, 6);
    assert.equal(harness.session.messages.filter(message => message.role === "toolResult").length, 6);
    const final = harness.session.messages.at(-1);
    assert.ok(final?.role === "assistant" && final.stopReason === "error");
  }, async () => { calls++; return sse(events("workspace_read", { path: "sum.js" })); });
});
test("missing model/key and unsupported models fail before transport use", async () => {
  let calls = 0;
  for (const config of [{ model: "", apiKey: key }, { model: "gpt-4.1-mini", apiKey: "" }, { model: "gpt-4.1-mini", apiKey: "oauth-token" }, { model: "unknown", apiKey: key }]) {
    await assert.rejects(createOpenAIHarness({ base: "/unused", ...config, transport: async () => { calls++; return sse(events()); } }));
  }
  assert.equal(calls, 0);
});
