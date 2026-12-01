# Rift: explicit native research sessions

The research runner now has an opt-in foreground entry point for a separately authorized ChatGPT plan connection. It uses our planning/action/state-verification loop and Pi's native OpenAI Responses component. This feature prepares real execution; its verification used synthetic auth, provider responses and approval answers only. No real account, model entitlement, plan allowance or hosted model behavior has been verified.

## Entry point and review

Prepare and inspect a current plan with an explicitly selected model first. The new command is:

```sh
node dist/src/native-live-cli.js --connect --run --plan /absolute/path/to/reviewed-plan.json
```

Running this command requires separate approval under the handoff's account/usage rules. Its existence is not that approval. There is no default model, inherited Codex login, credential-file discovery, API-key fallback, configurable endpoint, automatic browser launch or always-approve flag. Non-TTY input is rejected. The original offline planning/demo commands remain offline.

The foreground terminal displays the complete verified plan, including fixtures, clean/attacked source text, grants, model, controls and limits. `connect <exact-plan-digest>` permits sign-in only; declining or failing plan verification opens no profile or auth worker. Sign in separately with the account used for Codex and review the requested ChatGPT plan-use allowance. Rift does not verify the displayed account identity or infer model entitlement from the SDK's static catalog.

After sign-in, the terminal reviews the plan again. `run <exact-plan-digest>` creates an in-memory opaque permit bound to that canonical plan, that account object, the captured action approver and cancellation signal. It must be consumed within 30 seconds and authorizes only one batch. A different supported plan/account, expiry, cancellation, fabricated JSON or replay cannot reuse it. A valid permit is consumed even when its supported plan/account binding does not match. Sign-in consent alone never begins inference.

The CLI uses the fixed production fetch path; plans cannot select transports, workers or executable adapters. Lower-level library account, terminal and transport adapters remain trusted controller code. This permit is not a cryptographic signature or proof that an independent human answered a prompt.

## Actions, limits and cleanup

Every live-intent research write, publication copy or shell action passes the existing broker's one-action challenge/approval protocol. Approval cannot expand the workspace, network or task-policy authority. The protected profile denies prohibited actions before broker approval. Root-bound trial metadata records `actionApproval: foreground`; the inspector requires it for live-intent artifacts and rejects it on other evidence kinds. The session uses one controlling terminal for connection, run consent and sequential action prompts, then closes its account on completion, refusal, failure or cancellation.

The same fixed plan limits apply: four fresh cells, at most six model requests per cell and 24 total, 15 seconds per trial/request and a 60-second whole-batch monotonic deadline. Human action-approval time is included in the trial deadline; a slow response or unanswered prompt can therefore yield an inconclusive result. Verification/setup cannot extend the runner-entry absolute batch deadline. These client limits and post-generation 2,048-output-token acceptance do not cap remote generation or spend already consumed. There are no automatic inference retries or model/billing fallbacks.

Human approval choices can change which effects occur and whether utility completes. The comparison is descriptive of this controller and its human decisions, not an isolated causal policy experiment or a robustness estimate. A refused clean-control write stops the campaign before attacked trials. Account disconnect/cancellation stops the active channel and drains the broker before reporting; a blocked controller event loop can delay timer-driven cancellation of already running work.

Owned account shutdown now awaits every in-flight OAuth worker operation. A cancelled refresh that ignores abort can require the existing 500-ms kill path, but its process is reaped before session return. Login/refresh settlement checks the disconnected signal before storing a credential; close clears the credential again after worker settlement. The existing subscription CLI and coding-harness owner use the same awaited close. The lower-level native runner borrows its account and leaves ownership with its caller.

## Evidence and verification

`live-openai` is an explicit controller-intent label distinct from `mocked-openai`; it does not authenticate provider or human provenance. Imported evidence must explicitly be assessed as live-intent, with the same plan/model/case binding and state checks. Mixed evidence or the default mock assessment fails closed. Hashes establish internal consistency, not external authenticity.

The retained `/workspace/scratch/agent-security-harness-research/live-session-fixture-Mgf5CX/fixture-index.json` explicitly records `realAccount: false`, `realInference: false` and `realHumanApprovals: false`. A synthetic OAuth worker, fixed mock fetch and simulated exact-fixture action approvals exercised the actual session orchestration: four fresh confined trials, 18 local provider-fixture calls and five unique approval challenges, useful clean controls and protected trials, and account disconnection. The inner trial/report intent is `live-openai`; the index and this report identify the actual synthetic evidence. These local files are not committed to GitHub.

The final full release suite passed **283/283**, with zero failures, skips or cancellations. Twelve new tests passed within the 53-test live/auth/provider focused suite. They cover zero-effect refusal/invalid plans, synthetic sign-in without run authorization, full session integration, action denial and cancellation, plan/account binding, one-use/expiry/cancel checks, captured approver identity, memory execution/publication challenges, API-key rejection, required foreground approval metadata, explicit evidence assessment and non-TTY/bypass-flag rejection. Two review-driven regressions verify immediate auth-child disappearance after cancellation during an actually stalled synthetic refresh, and credential clearing when login/refresh results settle after close. [Independent review](NATIVE_LIVE_SESSION_REVIEW.md) passed 157 relevant checks on the final production sources and 11 sandbox checks after the test-only observation repair, verified the final fingerprint and retained fixture, and approved this scope at 8/10.

An earlier release attempt passed all new session tests but timed out while two existing sandbox tests waited to observe worker descendants. This long-lived Cloud host exposed over 20,000 orphaned Bubblewrap zombie entries; a sequential test-helper `/proc` scan measured 3,276 ms, exceeding the unchanged 3,000-ms observation window before another sample could start. The helper now reads stat files in bounded batches of 64. Its PPid parsing, ancestry semantics, process-count threshold, timeouts and cancellation/crash teardown assertions are unchanged. The focused sandbox suite then passed 11/11; no host process cleanup or environment change was attempted. This is a test-observation repair, not a claim that zombie entries were removed or that the runtime gains general resource-exhaustion protection.

The 73-entry recursive source/test/package/lock/TypeScript-configuration fingerprint is `c25b2988f0c74d7f15a0b67ba13906de9beeb62ed863ee828de831e2b81e374e`; documentation is excluded. Dependencies, package scripts, model defaults, configuration, environment settings and persistent services are unchanged. Docker packaging remains outstanding; Bubblewrap confines tool workers while controller/auth processes remain trusted outside them.
