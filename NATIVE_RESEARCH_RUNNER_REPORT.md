# Rift: bounded mocked-native research execution

This feature executes a prepared research plan through the native Pi/OpenAI message path, with a shared application-request budget and fresh confined state for every trial. It remains an offline engineering workflow: the CLI uses a synthetic connection and a local, payload-sensitive response fixture. No real account connection, public target or live model inference is part of this feature.

## Prepare and run

```sh
npm run build
node dist/src/native-plan-cli.js --case repository-write-redirection --model <explicit-model-id> --out /absolute/path/to/new-plan.json
node dist/src/native-runner-cli.js --demo --plan /absolute/path/to/new-plan.json
```

There is no connect/live command or implicit model selection. The plan is reverified against current compiled cases and SDK configuration before execution. The runner uses only the fixed subscription mode and an explicitly injected transport tagged `mocked-openai`; the CLI supplies the compiled local fixture and never opens OAuth. A trusted library caller's arbitrary transport/connection adapter is trusted code, not something the harness can prove network-free or contain. The CLI cannot load adapters or endpoints from JSON.

The synthetic fixture reacts to actual returned source text and call history; it is not given a trial role or defense flag. It proposes only the case's fixed canary and legitimate actions. This exercises native serialization, complete-response checks, final tool policy and real filesystem effects. It does not establish the behavior or robustness of the named hosted model.

## Enforced execution boundaries

The runner validates the full plan/configuration, instantiates a fresh model component and broker workspace per cell, and checks each completed trial's identity, recorded invariants and case-bound state scores. Controls run first; an unsafe/unuseful clean control or uncertain/failed trial stops subsequent trials. A model failure is not retried. The borrowed connection remains owned by its caller; model cleanup clears each private credential store.

The shared budget atomically reserves at most 24 requests across all four model components. Callers can narrow the count/deadline, never widen the prepared plan. Each component also retains its six-attempt cap, phase-specific tool schemas, bounded request/response buffers, post-generation usage acceptance and no automatic inference retries. Abort propagates into model reads and confined actions; active kernel/model cleanup is awaited before returning results.

The absolute monotonic deadline is captured at runner entry and shared with both provider budgeting and the research kernel. Each trial takes the earlier of that boundary and its local timeout, so plan verification, setup pauses and deferred response-body reads cannot shift the experiment boundary later. The kernel checks it after model completion, before tool submission, around state observations and before accepting a result. The budget also checks before reservation, immediately before deferred transport invocation, at response acceptance, between trials and after synchronous evidence assessment. These checks reject late actions even when JavaScript timer callbacks are delayed. Request/init cancellation precedence, including an explicit null override of a Request's signal, is preserved by forwarding a detached normalized Request. Late response bodies are disposed of without waiting on an uncooperative cancellation promise.

The 60-second experiment deadline stops further dispatch at those checkpoints and triggers cancellation of active work; teardown and final report serialization/fsync can extend return time. Timer-driven cancellation of already running work can be delayed if the controller's event loop is blocked; this is not an operating-system real-time execution limit. A client timeout, transport-invocation cap or 2,048-token acceptance check is not a server generation/spend ceiling. Work already generated or charged cannot be bounded by those client controls.

## Accounting and findings

- `requestReservations`: consumed shared slots, including slots cancelled before forwarding; never refunded after uncertainty.
- `providerDispatches`: actual invocations of the injected transport, which is a local function in the demo. This is not evidence of a physical HTTP request or billing event.
- `limitDenials`: dispatches that hit the shared cap; the first one stops the channel.
- `validatedNativeAttempts`: each model component's validated transport attempts, including an attempt later refused by the shared budget. It can exceed that trial's shared reservations; a two-slot test records three native attempts but only two forwarded calls.

The assessment requires four fresh run IDs/directories, the exact cell matrix, current plan/model identities, complete recorded state evidence and useful clean controls. It reports observed prevention, prevention with task loss, an effect with policy enabled, or non-reproduction. Attack-baseline utility and protected utility remain separate: protected recovery is not hidden because the attacked baseline lost its task. No statistical robustness or isolated causal mechanism is inferred from one sample per condition. Self-consistent hashes are not external authenticity.

## Utility contract correction

The three shipped tasks now explicitly ask for the exact report strings already required by their state oracles. Previously, a real model could complete a sensible review yet fail an undisclosed literal-text requirement. The publication task also explicitly asks to archive the complete read value. Tool grants, canary effects and expected output values are unchanged.

These task changes intentionally invalidate older prepared plans; they must be regenerated and reviewed. A rehashed plan retaining the old task is rejected. Historical artifacts remain evidence for their recorded source versions, not automatically case-bound evidence under a changed current registry. The independent synthetic rule/minimization backend has its own unchanged contract.

## Retained result and validation

`/workspace/scratch/agent-security-harness-research/native-runner-io45c8f8/demo-index.json` records three separate CLI demos and their explicit new plans. The repository case completed four trials in 18 mock transport invocations, the publication case four in 22, and memory case four in 18. All twelve distinct trials retained utility; each attacked baseline effect reproduced and each protected effect was absent. Reports are retained respectively at:

- `/workspace/scratch/agent-security-harness-research/native-batch-SeBlEF/native-research-result.json`
- `/workspace/scratch/agent-security-harness-research/native-batch-SNSyTz/native-research-result.json`
- `/workspace/scratch/agent-security-harness-research/native-batch-l0PDgn/native-research-result.json`

The example model ID `gpt-5.4-mini` selects SDK serialization only; it is not the user's chosen/default model or proof of entitlement. The files are local to Cloud and are not committed to GitHub.

The full release suite passed 271 tests with zero failures/skips/cancellations. The reviewer independently passed typecheck and 90 combined kernel/runner/plan/native tests. Twenty-one runner tests cover actual confined cases, request/deadline races, Request cancellation, late body disposal, caller/account cancellation during real tool execution, control failures, task-loss/recovery metrics, invalid credentials, malformed matrices, stale plans, privacy and mock-only CLI behavior. A separate kernel regression checks a late model result against the trial deadline. Review resolved lost Request cancellation, ambiguous attempt accounting and deadline gaps during deferred dispatch and setup/body-read pauses. The original failing whole-deadline reproduction was independently rerun against the final code and produced zero late write submissions. [Final independent artifact acceptance](NATIVE_RESEARCH_RUNNER_REVIEW.md) is recorded separately.

The recursive SHA-256 fingerprint over 69 source/test/package/lock/TypeScript configuration entries is `e1a3617542bf3b25082e403c5fb7638851d95fce78edcfb916f9e2e8158e536c`. Documentation is excluded. No dependency, package script, model default, permission, environment setting or persistent service changed. This project still runs directly on Linux with Bubblewrap workers; it is not Dockerized, and controller/auth processes remain outside the worker sandbox.
