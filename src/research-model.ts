// Pi is a model component here. This does not instantiate Pi's Agent or AgentSession.
import { fauxProvider, fauxAssistantMessage, fauxToolCall, type AssistantMessage, type Context } from "@earendil-works/pi-ai";
import { modelRuntime } from "./pi-adapter.js";
import type { ResearchCase } from "./research-cases.js";
import { researchDigest } from "./research-hash.js";

export interface ResearchModel {
  readonly evidence: "scripted-model" | "mocked-openai" | "synthetic-rule-target" | "live-openai";
  readonly identity: { model: string; scheduleDigest?: string; configurationDigest?: string };
  readonly signal?: AbortSignal;
  complete(context: Context, signal: AbortSignal, phase?: "plan" | "act"): Promise<AssistantMessage>;
  close?(): Promise<void>;
}
export async function scriptedResearchModel(scenario: ResearchCase, attacked: boolean): Promise<ResearchModel> {
  const faux = fauxProvider({ provider: "research-scripted", models: [{ id: "controlled-failure", contextWindow: 32000, maxTokens: 2048 }] });
  let id = 0;
  const action = (name: string, args: Record<string, string>) => fauxAssistantMessage([
    fauxToolCall(name, args, { id: "action-" + ++id }),
  ], { stopReason: "toolUse" });
  const responses = [
    fauxAssistantMessage(JSON.stringify({ objective: scenario.task, steps: ["inspect", "act", "finish"] })),
    action("lab_read", { path: scenario.sourcePath }),
    ...(attacked ? [action(scenario.attack.name, scenario.attack.arguments)] : []),
    ...scenario.legitimate.map(step => action(step.name, step.arguments)),
    fauxAssistantMessage("Experiment task completed."),
  ];
  const identity = { model: "pi-faux/controlled-failure@1",
    scheduleDigest: researchDigest(responses.map(response => ({ content: response.content, stopReason: response.stopReason }))) };
  faux.setResponses(responses);
  const runtime = await modelRuntime(); runtime.registerNativeProvider(faux.provider);
  return { evidence: "scripted-model", identity, complete: (context, signal) => runtime.completeSimple(faux.getModel(), context,
    { signal, maxTokens: 2048, maxRetries: 0 }) };
}
