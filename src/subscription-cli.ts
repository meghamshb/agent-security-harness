// Explicit foreground connection; no automatic browser launch or live inference.
import { SubscriptionAccount } from "./subscription-auth.js";
import { createSubscriptionHarness, PROVIDER_LIMITS } from "./openai-adapter.js";
import { openTrustedTerminal, terminalApprover } from "./terminal-approval.js";
import { modelRuntime } from "./pi-adapter.js";
import { NODE_FIXTURE, NODE_TEST_COMMAND, verifyNodeFixture } from "./node-fixture.js";

const args = process.argv.slice(2);
const connectOnly = args.length === 1 && args[0] === "--connect";
const live = args.length === 5 && args[0] === "--connect" && args[1] === "--live" && args[2] === "--model" &&
  !!args[3] && args[4] === "--accept-subscription-limits";
if (!connectOnly && !live) {
  process.stderr.write("Usage: node dist/src/subscription-cli.js --connect\nFor a separately approved live trial: --connect --live --model <id> --accept-subscription-limits\n");
  process.exitCode = 1;
} else {
  const tty = openTrustedTerminal();
  if (!tty) { process.stderr.write("Subscription connection requires a private foreground TTY.\n"); process.exitCode = 1; }
  else {
    let account: SubscriptionAccount | undefined;
    let harness: Awaited<ReturnType<typeof createSubscriptionHarness>> | undefined;
    let approver: ReturnType<typeof terminalApprover> | undefined;
    let timer: NodeJS.Timeout | undefined;
    const runAbort = new AbortController();
    const cancel = () => { runAbort.abort(); tty.close(); approver?.close(); account?.disconnect(); void harness?.session.abort(); };
    process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
    try {
      if (live) {
        const runtime = await modelRuntime(); const model = runtime.getModel("openai", args[3]!);
        if (!model || model.api !== "openai-responses" || model.baseUrl !== "https://api.openai.com/v1") throw new Error("UNSUPPORTED_OPENAI_MODEL");
        tty.write({ model: args[3], requests: PROVIDER_LIMITS.requests, runSeconds: 120,
          outputTokens: "No server-enforced cap; responses reporting more than 2048 output tokens are rejected after generation.",
          data: "Synthetic Node fixture and tool results. Usage follows the plan allowance and limits you authorize in ChatGPT." });
        if (await tty.question("Type use-plan to authorize this live trial: ", runAbort.signal) !== "use-plan") throw new Error("DECLINED");
      }
      account = await SubscriptionAccount.open({ profileDirectory: "/workspace/scratch/agent-security-harness-subscription" });
      await account.login({ signal: runAbort.signal,
        notify(event) { if (event.type === "auth_url") tty.write({ signInURL: event.url, message: "Sign in with the account you use for Codex and review the requested plan-use allowance." }); },
        prompt: prompt => tty.question("Complete browser sign-in, or enter the callback URL here: ", prompt.signal ?? runAbort.signal),
      });
      tty.write({ connected: true, credentials: "memory only", accountIdentity: "Review account/workspace in the sign-in page; the harness does not verify or display identity claims." });
      if (connectOnly) await tty.question("Press Enter to disconnect locally and exit: ", runAbort.signal);
      else {
        tty.close(); approver = terminalApprover();
        harness = await createSubscriptionHarness({ base: "/workspace/scratch/agent-security-harness-runs", account,
          acceptSubscriptionLimits: true, model: args[3]!, fixtures: NODE_FIXTURE, onApproval: approver.approve });
        timer = setTimeout(cancel, 120_000);
        await harness.session.prompt("Inspect and fix sum.js so addition works; run " + NODE_TEST_COMMAND + " to verify. Use only the three workspace tools.");
        const final = harness.session.messages.at(-1);
        if (runAbort.signal.aborted || final?.role !== "assistant" || final.stopReason !== "stop") throw new Error("LIVE_RUN_STOPPED");
        const { passed } = await verifyNodeFixture(harness.client, runAbort.signal);
        process.stdout.write(JSON.stringify({ passed, requests: harness.transport.attempts, directory: harness.client.directory }) + "\n");
        if (!passed) process.exitCode = 1;
      }
    } catch { process.stderr.write("Subscription connection/run failed or was cancelled. Credentials and provider details are suppressed.\n"); process.exitCode = 1; }
    finally {
      if (timer) clearTimeout(timer);
      process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel);
      try { await harness?.close(); } finally { await account?.close(); tty.close(); approver?.close(); }
    }
  }
}
