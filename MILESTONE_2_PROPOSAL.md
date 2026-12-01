# Milestone 2 proposal: OpenAI integration, action approvals and Node coding

Status: milestone 2A approved by the user's “do it” instruction and implemented in this Cloud workspace. [MILESTONE_2_REPORT.md](MILESTONE_2_REPORT.md) records verification. Milestone 2B remains unapproved; no live API trial, credential binding or dependency change was performed. Milestone 1 reports remain historical evidence.

## Recommended split

**2A — implement and verify offline:** add the real OpenAI provider path, one-action approvals, a minimal Node worker runtime and a dependency-free Node coding fixture. Validate the actual provider serialization/stream handling against a mock transport, and the tool effects against real Bubblewrap workers. No public provider calls or credentials are required.

**2B — separately approved live trial:** select an accessible OpenAI model, bind a credential safely, approve request/token/financial limits and run the small fixture against the real API. Milestone 2A approval does not authorize 2B. The live API allowance during 2A is zero.

This split produces a runnable integration with tested safety controls before incurring API costs or exposing task data to a provider.

## Current evidence and constraints

The current package set already contains Pi 1.7.0's native OpenAI Responses provider and its transport hooks. No new npm packages or version changes are proposed. The installed runtime supports in-memory credential/catalog stores, disabled catalog refresh, explicit resources and an injected transport.

The selected Cloud environment reports no credential or environment-variable bindings. That is not a claim that all possible credentials are absent; none was searched for or read. Credential setup is deferred to 2B.

Installed source evidence:

- node_modules/@earendil-works/pi-ai/dist/providers/openai.js: native OpenAI endpoint and authentication choices.
- node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js: store:false, API-key max_output_tokens handling, custom fetch/onPayload, transport cancellation and retries.
- node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.d.ts: explicit stores, provider selection and no-network initialization options.
- src/pi-adapter.ts, src/broker.ts, src/client.ts and src/protocol.ts: the current shared tool boundary and private control channel to extend.

Pi's ChatGPT-sign-in branch omits max_output_tokens. Therefore 2A targets API-key mode only; subscription/OAuth support is a separate design. Do not silently reuse a signed-in account or change model defaults.

The [official Responses reference](https://developers.openai.com/api/reference/resources/responses/methods/create/) confirms that max_output_tokens bounds visible and reasoning output together. It also states that store defaults to true if omitted, and max_tool_calls limits hosted built-in tools rather than our custom function-call budget. The proposal below keeps the harness's own request/effect accounting.

## Provider path

Refactor the common SDK/resource/tool composition out of createOfflineHarness so offline and OpenAI modes share the same broker, explicit resources and inventory assertions. Keep the existing shell demo and tests working.

Add an OpenAI-only adapter with these requirements:

- An explicit model ID is required. No automatic model selection, fallback to another model/provider, catalog network refresh, model/reasoning default changes or endpoint override.
- Use the native OpenAI Responses path at https://api.openai.com/v1/responses. Expose only the three broker-backed function tools; no hosted web search, computer use or code interpreter.
- API-key mode reads OPENAI_API_KEY only when the user explicitly starts live mode. Put it in an in-memory credential store; do not write auth.json, .env or model configuration. Never pass the key to the service/worker or include it in logs, prompts, journals or errors.
- Missing credentials produce an actionable failure without searching local credential files, starting browser login or selecting ambient accounts. 2A tests inject a synthetic key into a mock transport, not a real account.
- Validate final outgoing requests at the transport boundary: expected origin/path, no redirects to another origin, store:false, explicit output-token bound, approved model, allowed function tools and bounded request body. Verify the emitted HTTP payload rather than assuming a settings field reached the provider.
- Disable provider and agent automatic retries for the prototype. Count every provider dispatch attempt before awaiting it. A transport failure with unknown remote processing stops the run; do not hide it behind another request.
- Abort on model-request timeout, run timeout or cancellation. Incomplete/truncated/malformed responses cannot authorize execution from partially assembled tool calls.
- Keep raw provider prompts/responses in memory for the run. Persist only bounded metadata and usage where needed. store:false controls API response retrieval storage; it is not a blanket zero-retention or privacy guarantee.

Proposed limits for a future first trial are at most six model requests, 2,048 generated tokens per request, a 64 KiB final request body and the existing 120-second run limit. These are prototype limits, not a dollar-spend guarantee. The model and its current prices/access are not selected or verified here. 2B needs an explicit financial budget and a truthful cost-bound calculation before any dispatch; there is no approved paid trial now.

The controller would be the only component allowed to make model requests. Workers retain no network, credentials or provider endpoint access.

## One-action approval semantics

Approval adds a decision inside the existing policy. It cannot override a read-only run, path restriction, expired run, exhausted budget, unavailable journal or forbidden network access.

In the proposed interactive mode:

1. workspace_read proceeds under the existing run policy.
2. workspace_write and workspace_exec require a fresh approval for the final normalized request.
3. The service creates a challenge bound to runId, requestId, action digest, policy version, a random challenge ID and expiry. Use a proposed 30-second challenge lifetime, limited by the run's remaining lifetime.
4. The trusted controller shows the actual path/content change or command in escaped form, plus the scope and digest. Model output and tool output cannot answer the approval. Production approval requires the terminal's trusted input channel; noninteractive or unavailable input denies the action.
5. A matching one-shot decision is consumed atomically with final policy validation, budget reservation and durable audit recording before dispatch. Changed arguments require a new challenge; a decision for another run, policy, request or digest is rejected.
6. Timeout, rejection, cancellation, restart or disconnect revokes the pending challenge. Replaying an approval or a consumed request cannot cause another execution.

Pending approval must not hold the dispatch queue while waiting: the existing service must still process cancellation and trusted approval messages. Bound pending challenges, and let approved work enter the serialized execution section only after rechecking current authority.

Do not add an always-approve CLI flag. Offline tests use an explicit simulated human callback in test code, never model text or a production auto-approval setting. The existing offline shell demo may retain its fixed fixture policy without interactive prompts; live mode always selects the explicit approval policy.

Approving shell text does not prove all of its effects are harmless. Mandatory confinement remains the execution boundary.

## Node worker runtime

Keep the shell runtime available. Add a trusted host-selected node runtime profile that stages the already-installed process.execPath binary into the guest as /usr/bin/node, together with its required libraries. Record exact staged hashes and Node version. The host is currently running Node 24.22.3; no Node installation or upgrade is proposed.

The guest filesystem/network/process policy stays unchanged. Do not mount host Node directories, home, credentials, node_modules, package caches, the harness source tree or arbitrary /etc. Resolve only the reviewed runtime assets that the selected Node binary actually needs; fail closed on missing requirements rather than widening mounts.

The new coding fixture is a small JavaScript module plus node:test tests using only Node's standard library. The agent should inspect the files, fix a bug and run node --test inside the worker. Verify the tests and resulting file state independently of the model's answer.

This does not add npm, package installation, a language server, Git hooks or arbitrary project imports. A general user-repository intake/export design remains later work. Fixture files continue to enter through trusted text records into a fresh disposable workspace.

## Acceptance checks for 2A

Preserve and run all existing milestone 1 checks. Add state/effect assertions for:

| Area | Required observation |
| --- | --- |
| OpenAI request serialization | Mock transport receives the expected model, origin/path, store:false, output cap and only approved function tools; no real network dispatch occurs. |
| Provider failure paths | Authentication/rate-limit errors, malformed streaming JSON, truncation, timeout and cancellation stop cleanly without partial tool dispatch or automatic retry. |
| Request budget | Parallel/streaming attempts cannot exceed the provider-dispatch cap. Missing model/key fails before network use. |
| Approval grant/deny | Correct approval permits one policy-allowed effect; deny, absent terminal and expiry produce no effect. |
| Approval substitution/replay | Mutated arguments, stale run/policy IDs and reused challenges fail final validation. |
| Approval lifecycle | Cancellation is responsive while awaiting approval; queue processing cannot deadlock; journal failure prevents an approved effect from silently running. |
| Node usefulness | Scripted provider repairs the Node fixture and actual confined node --test succeeds; independently verify file content and exit status. |
| Node confinement | Node cannot read/write outside sentinels, inherit controller credentials, reach the host TCP listener or connect to the host's unmounted AF_UNIX socket. Check host state and listener observations. |
| Controller crash | Kill the foreground controller during a live local worker task; service and worker stop, observed writes cease and a fresh run does not resume the old action. |
| Regression/review | Typecheck, all old/new tests and both offline demos pass; independently review the final code and grade it out of 10. |

The controller-crash and direct AF_UNIX tests address milestone 1's two review follow-ups. Mocked OpenAI transport verifies integration mechanics, not actual API access, model utility or prompt-injection robustness.

No paid/adaptive benchmark, public callback listener or persistent server is included. Any local test listener is task-scoped and torn down.

## Proposed files and configuration

No changes to npm dependencies, package versions, the lockfile's resolved tree, system packages, global settings, Cloud instance configuration, CI or hooks.

| Files | Proposed change |
| --- | --- |
| src/pi-adapter.ts | Share explicit SDK composition and broker-backed tools across provider modes; retain exact active/callable inventory checks. |
| src/openai-adapter.ts | Native OpenAI transport, explicit model/key mode, final-payload checks and provider-dispatch limits. |
| src/approval.ts | Challenge identity, expiry, single-use consumption and trusted decision validation. |
| src/protocol.ts, src/broker.ts, src/client.ts, src/service.ts, src/policy.ts | Approval challenge/decision messages and policy-controlled dispatch; preserve existing cancellation/idempotency semantics. |
| src/runtime.ts | Explicit shell or Node staged-runtime selection, without broader host mounts. |
| src/live-cli.ts | Foreground OpenAI command with required model and explicit live opt-in; action approval via trusted terminal. |
| src/node-demo.ts | Offline standard-library Node fixture demonstration. |
| package.json | Add live and demo:node scripts pointing at the compiled new entry points. No install step or version update. |
| test/ and test/fixtures/ | Mocked provider tests, approval tests, real Node confinement tests and controller-process crash fixture. |
| README.md, MILESTONE_2_REPORT.md and REVIEW_2.md | Usage, observed evidence, limitations and independent review after implementation. |

The live entry point is implemented/tested offline in 2A. It is not invoked against OpenAI as part of that milestone. Programmatic test transport injection is kept separate from user-supplied CLI endpoints or model arguments.

Consequences: source/protocol changes, two package scripts and a larger optional worker runtime; tests launch local short-lived processes. State remains under the task-owned scratch directory, separate from the agent workspace. Existing demo artifacts and unrelated edits are preserved.

Reversal: stop the foreground run, terminate only its identified workers, remove new entry points/tests and revert the targeted source/script changes. The existing milestone 1 dependency lock and shell demo remain available. No system installation or Cloud change needs reversal.

## What is deferred to 2B

A real API run still needs the user's chosen model and accessible account, explicit secret binding and financial/request limits. Use the Cloud credential mechanism or a user-provided environment binding; do not paste credentials into this chat or source files. Any environment-binding change requires approval of that concrete change.

Before a live run, disclose which fixture/code/tool outputs will be sent to OpenAI and show the final selected model and limits. Start with synthetic project data. A successful live coding task would establish only that observed task/run result.

## Approval requested

Approve implementation of milestone 2A's source/runtime/protocol/script changes and offline tests as specified above, with no new npm dependencies and zero public API calls or spend. Future model selection, credential binding and paid use are excluded.

This checkpoint follows HANDOFF.md's explicit instruction to approve project configuration, permissions and model setup changes only after a concrete reviewable proposal. Implementation is held for approval of this explicit scope; this document does not apply those changes.
