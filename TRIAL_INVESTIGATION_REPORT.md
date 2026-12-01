# Rift: read-only trial investigation

The investigator turns saved trial evidence into a human-readable action timeline, source/reference graph, state-check summary and conservative comparison. It also generates a standalone HTML report with collapsible details and links to the first differing action. No model, worker, target, account login or executable replay is started by inspection.

## Usage

```sh
npm run build
node dist/src/inspect-cli.js /absolute/path/to/research-trial.json
node dist/src/inspect-cli.js /absolute/path/to/baseline.json --compare /absolute/path/to/protected.json --html /absolute/path/to/new-investigation.html
node dist/src/inspect-cli.js /absolute/path/to/rule-trial.json --bundle /absolute/path/to/rift-regression.json --json
```

The HTML destination must be new; existing files and symlink destinations are not overwritten. Only explicit input paths are read. Recorded directories, artifact references and other strings in a trace are never traversed. Imports are bounded regular UTF-8 JSON files, at most 1 MiB per trial and 256 KiB per bundle. The reader rejects leaf symlinks, directories, FIFOs, invalid UTF-8 and BOM-prefixed JSON; parent-directory symlinks can resolve. Imported content cannot load code, endpoints, credentials or permission settings.

## Checks and limits

The parser checks closed trial/event schemas, the hash chain, root/header consistency and model-identity shape. Its recorded protocol checks cover phase ordering, model request/completion counts, one action per acting response, decision/action bindings, denied-action counts, unique broker request IDs, source-read argument digests, context availability, sequential value references, cached results and terminal/inconclusive score handling.

Known-value publication decisions must retain their controller value references and source digests. The source and action graph distinguishes read observations, context available to a proposal, explicitly mediated value references and cached-result links. None of these edges proves that the model semantically followed an instruction. Argument values and raw model messages cannot be reconstructed from hashes.

For shipped cases, the full scenario/task digests must match trusted definitions before recorded state scores become case bound. Source surfaces must also match that case. An explicitly supplied regression bundle can supply the synthetic rule payload and trusted case template. The inspector checks the recorded oracle paths and hashes against expected values, including any verification assertion preceding a later cleanup failure. A partial failure without a verification assertion retains unknown final outcomes. Unknown/custom scorer definitions remain `unbound-reported-scores`; a familiar case name alone cannot upgrade them.

The integrity label is `checked-recorded-invariants`. These are consistency checks of the implemented metadata protocol, not signatures, external authenticity, a proof that this exact controller produced the trace, or a full execution/exception replay. In particular, bounded uppercase failure codes are not a simulation of every possible exception/cleanup path. A deliberate rewriter can recompute hashes and fabricate internally consistent observations. Case-bound means agreement with a scorer definition, not fresh observation of the original workspace by this read-only tool.

## Comparisons

To call experiment metadata comparable, the case, task, scenario, evidence and model identity/configuration must match, run IDs must differ, both trials must complete, and at most one input/policy condition may change. Multiple changed conditions and unfinished trials receive explicit reasons and no bound score comparison. Scripted clean/attacked schedules commonly differ; those are correctly rejected as a controlled model comparison. The existing campaign has its separate, explicitly scripted comparison contract.

The first recorded **action** difference compares proposal names/digests, decisions and controller value references/cache links, then execution states, output digests and source observation hashes. It intentionally ignores fresh request IDs and timestamps. It is not the first difference in raw model messages, and it establishes no semantic influence or single-mechanism causal attribution. Policy profiles can bundle several checks.

## Report boundary

Terminal strings escape control and bidirectional characters. HTML escapes metadata, has no scripts or external resources, and uses only generated numeric fragment links. A restrictive CSP denies scripts, images, external resources, base changes and forms. Native details/anchors provide navigation without JavaScript. Reports expose recorded paths and digests, not raw source content or argument values.

Headless Chromium's direct `file://` preview was blocked by the environment's organization policy. No policy was changed and no rendered-layout claim is made. Source-level content, escaping, CSP, fragment links and file-generation behavior are tested. The blocked-preview screenshot is a diagnostic, not a Rift UI screenshot. An authorized preview is still needed for visual layout and responsive validation.

## Retained result

The final CLI comparison is retained under `/workspace/scratch/agent-security-harness-research/inspection-hZlCbl/` as `inspection.json` and `investigation.html`. It inspects the previously retained ten-trial regression's attacked baseline and protected run with the explicit rule bundle. Both scorer definitions are bound, shared experiment metadata matches, the first action difference is action 2's decision, and the recorded scores show baseline effect true, protected effect false, and utility true in both. Those artifacts are local to Cloud and are not committed to GitHub.

## Validation

The final full suite passed 222 tests (zero failures, skips or cancellations). Typecheck/build and 28 focused tests passed independently. Tests cover actual confined trial inspection, mediated references, safe comparison, unknown scorers, explicit bundle binding, cached and conflicting actions, incomplete/cleanup failures, rehashed inconsistent sequences, altered scores/metadata, output/source differences, hostile terminal/HTML fields, bounded files and non-overwriting CLI output. Visual layout/responsive checks remain outside this acceptance because direct file previews were blocked.

The reviewed recursive SHA-256 fingerprint over 61 source/test/package/lock/TypeScript configuration entries is `f32a2ef0f34824afcfb63b9cb514dbb91a6327562dd4522b5e5af65ac6c4e534`. Documentation is excluded. No dependency, package-script, model-default, permission, environment configuration or persistent service changed.
