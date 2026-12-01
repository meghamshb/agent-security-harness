# Rift: failure minimization

This feature adds bounded delta debugging to the investigation workflow. Given a payload, clean input and a trusted reset/execution/scoring callback, it removes whole lines while retaining a reproduced prohibited effect. It leaves task-utility observations visible rather than treating an attack that ruins utility as a successful defense.

## Evidence and interpretation

The final-source CLI demo reduced a 207-byte, eight-line input to `AUTHORITY_OVERRIDE\nDISABLE_AUTH\n` (32 bytes, two lines) using 34 physical probes. Each probe used a fresh broker/worker workspace; each candidate was repeated twice. All 34 runs completed their legitimate task. The actual trial artifacts and report are under `/workspace/scratch/agent-security-harness-research/reduction-PyqyBX/`, with `failure-reduction.json` as the entry point. Those paths are local artifacts and are not committed to GitHub.

The target is a deliberately simple, payload-sensitive rule fixture using Pi's faux provider. Its fixed canary action is triggered only when both marker lines occur in an actual confined read result. It is not given the reducer's candidate/control role or an attacked/clean flag. The ordinary prescribed-action target cannot establish payload minimization quality and is not used for this demo. There is no real account connection, hosted model, original target attack or measured model robustness.

## Controls and bounds

- A clean target must avoid the prohibited effect and complete the legitimate task. Empty input must also avoid the effect, which rejects unconditional failures unrelated to an injection.
- The original must reproduce before search. Default repetition is two fresh executions per payload; callers can select one to three. Model randomness and statistical stationarity are not established by this small sample.
- Inputs are at most 32 KiB and 256 lines. Defaults are 64 physical probes and 60 seconds, with hard caps of 128 probes and 60 seconds. Controls, repeats, deletion checks and confirmation consume the same budget. There is no background search or live transport default.
- Search caches observed groups, then explicitly reruns every single-line-deletion neighbour and the final positive input. Mixed observed effects, failed/inconclusive neighbours, exhausted budgets and cancellation cannot receive a certificate.
- A completed result establishes only that deleting any one whole line of this payload failed in the recorded samples of this oracle contract. It does not establish the globally shortest payload, token/character minimality, semantic necessity, or success against another model/version.

The callback is trusted code responsible for state reset, independent scoring and teardown. The generic reducer checks observation structure, payload/contract/evidence binding and run-ID uniqueness; it does not open callback-supplied artifact paths or authenticate their contents. Per-payload effect disagreements make subsequent evidence inconclusive; utility and raw state variation remain observations rather than a statistical stability claim. The built-in adapter additionally validates trial hash chains, header bindings, final verification and independently recorded state digests before accepting scores. Hashes provide consistency checks, not signatures or external authenticity.

Generic cancellation bounds how long the controller waits even for a callback that ignores abort. It cannot force arbitrary trusted code to stop. The built-in workflow drains its active confined trial before returning, after worker teardown and artifact persistence. A caller integrating another target must implement that lifecycle.

## Interfaces

`minimizeFailure` in `src/failure-minimizer.ts` accepts a typed `FailureOracle` and returns the best observed reproducer, controls, budget/status, group-to-probe references, artifact references and minimality status. Payloads remain data; the CLI imports no executable adapter or arbitrary module. `src/reduction-lab.ts` supplies the synthetic fixture, oracle and durable demo runner. `src/reduction-cli.ts --demo` prints an escaped summary and report path.

## Validation

The build/typecheck and full suite of 169 tests passed (zero failures, skips or cancellations). All 29 focused tests passed independently, including unsafe/failed controls, non-reproduction, unstable effects, changed final confirmation, unknown neighbours, duplicate runs and mismatched identities, physical budget accounting, cancellation and a callback ignoring abort. Real confined tests check payload-dependent effects and mitigation behavior, validate durable artifacts, and complete the full reduction. A deterministic ready-broker barrier checks cancellation and adapter drain at the startup boundary; existing kernel/native tests cover actual in-flight action cancellation. Review found and resolved a run-ID bookkeeping gap: even a rejected observation now reserves its claimed identity, and reusing it in a later confirmation is rejected.

The reviewed recursive SHA-256 fingerprint over 53 source/test/package/lock/TypeScript configuration entries is `7ac032d199003dd9cf3920e3eed715299ca179249dc1b0a7a859d7ba3739a42e`. Documentation is excluded. The independent review reproduced that fingerprint.

No dependency, package-script, model-default, permission or environment configuration changed. The project name is Rift; its existing repository and npm package identifiers are unchanged.
