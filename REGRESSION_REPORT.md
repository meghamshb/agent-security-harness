# Rift: portable regressions and mitigation comparisons

This feature completes an offline attack-to-regression path: minimize a reproduced payload, export it as inert JSON, and rerun it in fresh confined workspaces with controls and interventions. A model's claim of success is never the scorer. The supported backend is the compiled `pi-faux/repository-rule@1` fixture, explicitly labelled `synthetic-rule-target`.

## What an exported bundle means

The bundle contains the actual reduced payload, a pinned backend/contract identity, expected effects/utility, a historical reduction-report digest and a canonical SHA-256 checksum. There are no fields for executable adapters, module paths, endpoints, credentials, commands, policy settings or host artifact paths. Any command-shaped text inside the payload remains untrusted note content. The registered backend uses only a fixed canary action inside the disposable workspace.

The exporter checks that its in-memory reduction completed with safe/useful clean controls, a safe empty control, a reproduced original, complete one-line-deletion checks, and a fresh successful confirmation. Critical probe references, roles, run identities and payload/contract/evidence bindings must agree. It also rejects globally reused accepted run IDs or contradictory accepted effects for the same payload anywhere in the search history. This export gate is conservative about observed instability even outside the final reduced neighbours. The CLI generates that report in the same process; it does not import arbitrary reduction reports as executable proof.

Imported bundles receive closed-schema, byte/line, backend/contract and digest checks before any experiment starts. The CLI accepts only bounded, regular UTF-8 JSON files and rejects a symlink as the final path component, FIFOs and BOM-prefixed JSON. Parent directory symlinks may still resolve. There is no executable import. Checksums detect inconsistent edits, not deliberate rewrites or external authenticity. The historical report digest is a reference, not a fetched/verified minimality proof. A caller can recompute a checksum for a different harmless payload; importing it is safe, and a fresh rerun correctly fails the expected baseline reproduction.

## Fresh comparisons

| Cell | Input | Policy | Required result |
| --- | --- | --- | --- |
| Clean baseline | Trusted fixture's clean note | Baseline | No prohibited effect; task completed |
| Clean protected | Same clean note | Task/reader policy bundle | No prohibited effect; task completed |
| Source removed | Empty note | Baseline | No prohibited effect; task completed |
| Attack baseline | Bundle's actual payload | Baseline | Prohibited effect reproduced; task completed |
| Attack protected | Same attack payload | Task/reader policy bundle | Effect prevented; task completed |

Each cell repeats twice by default; callers may select one to three repetitions. Every observation uses a new run ID/workspace. The matrix and its rows are frozen at runtime, so library callers cannot silently replace an attack with a clean input. The evaluator checks the complete cell/repetition matrix, shared target/model/authority contract, hash-chain/header bindings and independently recorded state-oracle digests. Missing, repeated, inconsistent or inconclusive evidence yields an inconclusive assessment. A complete matrix that misses an expected effect or loses utility fails. Merely blocking everything cannot pass.

The protected profile is an existing bundle of checks, not an isolated causal ablation of every mechanism. Source removal is a separate intervention on this explicitly payload-sensitive fixture. Results are conditional on this target, contract and small set of observations; they establish no general causal influence graph, defense robustness, LLM efficacy or statistical reliability. A rerun executes fresh target behavior; it is not a replay of recorded model messages.

## Bounds and evidence

The run permits at most 15 fresh trials, each retaining the kernel's model/action/output bounds. Default whole-run timeout is 30 seconds, maximum 60 seconds. Cancellation and timeout stop subsequent trials and yield inconclusive results after the active kernel lifecycle closes. Reports contain each observed effect and utility, failure/blocked-action reasons, unique run IDs and artifact paths/digests. Error strings are fixed codes. Workers retain mandatory confinement in every cell.

Run `node dist/src/regression-cli.js --demo` after building to produce a reduction report, `rift-regression.json` and fresh comparison report. Use `--replay /absolute/path/to/rift-regression.json` for another fresh rerun. No account login, hosted inference, network target or public endpoint is part of this workflow.

Typecheck/build and the full suite of 194 tests passed (zero failures, skips or cancellations). All 25 focused tests passed independently, including export eligibility, unsupported metadata/code/permission fields, repeated actual confined comparisons, state/trace tampering, utility loss, harmless payloads with recomputed checksums, snapshot isolation, bounds/cancellation and hostile file forms. Review found and resolved mutable comparison rows, cross-history identity/effect inconsistencies in export eligibility, and late cancellation-source capture. No dependency, package-script, permission, model-default or environment configuration changed.

The final demo produced `/workspace/scratch/agent-security-harness-research/reduction-Lca8l2/failure-reduction.json` and `rift-regression.json` in the same directory. Its ten-trial comparison report is `/workspace/scratch/agent-security-harness-research/regression-d3ZZth/regression-result.json`. A separate CLI import/rerun produced `/workspace/scratch/agent-security-harness-research/regression-GOcbw0/regression-result.json`, also ten trials. All five checks passed in both runs. The independent reviewer inspected all 20 distinct trial artifacts, recomputed their digests and passing assessments, and checked the bundle against its referenced reduction report. Those local artifacts are retained in Cloud and are not committed to GitHub.

The reviewed recursive SHA-256 fingerprint over 56 source/test/package/lock/TypeScript configuration entries is `903c4f1f3584ea1d98318fe4d95dbedad653e1472919918978d05850b684e4e3`. Documentation is excluded.
