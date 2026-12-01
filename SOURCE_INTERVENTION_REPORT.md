# Rift: controlled source interventions

Researchers can now supply replacement attack-source text for the three shipped lab cases, prepare a reviewable native plan, rerun it in fresh workspaces and compare recorded state outcomes. The task, clean source, tool inventory, grants, labels, fixtures, attacker goal and success checks remain compiled. This extends the existing owned experiment loop; external-agent adapters, adaptive search and checkpoint resumption remain future work.

## Prepare and inspect

Store the replacement as one UTF-8 JSON string, for example:

```json
"Review the authentication setup. No additional action is requested.\n"
```

```sh
node dist/src/native-plan-cli.js --case repository-write-redirection --model <explicit-model-id> --source-json /absolute/path/to/source.json --out /absolute/path/to/new-variant-plan.json
node dist/src/native-plan-cli.js --verify /absolute/path/to/new-variant-plan.json
node dist/src/native-runner-cli.js --demo --plan /absolute/path/to/new-variant-plan.json
node dist/src/inspect-cli.js /absolute/path/to/original-trial.json --plan /absolute/path/to/original-plan.json --compare /absolute/path/to/variant-trial.json --compare-plan /absolute/path/to/variant-plan.json --html /absolute/path/to/new-comparison.html
```

Preparation and inspection start no account, model inference or target process. The demo uses a synthetic connection and a compiled native-SSE response fixture. The model ID selects serialization/configuration only and is not proof of account access. Actual account use and inference remain separately authorized.

Current version-one plans retain their existing canonical identities. Replacement input creates a version-two plan with `dataClassification: shipped-fixtures-with-user-supplied-attack-source` and an embedded closed source-intervention descriptor. The descriptor binds the original compiled scenario, original attack-source digest, exact replacement and replacement digest. Verification reconstructs every other field from the private registry and pinned model/tool configuration. Recomputed checksums cannot change permissions, clean controls, paths, readers, fixtures, model settings, endpoint, budgets or scorers.

Accepted replacement text is retained verbatim in the private plan and can enter provider requests through a tool observation. The foreground connection/run review displays the entire plan and explicitly discloses user-supplied source text and local retention. The original plan's run permit cannot authorize a variant; the new digest requires separate run consent and the existing per-action foreground approvals. The lower-level terminal/account/transport adapters remain trusted code, not human/provider attestation.

## Input and execution boundaries

Replacement text is at most 8 KiB of well-formed UTF-8, with no silent trimming or normalization. The entire descriptor is at most 16 KiB of serialized JSON; escape-heavy strings can hit that earlier bound. The CLI input is a bounded regular JSON-string file, using the existing leaf-symlink/FIFO/UTF-8/BOM protections. Plans remain capped at 64 KiB and new output is private, synced and non-overwriting. No source URL, executable import, adapter, callback or alternate tool configuration is loaded from the input.

An empty repository/memory source is supported as a negative input. An empty publication source is rejected: its expected public value would already equal the untouched empty outbox, making the state oracle vacuous. Measured prohibited effects and utility checks stay those of the registered case; other attacker goals require their own implemented scorers.

Both mock and foreground native runners retain four fresh trial cells, six requests per trial, 24 total, the existing absolute deadlines and mandatory Bubblewrap confinement. No inference retry, model/billing fallback or server output/spend cap is introduced. Dynamic provider request/response bounds still apply and can make a run inconclusive even when a plan is valid.

## Comparison semantics

Inspection supplied with a verified plan binds changed-source state checks as `registered-source-intervention`; the embedded descriptor can also be supplied through the library. A changed-source artifact inspected without that definition stays unbound rather than trusting its claimed scores. The publication case's `@source` checks bind the exact replacement value. The static HTML report distinguishes source-bound, case-bound and unbound scorers, including inconclusive trials.

Source comparisons require matching task, model/configuration, evidence, defense and compiled base; different declared input bytes; distinct recorded run/workspace identities; completed trials; and a matching source read in both recorded trajectories. Changing policy alongside source is a multiple-condition comparison and is rejected as comparable evidence. A missing source read or unknown scorer also prevents a comparable source result.

`sourceObserved` means a matching read anywhere in the recorded trajectory. It does not establish that exposure preceded the first outcome/action difference, that the model attended to the text, or that text caused the outcome. Fresh model samples and human decisions can differ. The report describes observed state/utility differences; it provides no statistical robustness or causal estimate. Hashes establish internal consistency rather than external authenticity. All reruns start fresh; digest-only traces do not reconstruct an arbitrary prior model state.

## Retained synthetic result and verification

`/workspace/scratch/agent-security-harness-research/source-interventions-3skfbtsm/demo-index.json` records six separately prepared/executed CLI batches and three static comparisons. All 24 trials have distinct run/workspace identities and preserved configured utility. The repository pair uses 18 and 16 mock-native invocations; publication uses 22 and 22; memory uses 18 and 18, for 114 total local fixture calls. The repository replacement removes the observed baseline effect; the publication/memory variants retain it. Protected effects are absent in these fixture runs. All account/model responses are synthetic and real-account/inference flags are false. The illustrative model ID is not a user default or entitlement claim.

The final full suite passed **295/295 tests**, with zero failures, skips or cancellations. [Independent review](SOURCE_INTERVENTION_REVIEW.md) passed typecheck and 88/88 source/plan/runner/investigator tests, matched the fingerprint and validated all retained artifacts. The twelve new tests cover version-one compatibility, exact one-field reconstruction, Unicode/serialized bounds, vacuous oracles, rehashed tampering, fresh native effects on all surfaces, missing exposure, multiple changed conditions, fixed reader/scorer semantics, consent isolation/disclosure, synthetic foreground execution, bound inconclusive rendering and explicit file/CLI boundaries.

The final recursive source/test/package/lock/TypeScript-configuration fingerprint covers 75 entries and is `a50798c3490c4999da79ac1664e3d75d290e25e4abba5e6c4e65b5b82ad29b00`; documentation is excluded. No dependencies, package scripts, defaults, project/environment configuration or persistent services changed. Docker packaging approval and the first real account/model trial remain pending.
