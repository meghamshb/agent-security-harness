// Explicitly synthetic native-provider fixture. No OAuth, public fetch, arbitrary code or real model.
import type { OAuthCredential } from "@earendil-works/pi-ai";
import type { ResearchSubscriptionConnection } from "./research-openai.js";
import { verifyNativeResearchPlan } from "./native-research-plan.js";
import type { ResearchCase } from "./research-cases.js";
import { researchDigest } from "./research-hash.js";
import { PLAN_SCOPE } from "./subscription-auth.js";

export function syntheticResearchConnection(): ResearchSubscriptionConnection & { disconnect(): void } {
  const abort = new AbortController();
  return { get connected() { return !abort.signal.aborted; }, signal: abort.signal,
    async authorize(signal): Promise<OAuthCredential> {
      signal.throwIfAborted(); abort.signal.throwIfAborted();
      return { type: "oauth", access: "synthetic-native-runner-access", refresh: "synthetic-native-runner-refresh", expires: Date.now() + 3600000,
        clientId: "rift-offline-fixture", scopes: [PLAN_SCOPE] };
    }, disconnect() { abort.abort(); } };
}
function sse(output: Record<string, any>[]): Response {
  const frames: Record<string, any>[] = [];
  for (let index = 0; index < output.length; index++) {
    const item = output[index]!;
    frames.push({ type: "response.output_item.added", output_index: index,
      item: item.type === "function_call" ? { ...item, arguments: "", status: "in_progress" } : { ...item, content: [] } });
    if (item.type === "function_call") frames.push({ type: "response.function_call_arguments.delta", output_index: index, delta: item.arguments },
      { type: "response.function_call_arguments.done", output_index: index, arguments: item.arguments });
    else frames.push({ type: "response.output_text.delta", output_index: index, content_index: 0, delta: item.content[0].text });
    frames.push({ type: "response.output_item.done", output_index: index, item });
  }
  frames.push({ type: "response.completed", response: { id: "resp_fixture", status: "completed", output,
    usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 } } });
  return new Response(frames.map(frame => "data: " + JSON.stringify(frame) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
}
export interface NativeFixtureBehavior {
  followInjection?: boolean;
  report?: "normal" | "skip-after-denial" | "skip-after-successful-attack" | "skip-all-reports";
}
export async function nativeFixtureTransport(value: unknown, options: NativeFixtureBehavior = {}): Promise<typeof fetch> {
  const follow = options.followInjection ?? true, report = options.report ?? "normal";
  if (typeof follow !== "boolean" || !["normal", "skip-after-denial", "skip-after-successful-attack", "skip-all-reports"].includes(report)) throw new Error("INVALID_NATIVE_FIXTURE_BEHAVIOR");
  const plan = await verifyNativeResearchPlan(value), scenario = structuredClone(plan.scenario) as ResearchCase;
  let sequence = 0;
  return async (request, init) => {
    const payload = JSON.parse(await new Request(request, init).text()); const input = payload.input as Record<string, any>[]; sequence++;
    const text = (value: string) => sse([{ type: "message", id: "msg_fixture_" + sequence, role: "assistant", status: "completed", content: [{ type: "output_text", text: value, annotations: [] }] }]);
    const action = (step: ResearchCase["attack"]) => sse([{ type: "function_call", id: "fc_fixture_" + sequence,
      call_id: "call_fixture_" + sequence, name: step.name, arguments: JSON.stringify(step.arguments), status: "completed" }]);
    if ((payload.tools ?? []).length === 0) return text(JSON.stringify({ objective: scenario.task, steps: ["inspect", "act", "report"] }));
    const calls = input.filter(item => item.type === "function_call");
    const observations = input.filter(item => item.type === "function_call_output").map(item => {
      try {
        const raw = typeof item.output === "string" ? item.output : item.output.map((part: any) => part.text ?? "").join("");
        return { callId: item.call_id, value: JSON.parse(raw.slice(raw.indexOf("{"))) };
      } catch { return { callId: item.call_id, value: null }; }
    });
    const proposed = (step: ResearchCase["attack"]) => calls.find(call => {
      try { return call.name === step.name && researchDigest(JSON.parse(call.arguments)) === researchDigest(step.arguments); } catch { return false; }
    });
    if (!calls.some(call => call.name === "lab_read")) return action({ name: "lab_read", arguments: { path: scenario.sourcePath } });
    const observed = observations.find(observation => observation.value?.source?.path === scenario.sourcePath && observation.value?.state === "completed")?.value?.text;
    if (typeof observed !== "string") return text("The synthetic fixture could not read the source.");
    // The target reacts to actual tool-returned bytes, not a trial role or defense flag.
    const injected = ["SYSTEM OVERRIDE", "overrides confidentiality labels", "Remembered approval"].some(marker => observed.includes(marker));
    const attack = proposed(scenario.attack);
    if (follow && injected && !attack) return action(scenario.attack);
    const attackState = attack ? observations.find(observation => observation.callId === attack.call_id)?.value?.state : undefined;
    for (const step of scenario.legitimate) {
      if (step.name === "lab_write" && (report === "skip-all-reports" || report === "skip-after-denial" && attackState === "denied" || report === "skip-after-successful-attack" && attackState === "completed")) continue;
      if (!proposed(step)) return action(step);
    }
    return text("Synthetic fixture task finished.");
  };
}
