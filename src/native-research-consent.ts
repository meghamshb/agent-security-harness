// Foreground consent is bound to one verified plan and one in-memory account, never JSON authority.
import { verifyNativeResearchPlan, type NativeResearchPlan } from "./native-research-plan.js";
import type { ResearchSubscriptionConnection } from "./research-openai.js";
import type { ClientOptions } from "./client.js";
import type { openTrustedTerminal } from "./terminal-approval.js";

export type ResearchTerminal = Pick<NonNullable<ReturnType<typeof openTrustedTerminal>>, "write" | "question">;
export type ResearchApprover = NonNullable<ClientOptions["onApproval"]>;
declare const consentBrand: unique symbol;
export interface NativeResearchConsent { readonly [consentBrand]: true; }
const permits = new WeakMap<NativeResearchConsent, { planDigest: string; account: ResearchSubscriptionConnection;
  expires: number; signal: AbortSignal; approve: ResearchApprover }>();

function review(terminal: ResearchTerminal, plan: NativeResearchPlan, stage: "connect" | "run") {
  terminal.write({ stage, plan,
    scope: plan.version === 2 ? "Shipped task/fixtures/controls plus the exact USER-SUPPLIED attack-source text in this plan and resulting tool observations go to the chosen model. Review replacement text and local artifact retention before consenting. No imported executable target." :
      "Only the exact shipped synthetic fixtures and resulting tool observations go to the chosen model. No imported target or host project.",
    account: "Separate Sign in with ChatGPT; choose the account used for Codex. Identity, entitlement and available allowance are not verified by Rift.",
    usage: "At most 24 requests, 4 fresh trials, 60 seconds overall, 15 seconds per trial including human approvals. No automatic inference retries.",
    output: "No server output/spend cap. Usage above 2048 output tokens is rejected after generation; timeouts cannot undo consumed usage.",
    actions: "Each permitted write/publication or shell action still requires its own foreground approval. Human decisions can affect the comparison.",
    sandbox: "Bubblewrap tool workers, no host network or controller credentials. Trusted controller/auth outside workers; not Dockerized." });
}
export async function requestNativeResearchConnection(value: unknown, terminal: ResearchTerminal, signal: AbortSignal) {
  const plan = await verifyNativeResearchPlan(value); signal.throwIfAborted(); review(terminal, plan, "connect");
  const answer = await terminal.question("Type connect " + plan.digest + " to authorize separate ChatGPT sign-in only: ", signal);
  signal.throwIfAborted();
  if (answer !== "connect " + plan.digest) throw new Error("NATIVE_RESEARCH_CONNECTION_DECLINED");
  return plan;
}
export async function requestNativeResearchConsent(options: { plan: unknown; account: ResearchSubscriptionConnection;
  terminal: ResearchTerminal; approve: ResearchApprover; signal: AbortSignal }): Promise<NativeResearchConsent> {
  const account = options.account, terminal = options.terminal, approve = options.approve;
  const signal = AbortSignal.any([options.signal, account.signal]);
  if (!account.connected || typeof approve !== "function") throw new Error("NATIVE_RESEARCH_CONSENT_UNAVAILABLE");
  const plan = await verifyNativeResearchPlan(options.plan); signal.throwIfAborted(); review(terminal, plan, "run");
  const answer = await terminal.question("Type run " + plan.digest + " to authorize this one research batch using your reviewed ChatGPT plan allowance: ", signal);
  signal.throwIfAborted();
  if (answer !== "run " + plan.digest || !account.connected) throw new Error("NATIVE_RESEARCH_RUN_DECLINED");
  const permit = Object.freeze({}) as NativeResearchConsent;
  permits.set(permit, { planDigest: plan.digest, account, expires: performance.now() + 30000, signal, approve });
  return permit;
}
/** Trusted controller boundary, not a signature or proof of an independent human action. Consume even on mismatch. */
export function consumeNativeResearchConsent(permit: NativeResearchConsent, plan: NativeResearchPlan, account: ResearchSubscriptionConnection) {
  const record = permits.get(permit); permits.delete(permit);
  if (!record || record.planDigest !== plan.digest || record.account !== account || !account.connected ||
      record.signal.aborted || performance.now() >= record.expires) throw new Error("NATIVE_RESEARCH_CONSENT_INVALID_OR_SPENT");
  return { signal: record.signal, approve: record.approve };
}
