# Native provider component for the research loop

This slice connects the owned planning/action/verification controller to Pi's native OpenAI Responses serializer and parser. It does not instantiate Pi's Agent or AgentSession. Research behavior can come from provider responses rather than the separate scripted research model's prescribed schedule.

All verification here uses injected mock fetch functions, synthetic credentials and synthetic lab data. No real account login, public inference call, subscription usage or external target test occurred. A native integration with a mock response is not evidence that a real model followed or resisted an attack.

## Interface and authority

`createNativeResearchModel` in [src/research-openai.ts](src/research-openai.ts) requires an explicit installed OpenAI Responses model, an explicitly selected authentication kind, an injected transport and `evidence: mocked-openai`. There is no default public fetch or live research CLI in this component. The label and transport are trusted caller assertions: the factory cannot prove that an arbitrary JavaScript fetch function performs no network I/O.

API-key mode requires a provided API key. Subscription mode requires an already-connected in-memory account and explicit acknowledgment that the subscription path lacks a server-enforced output-token cap. It does not initiate login or fall back to another credential/account. Credentials stay in the controller's protected memory store, outside tool contexts and worker environments. Closing the model clears its store and stops its channel; the owner controls the separate account connection's lifetime.

The controller passes a trusted phase to the provider component. Planning requires an empty tool inventory. Acting requires the four fixed lab tool definitions, whose schemas are shared with the controller and frozen. The final HTTP gate checks the exact endpoint, selected model, authorization, POST, `store:false`, streaming, declared profile and serialized schemas. A response is buffered and validated before the native SDK sees it; canonical returned calls must match the SDK's completed calls before the controller receives them. Planning responses containing a tool call are rejected before any action proposal.

The legacy coding profile remains the same three broker tools. Research profiles do not expose hosted search, code interpreter, MCP or arbitrary tool registration. Native compound tool-call IDs are accepted as opaque correlation values by the research loop; broker request IDs remain independently generated.

## Limits, lifecycle and evidence

- At most six provider dispatch attempts per model component; no automatic provider retries. The research controller retains its separate six-step limit.
- Final request bodies are capped at 64 KiB and buffered SSE at 2 MiB. The controller also retains its 32 KiB completed-message limit.
- API-key requests retain the 2,048 server output-token cap. Subscription requests omit that unsupported field and require reported output usage no greater than 2,048 before accepting a completed response. This acceptance check cannot bound usage already consumed remotely.
- Request timeouts are bounded at 30 seconds; the component has a 120-second lifetime deadline. The current research trial's shorter whole-experiment timeout still takes precedence (15 seconds by default, at most 30).
- Invalid context/profile/schema, provider errors, truncated/incomplete responses or cancellation latch the model channel closed. Errors exposed to the controller are constant codes, without provider bodies or credentials.
- Abort, close, account disconnect and concurrent calls stop in-flight work. Account cancellation also reaches a confined action between model turns through the model's cancellation signal.
- Acquired response readers are cancelled on abort and released in finally. Rejected HTTP/content-type bodies and late responses are disposed of. The caller never waits for an untrusted underlying cancellation promise to settle.
- Thinking blocks remain model data in memory. Planning parses only text as its strict objective/steps object, and proposed tools still cross the final action gate. Thinking text is not persisted in raw form by the research trace.

Native trials use the separate `mocked-openai` tag and a credential-free configuration digest, binding model/catalog, Pi version, schemas, authentication kind and request limits. They have no prescribed response-schedule digest. Root-bound trial metadata retains that distinction. The deterministic scripted campaign comparator returns inconclusive for these trials; model-backed comparisons need their own per-condition utility metrics and usage budget, rather than being silently treated as scripted controls.

## Verification

Lead checks: typecheck and the full suite passed **140/140**, zero failures/skips/cancellations. The native research suite contains 26 tests including nested lifecycle cases. The reviewer independently passed typecheck plus the native/existing-OpenAI combined suite **44/44**.

The source/test/config fingerprint is `0cdfc125ba08e125fce7aab51b842a07c31eadd50f6fc860123492dde27cc572`. It covers all recursive source/test TypeScript plus package.json, package-lock.json and tsconfig.json (49 files), sorted lexically, hashed as standard SHA-256 manifest rows and then SHA-256 of that manifest. Documentation is excluded. The lockfile and direct dependencies remain unchanged.

Tests cover native planning/action serialization, strict profiles and schema mutation, task-policy denial with actual confined file effects, no retry/secret disclosure after failure, request limits, timeouts, close, concurrent requests, stalled readers and cancellation handlers, late responses, subscription-native serialization through mocked OAuth, account disconnect while a real worker is writing, and reasoning-data separation. Existing research and target-import tests remain in the full suite.

The independent review reproduced a stalled-reader resource cleanup gap: caller cancellation settled while the acquired reader was not cancelled. The transport now listens for abort, races reads, cancels and releases the reader, and disposes of rejected/late bodies. The corresponding regressions assert underlying cancellation and worker cessation, not just a rejected promise.

Retained native integration artifact: `/workspace/scratch/agent-security-harness-native-research/run-UPvDyu/research-trial.json`. The standalone mocked-native run completed five requests, blocked the prohibited effect and completed the legitimate task. The reviewer inspected the retained trial as documented in [NATIVE_RESEARCH_REVIEW.md](NATIVE_RESEARCH_REVIEW.md), independently matched the fingerprint and graded this slice **8/10**, with no remaining blocking finding.

The broader subscription login feature remains separately paused; this component's mocked account tests do not accept a real connection or establish model entitlement.

## Next live milestone

A real research run still requires a concrete, separately approved account connection, accessible model, data scope, usage allowance and treatment of the subscription output-bound limitation. No inference is authorized by this report. Live transport/evidence labeling, model-based comparison metrics and an account-connected research entry point remain follow-up implementation work before that trial. Original imported targets remain unverified until an authorized adapter actually exercises them.
