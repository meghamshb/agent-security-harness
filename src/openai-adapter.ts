// Native Pi provider, with final transport validation and no partial tool dispatch.
import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import { createAssistantMessageEventStream, fauxAssistantMessage, InMemoryCredentialStore, type ToolCall } from "@earendil-works/pi-ai";
import type { SubscriptionAccount } from "./subscription-auth.js";
import { composeHarness, modelRuntime, assertInventory, TOOL_NAMES } from "./pi-adapter.js";
import { ReadArgs, WriteArgs, ExecArgs } from "./protocol.js";
import type { ClientOptions } from "./client.js";
import { RESEARCH_TOOL_SCHEMAS } from "./research-tools.js";

const ENDPOINT = "https://api.openai.com/v1/responses";
export const PROVIDER_LIMITS = Object.freeze({ requests: 6, outputTokens: 2048, bodyBytes: 65536, responseBytes: 2 * 1024 * 1024 });
const schemas = { workspace_read: ReadArgs, workspace_write: WriteArgs, workspace_exec: ExecArgs };
export type ProviderToolProfile = "coding" | "research-plan" | "research-act";
function profileSchemas(profile: ProviderToolProfile): Record<string, object> {
  if (profile === "coding") return schemas;
  if (profile === "research-plan") return {};
  if (profile === "research-act") return RESEARCH_TOOL_SCHEMAS;
  throw new Error("UNKNOWN_PROVIDER_TOOL_PROFILE");
}
function fail(): never { throw new Error("PROVIDER_RESPONSE_REJECTED"); }
async function abortable<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  let detach = () => {};
  try {
    return await Promise.race([task, new Promise<never>((_, reject) => {
      const abort = () => reject(new Error("PROVIDER_ABORTED"));
      signal.addEventListener("abort", abort, { once: true });
      detach = () => signal.removeEventListener("abort", abort);
      if (signal.aborted) abort();
    })]);
  } finally { detach(); }
}
function call(item: any, allowed: Record<string, object>): ToolCall {
  if (item.type !== "function_call" || item.status !== "completed" || typeof item.id !== "string" ||
      typeof item.call_id !== "string" || !Object.hasOwn(allowed, item.name) || typeof item.arguments !== "string") fail();
  let args: unknown;
  try { args = JSON.parse(item.arguments); } catch { fail(); }
  if (!Value.Check(allowed[item.name]!, args)) fail();
  return { type: "toolCall", name: item.name, id: `${item.call_id}|${item.id}`, arguments: args as ToolCall["arguments"] };
}
export function validateEvents(source: string, reportedOutputLimit?: number, profile: ProviderToolProfile = "coding"): ToolCall[] {
  const allowed = profileSchemas(profile);
  // Buffer a complete, bounded SSE response before the SDK sees any event.
  let terminal: any;
  for (const block of source.replace(/\r\n/g, "\n").split("\n\n")) {
    const data = block.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
    if (!data || data === "[DONE]") continue;
    if (terminal) fail();
    let event: any;
    try { event = JSON.parse(data); } catch { fail(); }
    if (!event || typeof event.type !== "string" || ["error", "response.failed", "response.incomplete"].includes(event.type)) fail();
    if (event.type === "response.function_call_arguments.done") {
      try { JSON.parse(event.arguments); } catch { fail(); }
    }
    if (event.type === "response.completed") terminal = event.response;
  }
  if (!terminal || terminal.status !== "completed" || !Array.isArray(terminal.output) || terminal.error || terminal.incomplete_details) fail();
  if (reportedOutputLimit !== undefined && (!Number.isSafeInteger(terminal.usage?.output_tokens) ||
      terminal.usage.output_tokens < 0 || terminal.usage.output_tokens > reportedOutputLimit)) fail();
  const calls = terminal.output.filter((item: any) => item.type === "function_call").map((item: any) => call(item, allowed));
  if (new Set(calls.map((item: ToolCall) => item.id)).size !== calls.length) fail();
  if (terminal.output.some((item: any) => !["function_call", "message", "reasoning"].includes(item.type))) fail();
  return calls;
}

export class OpenAITransport {
  attempts = 0;
  constructor(readonly model: string, private readonly key: string | (() => string), private readonly transport: typeof fetch,
    private readonly maxRequests: number = PROVIDER_LIMITS.requests, private readonly authentication: "api-key" | "subscription" = "api-key") {
    if (!Number.isSafeInteger(maxRequests) || maxRequests < 1 || maxRequests > PROVIDER_LIMITS.requests) throw new Error("INVALID_PROVIDER_LIMIT");
  }
  async send(input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1], signal: AbortSignal, profile: ProviderToolProfile = "coding"): Promise<{ response: Response; calls: ToolCall[] }> {
    const allowed = profileSchemas(profile);
    const request = new Request(input, init);
    if (request.url !== ENDPOINT || request.method !== "POST") throw new Error("PROVIDER_REQUEST_REJECTED");
    const body = await request.text();
    if (Buffer.byteLength(body) > PROVIDER_LIMITS.bodyBytes) throw new Error("PROVIDER_BODY_LIMIT");
    let payload: any;
    try { payload = JSON.parse(body); } catch { throw new Error("PROVIDER_REQUEST_REJECTED"); }
    const declared = Object.hasOwn(payload, "tools") ? payload.tools : [];
    if (payload.model !== this.model || payload.store !== false || payload.stream !== true ||
        (this.authentication === "api-key" ? payload.max_output_tokens !== PROVIDER_LIMITS.outputTokens : Object.hasOwn(payload, "max_output_tokens")) || !Array.isArray(declared) ||
        declared.length !== Object.keys(allowed).length || declared.some((tool: any) => tool.type !== "function") ||
        !isDeepStrictEqual(declared.map((tool: any) => tool.name).sort(), Object.keys(allowed).sort()) ||
        (profile !== "coding" && declared.some((tool: any) => !isDeepStrictEqual(tool.parameters, allowed[tool.name]))) ||
        request.headers.get("authorization") !== `Bearer ${typeof this.key === "function" ? this.key() : this.key}`) throw new Error("PROVIDER_REQUEST_REJECTED");
    if (signal.aborted) throw new Error("PROVIDER_ABORTED");
    // No await between the counter check and reservation, including parallel requests.
    if (this.attempts >= this.maxRequests) throw new Error("PROVIDER_REQUEST_LIMIT");
    this.attempts++;
    const pendingResponse = this.transport(request.url, { method: "POST", headers: request.headers, body, redirect: "error", signal });
    void pendingResponse.then(response => { if (signal.aborted) void response.body?.cancel().catch(() => {}); }, () => {});
    const response = await abortable(pendingResponse, signal);
    if (signal.aborted) { void response.body?.cancel().catch(() => {}); throw new Error("PROVIDER_ABORTED"); }
    if (!response.ok) { void response.body?.cancel().catch(() => {}); throw new Error("PROVIDER_HTTP_FAILURE"); }
    if (!response.headers.get("content-type")?.startsWith("text/event-stream")) { void response.body?.cancel().catch(() => {}); fail(); }
    const reader = response.body?.getReader();
    if (!reader) fail();
    const chunks: Uint8Array[] = [];
    let size = 0;
    const cancelReader = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancelReader, { once: true });
    if (signal.aborted) cancelReader();
    try {
      for (;;) {
        const next = await abortable(reader.read(), signal);
        if (next.done) break;
        size += next.value.byteLength;
        if (size > PROVIDER_LIMITS.responseBytes || signal.aborted) fail();
        chunks.push(next.value);
      }
    } finally { signal.removeEventListener("abort", cancelReader); cancelReader(); reader.releaseLock(); }
    let source: string;
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)); } catch { fail(); }
    const calls = validateEvents(source, this.authentication === "subscription" ? PROVIDER_LIMITS.outputTokens : undefined, profile);
    return { response: new Response(source, { headers: { "content-type": "text/event-stream" } }), calls };
  }
}

export interface ProviderOptions extends ClientOptions {
  model: string;
  /** Offline test hook. The CLI never accepts endpoints or transports. */
  transport?: typeof fetch;
  maxRequests?: number;
  requestTimeoutMs?: number;
}
export interface OpenAIOptions extends ProviderOptions { apiKey: string; }
export interface SubscriptionHarnessOptions extends ProviderOptions {
  account: SubscriptionAccount;
  /** Acknowledges the absence of a server-enforced output-token cap. Not an action approval. */
  acceptSubscriptionLimits: true;
}
export async function createOpenAIHarness(options: OpenAIOptions) {
  if (!options.apiKey?.startsWith("sk-") || /\s/.test(options.apiKey)) throw new Error("OPENAI_API_KEY_REQUIRED_API_KEY_MODE_ONLY");
  const key = options.apiKey;
  return createProviderHarness(options, { kind: "api-key", authorize: async () => key, close: async () => {} });
}
export async function createSubscriptionHarness(options: SubscriptionHarnessOptions) {
  if (options.acceptSubscriptionLimits !== true) throw new Error("SUBSCRIPTION_LIMIT_ACKNOWLEDGMENT_REQUIRED");
  if (!options.account.connected) throw new Error("SUBSCRIPTION_SIGN_IN_REQUIRED");
  const credentials = new InMemoryCredentialStore();
  return createProviderHarness(options, { kind: "subscription", credentials, signal: options.account.signal,
    authorize: async signal => {
      const credential = await options.account.authorize(signal);
      await credentials.modify("openai", async () => credential, { signal });
      return credential.access;
    }, close: async () => { await options.account.close(); await credentials.delete("openai"); } });
}
async function createProviderHarness(options: ProviderOptions, authentication: {
  kind: "api-key" | "subscription"; credentials?: InMemoryCredentialStore; signal?: AbortSignal;
  authorize(signal: AbortSignal): Promise<string>; close(): Promise<void>;
}) {
  if (!options.model?.trim()) throw new Error("EXPLICIT_OPENAI_MODEL_REQUIRED");
  const timeout = options.requestTimeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30_000) throw new Error("INVALID_PROVIDER_TIMEOUT");
  const runtime = await modelRuntime(authentication.credentials);
  const model = runtime.getModel("openai", options.model);
  if (!model || model.api !== "openai-responses" || model.baseUrl !== "https://api.openai.com/v1") throw new Error("UNSUPPORTED_OPENAI_MODEL");
  let key = await authentication.authorize(authentication.signal ?? new AbortController().signal);
  if (authentication.kind === "api-key") await runtime.setRuntimeApiKey("openai", key);
  const transport = new OpenAITransport(options.model, () => key, options.transport ?? globalThis.fetch, options.maxRequests, authentication.kind);
  const harness = await composeHarness({ ...options, runtime: "node", policy: { ...options.policy,
    mode: options.policy?.mode ?? "read-write", maxCalls: options.policy?.maxCalls ?? 20,
    commandTimeoutMs: options.policy?.commandTimeoutMs ?? 30_000, runTimeoutMs: options.policy?.runTimeoutMs ?? 120_000, approval: "ask" } }, runtime, model);
  const deadline = performance.now() + (options.policy?.runTimeoutMs ?? 120_000);
  const closing = new AbortController();
  let closePromise: Promise<void> | undefined;
  const close = () => closePromise ??= (async () => {
    closing.abort(); authentication.signal?.removeEventListener("abort", disconnected);
    try { await harness.close(); } finally {
      key = ""; await runtime.removeRuntimeApiKey("openai"); await authentication.close();
    }
  })();
  const disconnected = () => { void close().catch(() => {}); };
  authentication.signal?.addEventListener("abort", disconnected, { once: true });
  if (authentication.signal?.aborted) { await close(); throw new Error("SUBSCRIPTION_SIGN_IN_REQUIRED"); }
  harness.session.agent.streamFunction = (_selected, context, streamOptions) => {
    const stream = createAssistantMessageEventStream();
    void (async () => {
      const controller = new AbortController();
      const combined = AbortSignal.any([closing.signal, controller.signal, ...(authentication.signal ? [authentication.signal] : []), ...(streamOptions?.signal ? [streamOptions.signal] : [])]);
      const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(timeout, deadline - performance.now())));
      let removeAbort = () => {};
      try {
        assertInventory(harness.session);
        if (performance.now() >= deadline || combined.aborted) throw new Error("PROVIDER_ABORTED");
        key = await authentication.authorize(combined);
        let expected: ToolCall[] | undefined;
        const guarded: typeof fetch = async (input, init) => {
          const result = await abortable(transport.send(input, init, combined), combined);
          expected = result.calls;
          return result.response;
        };
        const aborted = new Promise<never>((_, reject) => {
          const abort = () => reject(new Error("PROVIDER_ABORTED"));
          combined.addEventListener("abort", abort, { once: true });
          removeAbort = () => combined.removeEventListener("abort", abort);
          if (combined.aborted) abort();
        });
        const result = await Promise.race([runtime.streamSimple(model, context, { ...streamOptions,
          apiKey: key, maxTokens: PROVIDER_LIMITS.outputTokens, maxRetries: 0,
          fetch: guarded, signal: combined, timeoutMs: timeout, cacheRetention: "none" }).result(), aborted]);
        if (combined.aborted || !expected || !["stop", "toolUse"].includes(result.stopReason) ||
            !isDeepStrictEqual(result.content.filter(block => block.type === "toolCall"), expected)) fail();
        stream.push({ type: "done", reason: result.stopReason as "stop" | "toolUse", message: result });
      } catch {
        closing.abort(); // A failed/uncertain provider request ends this run's model channel.
        // Native errors may contain raw bodies, prompts or credentials: expose only this constant.
        const error = { ...fauxAssistantMessage("", { stopReason: "error", errorMessage: "PROVIDER_REQUEST_FAILED" }),
          provider: model.provider, model: model.id, api: model.api };
        stream.push({ type: "error", reason: "error", error });
      } finally { clearTimeout(timer); removeAbort(); }
    })();
    return stream;
  };
  return { ...harness, transport, close };
}
