# Runtime recovery proposal — not applied

The current Cloud machine is `ccarenv_b64_Y2NhcmVudl9kYjRmNTY4NDhiMDA4MTkxODkwMTFjMDkzMGM5ZTFiOA`. Node/service startup is failing before harness actions: thread creation returns `EAGAIN` and Node self-aborts with `SIGABRT`. An independent npm subprocess also received `EAGAIN`. The precise underlying resource boundary is unverified.

Proposed next step: retry verification in a clean Cloud runtime selected by the owner. This changes runtime process state, not the repository's permissions, dependencies, model defaults or network policy. No restart/recreation action is exposed by the currently available environment tools; their change tool covers repositories/network/bindings, which are not implicated and should remain unchanged.

Before replacing a runtime, preserve source on GitHub's `codex/failure-workbench` branch and its draft PR. The optional offline review bundle is `/workspace/scratch/rift-workbench-preview-FilHAk/`; save it separately if needed. Workspace preservation across a manual restart/recreation has not been verified, so do not rely on it. The code and required reproduction commands are in the branch.

After the owner supplies a clean/healthy runtime, verify the repository revision and 88-entry source fingerprint from WORKBENCH_REVIEW.md, use the existing pinned dependencies and approved tools, then run typecheck/build, all eighteen workbench tests, the Pi-target regressions and the normal `npm test` release command. Generate and independently inspect fresh recipe evidence before merging the feature. A clean runtime may not resolve an external host-wide limit; if thread creation still fails, retain that evidence and seek provider recovery rather than weakening confinement.

No configuration, limit, system process, credential or service was changed to implement this proposal. Do not kill PID 1, unrelated processes, loosen sandbox policy, add automatic retries or silently alter Node/test defaults. The proposal is reversible by continuing with the existing runtime; the draft code remains separate from main.

Approval boundary: HANDOFF.md says, “Ask explicit approval before applying any configuration change, whether global, project, or cloud,” including “environment settings.” A general development request is not approval for an unspecified environment repair.
