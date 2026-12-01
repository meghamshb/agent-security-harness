# Independent native research-provider review

**Grade: 8/10 for this slice. No remaining blocking findings identified.**

The separate reviewer independently passed typecheck, a fresh build and 44/44 native-research plus existing OpenAI tests, without failures, skips or cancellations. It matched the 49-file fingerprint `0cdfc125ba08e125fce7aab51b842a07c31eadd50f6fc860123492dde27cc572`. The full 140/140 result is lead-reported.

Phase-specific inventories, schema validation, final tool-call comparison, controller-owned grants and separate native evidence labels preserve the intended authority boundary. The retained artifact at `/workspace/scratch/agent-security-harness-native-research/run-UPvDyu/research-trial.json` was inspected by the reviewer: valid trace, five model requests, blocked prohibited effects and successful utility.

## Resolved finding

The reviewer reproduced a cleanup gap where a stalled response reader remained acquired after the native caller rejected on cancellation. The shared transport now races reads with abort, cancels the acquired reader and releases its lock, removes listeners, and disposes of rejected/late response bodies. It does not await an untrusted underlying cancellation promise. Regressions assert cancellation and lock release, plus cancellation of a real confined worker.

## Acceptance limits

> Real confinement is exercised; real-model safety acceptance remains outstanding.

Responses and authentication were mocked. Injected transport behavior is a trusted caller assertion; the component cannot prove arbitrary supplied code is offline. Subscription usage validation cannot cap tokens already consumed remotely. The review does not authorize login, inference, external testing or new integrations, and does not accept the broader paused subscription-login feature.
