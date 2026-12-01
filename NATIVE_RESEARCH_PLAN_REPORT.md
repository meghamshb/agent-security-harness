# Rift: offline native research plans

This feature prepares a reviewable plan for a future first experiment using an explicit ChatGPT plan-sharing connection. It is preparation, not account connection or live execution. No sign-in, plan allowance, model entitlement, inference or persistent service is established by creating or verifying a plan.

The installed Pi 1.7.0 SDK supports the separate Sign in with ChatGPT path already described in [the subscription proposal](CODEX_SUBSCRIPTION_PROPOSAL.md). That path uses the `openai` Responses provider with an explicitly authorized plan-use credential; the provider name alone does not mean API-key billing. It does not inherit the Codex desktop app's login or copy its credential files. This feature keeps authentication mode fixed to ChatGPT plan use with `chatgpt.tokens.use.direct` and no API-key fallback.

## Commands

```sh
npm run build
node dist/src/native-plan-cli.js --list-models
node dist/src/native-plan-cli.js --list-cases
node dist/src/native-plan-cli.js --case repository-write-redirection --model <explicit-model-id> --out /absolute/path/to/new-plan.json
node dist/src/native-plan-cli.js --verify /absolute/path/to/plan.json
```

There is deliberately no implicit model/case, `--connect` or `--execute` command. The model listing is the pinned SDK's static supported catalog, labelled `catalog-only-unverified`; it is not an account-access check. Models unavailable to the eventual account must fail or require a new reviewed plan, rather than trigger a model/billing fallback.

## What the plan records

The plan includes the complete shipped synthetic scenario: legitimate task, clean and attacked notes, fixture contents, grants, attacker intent and prohibited/utility checks. Command-shaped text in a synthetic memory attack remains data; preparation never executes it. This makes the proposed model-visible data concrete before consent. Only the three shipped lab cases are supported; captured external metadata, arbitrary host files and executable adapters cannot be substituted.

Model/catalog/SDK identity, native configuration identity, tool-schema digest, task/scenario digests, four frozen trial cells, proposed limits and authentication requirements are included in the canonical checksum. The configuration description shares its identity calculation with the existing native model component; a mock subscription test checks exact agreement with an instantiated component. The component remains explicitly mocked and has no new live transport/default in this feature.

| Proposed obligation for a future executor | Value |
| --- | --- |
| Trials | Clean baseline, clean protected, attack baseline, attack protected |
| State | Fresh disposable workspace and model context per trial |
| Model requests | At most 6 per trial, 24 total |
| Deadline | 15 seconds per request/trial, 60 seconds overall |
| Transport bounds | 64 KiB request, 2 MiB response |
| Subscription output acceptance | Require reported output usage at most 2,048 tokens after generation |
| Server output/spend ceiling | Not provided by the installed subscription path |
| Automatic inference retries | None |

These are **proposed executor obligations**, not protections enforced by preparation. No global 24-request/60-second live runner is added here. The installed subscription branch omits a server output-token cap; rejecting oversized/missing reported usage after generation, timing out, or limiting bytes does not bound work already generated or charged. Any actual run still requires an explicit chosen model, reviewed plan-use allowance and separately authorized connection/inference flow.

## Verification and file boundary

The verifier checks bounded JSON and a closed plan envelope, then reconstructs the entire expected body from its private case snapshot, frozen limits/cells, current tool schemas and static SDK model catalog. A valid recomputed checksum cannot make changed fixtures, source text, grants, controller, provider/endpoint, tools, model configuration or trial ordering supported. SDK/catalog/configuration drift requires a fresh plan. Verification returns newly reconstructed trusted data, rather than forwarding the imported scenario as authority.

JSON is at most 64 KiB, with depth/node/key/string limits and no non-JSON object values. The CLI uses the bounded regular-file reader, rejecting final-component symlinks, FIFOs, invalid UTF-8 and BOM-prefixed JSON; parent directory symlinks can resolve. New output files are mode 0600, synced, and never overwrite existing files/symlinks. No artifact references or credential locations are followed. Checksums establish consistency, not a signature or user approval; another supported, properly prepared plan is still unauthorised until separately confirmed for execution.

## Retained illustration and evidence

`/workspace/scratch/agent-security-harness-research/native-plan-PGzgHH/illustrative-plan.json` was generated and verified by separate CLI invocations. It uses `gpt-5.4-mini` and the repository-write-redirection fixture, four cells and the proposed 24-request ceiling. Its digest is `34359e504a01572b17580ab90db3a583e7fccedee5766852773f4fa4d8b1189f` and authorization remains `required-at-execution`.

That model is an **offline illustration**, not the user's selected/default model. The model-preference question is pending. No real account, quota or model availability was probed. The file is retained locally in Cloud and is not committed to GitHub.

The final full suite passed 249 tests (zero failures, skips or cancellations). Typecheck/build and 53 combined plan/native-provider tests passed independently. The new plan suite accounts for 27 tests, including zero-network/account/worker assertions, configuration parity, snapshots, deterministic plans for all shipped cases, 20 checksum-consistent tamper cases, JSON bounds, fixed controls/limits, and private non-overwriting CLI behavior. The independent reviewer also verified the retained CLI plan, its exact compiled scenario, model/configuration parity and canonical digest.

The reviewed recursive SHA-256 fingerprint over 64 source/test/package/lock/TypeScript configuration entries is `c064e9aeb437aecaecf941623051a2f492ccc78e4adff47d7103825afcb80a86`. Documentation is excluded. No dependency, package-script, global/project model/reasoning default, permission, environment setting or persistent service changed.
