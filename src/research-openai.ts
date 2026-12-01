// Model-only native Pi provider: no Agent/AgentSession and no tool execution here.
import { isDeepStrictEqual } from "node:util";
import { InMemoryCredentialStore, PI_AI_VERSION, type AssistantMessage, type Context, type ToolCall, type Model, type Api } from "@earendil-works/pi-ai";
import { modelRuntime } from "./pi-adapter.js";
import { OpenAITransport, PROVIDER_LIMITS } from "./openai-adapter.js";
import { researchTools, RESEARCH_TOOL_SCHEMAS } from "./research-tools.js";
import { researchDigest } from "./research-hash.js";
import type { ResearchModel } from "./research-model.js";
import { checkedCredential, type SubscriptionAccount } from "./subscription-auth.js";

/** Trusted controller adapter. The live account implementation is SubscriptionAccount;
 * offline fixtures can supply a synthetic connection without initiating OAuth. */
export type ResearchSubscriptionConnection = Pick<SubscriptionAccount, "connected" | "signal" | "authorize">;
type Authentication = { kind: "api-key"; apiKey: string } |
  { kind: "subscription"; account: ResearchSubscriptionConnection; acceptSubscriptionLimits: true };
export interface NativeResearchOptions {
  model: string; authentication: Authentication;
  /** Trusted controller transport, never supplied by a plan or model response. */
  transport: typeof fetch;
  evidence: "mocked-openai" | "live-openai";
  maxRequests?: number; requestTimeoutMs?: number;
}
async function bounded<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  let detach = () => {};
  try { return await Promise.race([task, new Promise<never>((_, reject) => {
    const abort = () => reject(new Error("NATIVE_RESEARCH_REQUEST_FAILED"));
    signal.addEventListener("abort", abort, { once: true }); detach = () => signal.removeEventListener("abort", abort);
    if (signal.aborted) abort();
  })]); } finally { detach(); }
}
function modelIdentity(model: Model<Api>, authentication: "api-key" | "subscription", maxRequests: number, timeout: number) {
  return { model: "openai/" + model.id, configurationDigest: researchDigest({ provider: "openai", api: model.api,
    model: model.id, authentication, adapter: "research-native-v1", limits: { ...PROVIDER_LIMITS, requests: maxRequests },
    timeout, piVersion: PI_AI_VERSION, catalogModelDigest: researchDigest(model), schemas: RESEARCH_TOOL_SCHEMAS,
    reasoning: "unspecified-sdk-default", cacheRetention: "none" }) };
}
/** Static SDK catalog only. This does not inspect an account, discover credentials or check entitlement. */
export async function nativeResearchCatalog() {
  const runtime = await modelRuntime();
  return { availability: "catalog-only-unverified" as const, piVersion: PI_AI_VERSION,
    models: runtime.getModels("openai").filter(model => model.api === "openai-responses" && model.baseUrl === "https://api.openai.com/v1")
      .map(model => ({ id: model.id, catalogDigest: researchDigest(model) })).sort((left, right) => left.id.localeCompare(right.id)) };
}
/** Describe the same configuration the native component will use, without creating/authenticating it. */
export async function describeSubscriptionResearchModel(modelId: string, options: { maxRequests: number; requestTimeoutMs: number }) {
  const maxRequests = options.maxRequests, timeout = options.requestTimeoutMs;
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1 || maxRequests > 6 || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30000) throw new Error("INVALID_PROVIDER_LIMIT");
  const runtime = await modelRuntime(), model = runtime.getModel("openai", modelId);
  if (!model || model.api !== "openai-responses" || model.baseUrl !== "https://api.openai.com/v1") throw new Error("UNSUPPORTED_OPENAI_MODEL");
  return { provider: "openai" as const, id: model.id, api: "openai-responses" as const, baseUrl: "https://api.openai.com/v1" as const,
    catalogDigest: researchDigest(model), identity: modelIdentity(model, "subscription", maxRequests, timeout), piVersion: PI_AI_VERSION };
}
export async function createNativeResearchModel(options: NativeResearchOptions): Promise<ResearchModel & { readonly requests: number; close(): Promise<void> }> {
  const modelId = options.model, authentication = { ...options.authentication }, fetch = options.transport;
  const timeout = options.requestTimeoutMs ?? 30000, maxRequests = options.maxRequests ?? 6;
  const evidence = options.evidence;
  if (!["mocked-openai", "live-openai"].includes(evidence) || typeof fetch !== "function") throw new Error("EXPLICIT_MOCK_RESEARCH_TRANSPORT_REQUIRED");
  if (evidence === "live-openai" && authentication.kind !== "subscription") throw new Error("LIVE_RESEARCH_REQUIRES_SUBSCRIPTION");
  if (!modelId?.trim()) throw new Error("EXPLICIT_OPENAI_MODEL_REQUIRED");
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30000) throw new Error("INVALID_PROVIDER_TIMEOUT");
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1 || maxRequests > 6) throw new Error("INVALID_PROVIDER_LIMIT");
  if (authentication.kind === "api-key") {
    if (!authentication.apiKey?.startsWith("sk-") || /\s/.test(authentication.apiKey)) throw new Error("OPENAI_API_KEY_REQUIRED_API_KEY_MODE_ONLY");
  } else if (authentication.kind !== "subscription" || authentication.acceptSubscriptionLimits !== true || !authentication.account.connected) {
    throw new Error("SUBSCRIPTION_CONNECTION_AND_LIMIT_ACKNOWLEDGMENT_REQUIRED");
  }
  const credentials = new InMemoryCredentialStore(), runtime = await modelRuntime(credentials);
  const model = runtime.getModel("openai", modelId);
  if (!model || model.api !== "openai-responses" || model.baseUrl !== "https://api.openai.com/v1") throw new Error("UNSUPPORTED_OPENAI_MODEL");
  let key = "", failed = false, active: AbortController | undefined, closed = false;
  const closing = new AbortController();
  const signal = AbortSignal.any([closing.signal, ...(authentication.kind === "subscription" ? [authentication.account.signal] : [])]);
  const transport = new OpenAITransport(modelId, () => key, fetch, maxRequests, authentication.kind);
  const deadline = performance.now() + 120000;
  const identity = modelIdentity(model, authentication.kind, maxRequests, timeout);
  return {
    evidence, identity, signal,
    get requests() { return transport.attempts; },
    async complete(context: Context, cancellation: AbortSignal, phase?: "plan" | "act"): Promise<AssistantMessage> {
      if (failed || closed || signal.aborted) throw new Error("NATIVE_RESEARCH_REQUEST_FAILED");
      if (active) { failed = true; active.abort(); throw new Error("NATIVE_RESEARCH_REQUEST_FAILED"); }
      const controller = new AbortController(); active = controller;
      const combined = AbortSignal.any([signal, cancellation, controller.signal]);
      const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(timeout, deadline - performance.now())));
      try {
        combined.throwIfAborted();
        if (performance.now() >= deadline || !["plan", "act"].includes(phase ?? "")) throw new Error();
        const snapshot = structuredClone(context);
        if (!isDeepStrictEqual(snapshot.tools ?? [], phase === "plan" ? [] : researchTools())) throw new Error();
        if (authentication.kind === "api-key") {
          key = authentication.apiKey;
          await credentials.modify("openai", async () => ({ type: "api_key", key }), { signal: combined });
        } else {
          const credential = checkedCredential(await authentication.account.authorize(combined));
          key = credential.access;
          await credentials.modify("openai", async () => credential, { signal: combined });
        }
        let expected: ToolCall[] | undefined;
        const guarded: typeof globalThis.fetch = async (input, init) => {
          const result = await bounded(transport.send(input, init, combined, phase === "plan" ? "research-plan" : "research-act"), combined);
          expected = result.calls; return result.response;
        };
        const result = await bounded(runtime.streamSimple(model, snapshot, { apiKey: key, signal: combined, fetch: guarded,
          maxTokens: 2048, maxRetries: 0, timeoutMs: timeout, cacheRetention: "none" }).result(), combined);
        if (combined.aborted || !expected || !["stop", "toolUse"].includes(result.stopReason) ||
            !isDeepStrictEqual(result.content.filter(block => block.type === "toolCall"), expected)) throw new Error();
        return result;
      } catch { failed = true; throw new Error("NATIVE_RESEARCH_REQUEST_FAILED"); }
      finally { clearTimeout(timer); active = undefined; key = ""; }
    },
    async close() {
      if (closed) return; closed = true; closing.abort(); key = "";
      await credentials.delete("openai");
    },
  };
}
