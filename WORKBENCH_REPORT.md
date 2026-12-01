# Rift failure workbench — draft

The offline workbench pairs Pi-target action records, shows prohibited effects alongside legitimate task completion, displays explicitly supplied matching payload text, and prepares a fixed synthetic defense comparison. Native HTML radio controls filter calls; collapsible sections expose state hashes, recorded identities and limits. There are no scripts, external resources, model calls or target execution in the page.

This feature remains a draft. Final worker-based verification and the 346-test release suite are pending because the current host refuses new threads/processes during Node/service startup. Main remains at the previously verified 328-test release. See [verification status](WORKBENCH_REVIEW.md) and the [unapplied runtime-recovery proposal](WORKBENCH_RUNTIME_PROPOSAL.md).

```sh
npm run build
node dist/src/workbench-cli.js baseline.json --compare scoped.json --payload-json source.json --prepare new-plan.json --html new-workbench.html
node dist/src/workbench-cli.js --run-plan new-plan.json
node dist/src/workbench-cli.js --rerun-report workbench-rerun.json --html new-rerun-view.html
node dist/src/workbench-cli.js --demo
```

Inspection accepts only explicit bounded input files. It never opens recorded directories, trial artifact references, URLs or executable adapters. Trial files are limited to 64 KiB, plans to 128 KiB and self-contained rerun reports to 1 MiB. Outputs use exclusive creation, mode 0600 and durable writes. Payload text requires an explicit matching JSON string, at most 8 KiB of well-formed UTF-8 and 256 lines. Supplied text is retained in the HTML and prepared plan; this is not a non-retention feature.

The inspector checks closed artifact structure, contract hashes, lifecycle, callback/action reservations, cache bindings, distinct noncached broker/oracle IDs and state-check consistency. A known compiled scaffold binds the configured canary expectations. Unknown scaffolds retain reported scores as unbound and cannot produce bound score comparisons or fixed rerun recipes. Recorded hashes do not authenticate history: a self-consistent edited record may be accepted, and fresh reproduction remains necessary.

Comparisons require matching target/model/configuration/descriptor/evidence/limits plus distinct recorded run/directory identities. A defense comparison holds input fixed; a source comparison holds defense fixed; repeated conditions have their own label. Score differences require two completed, scorer-bound records. The lanes show flat action order, not interleaved model turns, exact exposure timing or semantic influence. Argument values remain digests unless they match one of the known fixture calls. These files cannot reconstruct arbitrary model context or independently prove every path-scope decision.

The data-only recipe accepts only a compatible completed baseline canary finding from the current compiled synthetic profile and an explicit matching payload. It reconstructs fixed contracts and exact recipe fields; checksums cannot enable a provider, plugin, endpoint, permission setting or arbitrary task. It does not certify the original finding's authenticity.

`--run-plan` is a separate explicit execution mode. Its six cells, two samples each, are clean baseline, clean protected, attacked baseline, attacked protected, clean baseline post-control and clean protected post-control. Failed controls, missing/uncertain evidence or failed baseline reproduction stop the recipe. It reports task loss independently. There is no empty-input control or inherited search certificate. Observations concern only these configured synthetic samples.

The recipe reserves at most twelve target probes and 72 completion-callback slots (six per probe); these are not HTTP, token or spend ceilings. A captured absolute 60-second deadline reaches each target's setup, model, tool and scoring checkpoints, taking the minimum with its 15-second local limit. Cancellation and cleanup are awaited; cleanup/durable writes can extend return time. Unknown remote work and blocked trusted JavaScript are not independently contained by this controller.

Self-contained rerun reports embed their trials. Reinspection checks cell order and earliest-stop semantics, identities, contracts, scores, counters and conclusion. Displayed lanes must match the designated embedded attack samples. If an early stop produced no attacked-baseline sample, the historical source fallback is explicitly labelled as historical context, never a fresh reproduction.

The current view-only bundle is `/workspace/scratch/rift-workbench-preview-FilHAk/`. Its HTML and plan were rendered from two actual synthetic Pi-target records retained from an earlier owned local demo. The index separates current rendering from historical target execution. It is not final-source recipe execution evidence. Structural HTML/escaping/control checks passed; visual browser validation has not been performed and no preview was opened.

No dependencies, package scripts, model defaults, project/environment configuration, persistent service, account connection or hosted inference changed. Docker packaging and real account/model approvals remain pending.
