// Explicit foreground lifecycle. Test adapters are trusted code; the CLI cannot select/load them.
import type { SubscriptionAccount } from "./subscription-auth.js";
import { requestNativeResearchConnection, requestNativeResearchConsent, type ResearchTerminal, type ResearchApprover } from "./native-research-consent.js";
import { runLiveNativeResearchPlan } from "./native-research-runner.js";

type SessionAccount = Pick<SubscriptionAccount, "connected" | "signal" | "authorize" | "login" | "close">;
export async function runNativeLiveSession(options: { base: string; plan: unknown; terminal: ResearchTerminal; signal: AbortSignal;
  approve: ResearchApprover; openAccount: () => Promise<SessionAccount> }) {
  const base = options.base, terminal = options.terminal, signal = options.signal, approve = options.approve, openAccount = options.openAccount;
  if (typeof approve !== "function" || typeof openAccount !== "function") throw new Error("LIVE_RESEARCH_SESSION_UNAVAILABLE");
  // A declined or invalid connection review creates no profile and starts no OAuth worker.
  const plan = await requestNativeResearchConnection(options.plan, terminal, signal);
  let account: SessionAccount | undefined;
  try {
    signal.throwIfAborted(); account = await openAccount(); signal.throwIfAborted();
    await account.login({ signal,
      notify(event) { if (event.type === "auth_url") terminal.write({ signInURL: event.url,
        instruction: "Choose the account used for Codex and review the plan-use allowance. Rift cannot verify its account identity or model entitlement." }); },
      prompt: prompt => terminal.question("Complete browser sign-in, or enter its callback URL in this private terminal: ", prompt.signal ?? signal) });
    terminal.write({ connected: account.connected, credentials: "memory only", next: "Review and authorize the exact batch separately. Sign-in alone does not authorize inference." });
    const consent = await requestNativeResearchConsent({ plan, account, terminal, approve, signal });
    return await runLiveNativeResearchPlan({ base, plan, account, consent, signal });
  } finally { await account?.close(); }
}
