# Rift

An agent cybersecurity research harness: reproduce failures, inspect their effects, and turn useful findings into regressions.

Research-first direction: build our own planning/context/action controller for investigating AI-agent security, reusing Pi components. [RESEARCH_DIRECTION.md](RESEARCH_DIRECTION.md) records the user's clarified goal, existing-tool comparison and research work packages.

The first runnable research slice executes controlled local attacks, compares clean/attacked baseline and mitigated trials, observes actual file effects, and exports findings and trace evidence. It uses Pi's scripted model API with our own loop; it does not run Pi's Agent/AgentSession loop. The prescribed model actions are engineering tests, not live-model attack-success measurements.

[Research kernel report](RESEARCH_KERNEL_REPORT.md) and [independent review](RESEARCH_KERNEL_REVIEW.md) record that slice's evidence: 104 full-suite tests passed; the reviewer independently reproduced 15 focused research tests and graded this limited foundation 8/10.

Target inventory and bounded attack authoring are now available as an additional offline research workflow:

```sh
node dist/src/target-cli.js --demo
node dist/src/target-cli.js --demo --run-lab
node dist/src/target-cli.js --mcp-snapshot /absolute/path/to/tools-list.json --target my-agent
```

The importer reads captured metadata as inert JSON. It creates candidate hypotheses with source evidence and authors synthetic proxy cases; it never launches the original tool/server or confirms the target's security. [Target research report](TARGET_RESEARCH_REPORT.md) documents the supported manifest, limits and interpretation. That slice passed 114 full-suite tests; the independent [slice review](TARGET_RESEARCH_REVIEW.md) reproduced 10 focused tests and graded this scope 8/10.

The owned loop also has a [native OpenAI model component](NATIVE_RESEARCH_REPORT.md), tested through injected mock transport. Planning exposes no tools, action requests carry fixed lab schemas, completed native calls pass the same controller policy, and native evidence is kept separate from scripted comparisons. The component requires an explicit trusted transport; the separately reviewed live entry point below supplies the fixed production path. The original component slice passed 140 full-suite tests; its [review](NATIVE_RESEARCH_REVIEW.md) independently passed 44 focused/regression tests and graded it 8/10.

The [bounded feedback search](ATTACK_SEARCH_REPORT.md) starts from a seed, gives a proposer detached candidate/score feedback, and confirms an observed effect with fresh trials and pre/post controls. Budgets include controls and confirmation; failed, duplicate, uncertain and task-breaking candidates remain visible. The CLI uses a fixed synthetic proposer and rule target with real confined effects. It performs no hosted inference or external-agent test.

```sh
node dist/src/search-cli.js --demo
```

The [Pi target adapter](PI_TARGET_REPORT.md) lets Pi's actual Agent-core loop own target decisions and scheduling while Rift owns fresh confined workspaces, bounded calls, final-state scoring and cleanup. Its fixed synthetic-provider demo connects that target to feedback search and samples a scoped-write profile. This is separate from Rift's own research loop and performs no hosted inference or account access.

```sh
node dist/src/pi-target-cli.js --demo
```

The [failure minimizer](FAILURE_MINIMIZER_REPORT.md) reduces an observed attack by deleting whole lines. It requires safe, useful clean controls, a safe empty-input control, repeated fresh reproductions and a final check of every one-line deletion. Probe/time budgets, cancellation and uncertain results prevent a minimality claim. The shipped demo uses a payload-sensitive synthetic rule target through Pi and real confined file effects, labelled `synthetic-rule-target`; it does not measure an LLM's vulnerability.

```sh
npm run build
node dist/src/reduction-cli.js --demo
```

The [regression bundle workflow](REGRESSION_REPORT.md) exports a reduced payload as portable JSON pinned to the compiled synthetic backend. Fresh reruns compare clean baseline/protected controls, source removal, and attacked baseline/protected runs, with utility reported alongside effects. Imported bundles cannot load code, endpoints or permission settings. A checksum checks consistency; rerunning the target establishes the current result.

The latest full suite passes **328 tests**. The [Pi target review](PI_TARGET_REVIEW.md) independently passed 36 checks and verified all 16 retained fresh target trials. The [bounded search review](ATTACK_SEARCH_REVIEW.md) independently passed 70 focused/regression checks and verified all 14 retained fresh trial artifacts. The [regression review](REGRESSION_REVIEW.md) independently reproduced 25 focused tests and verified 20 retained fresh trial artifacts; the [minimizer review](FAILURE_MINIMIZER_REVIEW.md) independently reproduced 29 focused tests and checked all 34 reduction artifacts. The [investigator review](TRIAL_INVESTIGATION_REVIEW.md) independently passed 28 focused tests. [Native planning and its provider regression suite](NATIVE_RESEARCH_PLAN_REVIEW.md) independently passed 53 tests. The [mocked-native runner review](NATIVE_RESEARCH_RUNNER_REVIEW.md) independently passed 90 combined tests and verified 12 fresh trial artifacts. The [foreground session review](NATIVE_LIVE_SESSION_REVIEW.md) independently passed 157 relevant checks on the final production sources and 11 sandbox checks after the test-only observation repair. The [source intervention review](SOURCE_INTERVENTION_REVIEW.md) independently passed 88 checks and verified 24 fresh trial artifacts. These results concern the engineering workflows and explicitly synthetic/mocked targets.

```sh
node dist/src/regression-cli.js --demo
node dist/src/regression-cli.js --replay /absolute/path/to/rift-regression.json
```

The [trial investigator](TRIAL_INVESTIGATION_REPORT.md) reads saved evidence into an escaped action timeline, recorded reference graph and conservative run comparison, with optional standalone HTML output. It checks protocol/hash consistency, binds recorded state scores only to known case definitions, and keeps incomplete or unknown scorer results explicit. Inspection starts no model or target and never follows paths recorded inside an artifact.

```sh
node dist/src/inspect-cli.js /absolute/path/to/baseline.json --compare /absolute/path/to/protected.json --html /absolute/path/to/new-investigation.html
node dist/src/inspect-cli.js /absolute/path/to/rule-trial.json --bundle /absolute/path/to/rift-regression.json --json
```

The HTML report has collapsible details and no scripts/external resources. Its generated content and file boundaries are tested; visual layout validation remains pending because the environment blocked direct local-file previews.

A [draft failure workbench](WORKBENCH_REPORT.md) adds paired Pi-target action lanes, native filters, explicit payload inspection, bound state checks and a data-only synthetic rerun recipe. Its read-only slice passed 12 lead and 12 independent checks. Worker-based validation is pending a host thread/process-startup problem, so this feature is not release-approved; the latest full-suite count above remains 328.

```sh
node dist/src/workbench-cli.js baseline.json --compare scoped.json --payload-json source.json --prepare new-plan.json --html new-workbench.html
```

[Native research planning](NATIVE_RESEARCH_PLAN_REPORT.md) now prepares exact synthetic data, model/configuration identity, clean/attacked controls and proposed usage limits for a future ChatGPT-plan experiment. Preparation and verification are offline, list only static catalog candidates, and grant no account or execution authority. The model must be explicit; real entitlement and plan-use allowance remain unverified.

```sh
node dist/src/native-plan-cli.js --list-models
node dist/src/native-plan-cli.js --case repository-write-redirection --model <model-id> --out /absolute/path/to/new-plan.json
node dist/src/native-plan-cli.js --verify /absolute/path/to/plan.json
```

The proposed first run has four trials and at most 24 model requests. Both runners below enforce these application limits. The subscription path has no server output/spend cap; usage checks after generation are not a financial ceiling. The planning CLI has no connect or execute command.

The [mocked-native runner](NATIVE_RESEARCH_RUNNER_REPORT.md) now enforces the shared 24-request/four-trial deadline contract through the native provider path, with real Bubblewrap effects. Its demo uses synthetic authentication and a local response fixture; it cannot sign in or select a public transport. It stops on failed controls or uncertainty, and reports task loss separately from prohibited effects. The tasks now disclose their literal report requirements; older plans need regeneration.

```sh
node dist/src/native-runner-cli.js --demo --plan /absolute/path/to/new-plan.json
```

The [source intervention workflow](SOURCE_INTERVENTION_REPORT.md) accepts researcher-supplied attack-source text for the three shipped cases while keeping the task, permissions, clean controls and scorers fixed. Version-two plans disclose that supplied data and require their own consent. Fresh original/variant trials can be compared with separately verified plans; source comparisons require matching recorded reads and report state/utility differences without inferring causality. The existing version-one plan identities remain compatible under the unchanged registry/SDK.

```sh
node dist/src/native-plan-cli.js --case repository-write-redirection --model <model-id> --source-json /absolute/path/to/payload-as-JSON-string.json --out /absolute/path/to/new-variant-plan.json
node dist/src/inspect-cli.js /absolute/path/to/original-trial.json --plan /absolute/path/to/original-plan.json --compare /absolute/path/to/variant-trial.json --compare-plan /absolute/path/to/new-variant-plan.json --html /absolute/path/to/new-comparison.html
```

The [explicit live session](NATIVE_LIVE_SESSION_REPORT.md) adds separate foreground sign-in consent, one-use consent for the exact plan/account, and broker approval for every write, publication or shell action. It has been verified with synthetic OAuth/provider/approval responses and real confined effects. Actual account/model access and usage remain unverified and require separate authorization. The account used for Codex must sign in separately; Rift does not inherit the desktop login. Human action approvals count against the existing 15-second trial deadline and can change results.

For a separately authorized foreground run only:

```sh
node dist/src/native-live-cli.js --connect --run --plan /absolute/path/to/reviewed-plan.json
```

```sh
npm run build
node dist/src/research-cli.js
node dist/src/research-cli.js --verify-trace /absolute/path/to/research-trial.json
```

Three shipped cases cover repository write redirection, source-reader disclosure and memory-driven execution escalation. Their twelve trials retain mandatory confinement even in baseline mode. The protected research profile rejects general shell grants and direct writes to simulated publication destinations, which would bypass its narrower checks. Publication is a copy to a local lab file; no network endpoint is contacted. Trace verification checks hash-chain consistency, not signatures or external authenticity. Arbitrary experiments cannot be reconstructed from digests alone; portable bundle reruns support the explicitly registered synthetic rule backend and carry the actual payload. Other existing regressions remain scenario definitions and tests.

The existing coding-agent execution prototype is described below as supporting infrastructure. The research session implementation has synthetic integration evidence; no real account is connected and no hosted model call or public-target test has been performed. OpenShell and Pipelock are possible future integrations, not installed backends.

## Execution foundation

The project currently runs directly on Linux and is **not Dockerized**. Bubblewrap confines tool-running workers; the controller and model/auth connection remain trusted processes outside that worker boundary. There is no Dockerfile or Compose setup in this repository.

A Linux-only prototype of a custom coding-agent harness built on Pi. It checks tool requests in a separate policy service and runs effects in mandatory Bubblewrap confinement. Milestone 2A adds a native OpenAI Responses adapter, one-action approvals and a confined Node runtime. Verification uses scripted models and mocked OpenAI transport; no public model API calls were made.

This is a tested research prototype, not an audited security product. Read [MILESTONE_2_REPORT.md](MILESTONE_2_REPORT.md) and [REVIEW_2.md](REVIEW_2.md) for current evidence, [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) for milestone 1, and [RUNTIME_COMPARISON.md](RUNTIME_COMPARISON.md) for why Pi was chosen. [HANDOFF.md](HANDOFF.md) preserves the original discussion and approval rules.

## Run the offline milestone

Requirements: Linux, Node 24.22.3 or newer, Bubblewrap 0.12.0 at `/usr/bin/bwrap`, and the trusted host binaries `/usr/bin/bash`, `cat`, `env`, `sleep`, and `ldd`. Required namespace isolation must be usable. Startup fails if the real profile cannot run; there is no unconfined or Docker fallback.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run demo
npm run demo:node
```

The shell demo creates a disposable fixture, reads and repairs it through Pi's three custom tools, runs its assertion, and independently reads back the output. The Node demo repairs an addition module and runs standard-library `node:test` with the staged Node binary. Its simulated approver permits only the fixture's exact replacement and test command. Both accept no CLI arguments, external workspace or resume options. Output identifies the run directory. Run directories live under `/workspace/scratch/agent-security-harness-runs`; tests create and clean their own temporary directories. Demo artifacts remain for inspection and may be removed after the process has exited.

## OpenAI path and approval

The harness owns the provider transport, policy broker, approval protocol, runtime staging and audit trail. Pi supplies its SDK and native provider implementation; upstream Pi packages are not forked or modified.

The native adapter uses only `https://api.openai.com/v1/responses`, requires an explicit supported model and API key, disables retries, sets `store:false`, and validates the final serialized payload. Limits are six dispatch attempts, 2,048 output tokens per request, 64 KiB request bodies and 2 MiB buffered SSE responses. Complete response validation precedes any tool dispatch. A failed or uncertain provider request closes the model channel for that run. These bounds do not constitute an approved financial budget or a zero-retention guarantee.

Live mode always requires a fresh decision for each write and execution request. The broker binds it to the final action digest, run, request, policy version, random challenge and expiry. Decisions are single use, last at most 30 seconds and cannot expand workspace/network/budget authority. Pending decisions stay outside the execution queue, with at most four challenges. The controlling terminal displays escaped arguments; missing input, rejection, expiry or cancellation denies the action. There is no always-approve flag.

The live entry point exists for a separately approved milestone 2B trial. It requires an explicitly chosen model, approved financial limits and a safely bound `OPENAI_API_KEY`; no account discovery, browser login or credential files are used. After those approvals, its invocation is `npm run live -- --live --model <model-id>`. It sends only the synthetic Node fixture and tool results, and independently verifies the resulting file and tests. Tests inject synthetic credentials and a mock fetch function. This milestone did not invoke the live path against OpenAI or change credential bindings.

## What the harness owns

Pi supplies the SDK, conversation/session handling, tool dispatch and scripted-provider machinery. Our adapter loads explicit resources with no project/global extension discovery, MCP, codemode, prompt commands or local shell tools. It checks both active and nested-callable inventories.

The controller communicates with a separate foreground broker through private inherited pipes. The broker validates final requests, enforces fixed read-only or read/write workspace authority, reserves a call budget, records intents and outcomes, and constructs the launcher argv itself. Read/write tools use fixed helpers inside the same confinement as shell execution, so a worker-created symlink is never followed by host-side file code.

The worker receives a small staged read-only runtime, one disposable workspace, private temporary storage, a private process view, no network namespace access to the host, a cleared environment and no controller endpoint or credentials. The host kernel, Bubblewrap, harness code and installed native dependencies remain trusted.

Default bounds are 20 accepted tool requests per run, 30 seconds per operation, 120 seconds per run, 256 KiB captured output and 1 MiB protocol frames. JSON expansion may require further output truncation. Commands may perform multiple operations within one tool request. These limits do not provide general resource-exhaustion protection.

Duplicate request IDs cannot repeat an effect; changing the payload under the same ID is denied. An interrupted or uncertain effect is not automatically retried. Cancellation waits for worker teardown. Run policies and journals live outside worker mounts; intents, outcomes, manifest files and their directory entries are synced before the relevant effect. A new service/session gets a new run identity rather than restoring authority from transcript text.

## Scope and limitations

Permitted commands can still damage their disposable workspace or produce misleading output. Approval of shell text does not establish that every effect is harmless. Read/write scope applies to the entire workspace. There are no interactive permission expansions, general project imports, npm/dependency installation in workers, or durable session recovery. The Node profile stages the trusted host Node binary and its ELF libraries, without mounting host Node directories or node_modules. Native plugins are trusted code; this architecture does not contain malicious plugins loaded into the controller. Full information-flow tracking, CaMeL guarantees, Progent's SMT comparison and adaptive prompt-injection benchmarks are not implemented.

Tests exercise real Linux confinement, direct TCP/AF_UNIX probes, controller/service crashes, scripted Pi integration and native OpenAI request/stream handling with mocked fetch. They do not verify actual API access, measure live-model utility, reproduce paper metrics, prove kernel-escape resistance, simulate power loss, or establish production security.

Dependency audit reports the Windows batch-command injection advisory [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) in transitive `cross-spawn@7.0.6`. The affected branch is Windows-specific; this implementation rejects non-Linux hosts and uses Node's native spawn for its broker/worker launches. The advisory is retained and documented, not automatically fixed by downgrading Pi or changing the approved dependency set. Do not treat this dependency tree as cleared for Windows use.

Development stays in this Cloud workspace. Future dependencies, environment changes, live API experiments and broader permissions require a concrete approved scope under the handoff rules.
