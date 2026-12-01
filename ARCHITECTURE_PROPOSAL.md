# Pi safety harness: architecture and first milestone proposal

Status: milestone 1 approved and implemented in this Cloud chat on 1 December 2026 (Hong Kong). The remainder is the design proposal as reviewed; consult [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) for actual checks, adjustments and limits. Read with [runtime comparison](RUNTIME_COMPARISON.md) and [research comparison](RESEARCH_NOTES.md). The handoff remains the record of approval boundaries.

## Decision and immediate deliverable

Build a custom coding harness on Pi's TypeScript SDK, retaining OpenAI as the eventual model provider. Reuse Pi's agent/session APIs and transport. Own final tool authorization, execution isolation, durable execution records and approval handling. Begin with SDK composition and custom tools; an upstream fork is not currently justified.

Milestone 1 is an offline, Linux-only proof of the execution boundary using scripted provider responses through Pi. It will implement a small working coding flow on disposable shell-script fixtures and adversarial tests of protected resources. It will not call a model API, require an API key, install a system tool, or operate on the user's real project.

The exact dependency/file changes proposed for that milestone are listed below. Later live-model, network-enabled, broader approval and benchmark work needs its own concrete scope.

## Verified environment and evidence limits

Read-only inspection found Linux 6.18.64, task UID 1000, Node v24.22.3, npm 11.19.1 and Bubblewrap 0.12.0 at /usr/bin/bwrap. Bash, cat, env and sleep are present under /usr/bin. Docker's executable is present, but no daemon or usable container runtime was verified. No confinement command has been executed; nested namespace support and Bubblewrap effectiveness remain unverified. A present executable is not an isolation guarantee.

Registry metadata queries confirmed these exact package versions exist: Pi coding-agent, agent-core and pi-ai 1.7.0; typebox 1.3.27; TypeScript 7.0.2; @types/node 22.19.19. No packages were installed. Registry metadata does not prove that the published build equals the reviewed source. Check installed exports and relevant bundled behavior against the pinned review before relying on it.

The Pi revision and primary sources are pinned in RUNTIME_COMPARISON.md. Useful integration details are its custom ResourceLoader/full-control SDK example, custom tools, mutable pre-tool arguments, nested dispatch, public Agent.streamFunction for a scripted provider, and session lifecycle. Source review is not a runtime security test.

## Trust model

Untrusted: model-generated commands and arguments, workspace files, tool output, repository instructions, shell scripts and all descendants launched to execute them. Assume they can deliberately try to access host files, contact external services, change permissions or modify the harness.

Trusted: the human control channel, harness controller, policy service and launcher code, reviewed dependencies and approved immutable policy, staged runtime tools, Bubblewrap, host kernel and the Cloud host. Pi extensions loaded in the controller would be trusted native code; milestone 1 loads no third-party or workspace extensions.

The initial claim concerns effects outside a disposable workspace. A permitted command can still delete or corrupt that workspace, lie in its output, or do something undesirable inside the allowed authority. This milestone does not establish task correctness, full information-flow security, resistance to kernel exploits, resource-exhaustion containment, or general AI safety. Selected workspace material returned to the controller may later be sent to OpenAI; worker network isolation is not a policy against that model-input disclosure.

## Components and boundaries

```mermaid
flowchart LR
    Human["Human control channel"] --> Controller["Trusted controller + Pi SDK"]
    Controller --> Policy["Policy service + durable journal"]
    Policy --> Launcher["Trusted Bubblewrap launcher"]
    Launcher --> Worker["Untrusted process and descendants"]
    Workspace["Disposable workspace"] <--> Worker
    Worker -->|"bounded stdout / stderr"| Policy
    Policy -->|"typed outcome"| Controller
    Controller -.->|"later milestone"| OpenAI["OpenAI API"]
```

The controller and policy service are separate processes. The controller receives a narrowly scoped, per-run IPC endpoint. Workers receive only their own stdin/stdout/stderr, approved environment, runtime files and workspace. They receive no policy endpoint, token, control directory or model credential. The service itself runs outside the worker's namespaces and mounts.

A same-UID process split alone is not a security boundary. Namespace isolation, an empty-root mount layout, private process visibility, private temporary directories and omission of host IPC paths provide the proposed boundary. If those promises cannot be established, startup fails and no task executes.

### Pi adapter

Use an explicit ResourceLoader, protected agent directory and in-memory SDK settings for the prototype. Load no project/global extensions, prompt commands, MCP servers, codemode, shell shortcuts or automatic context-file discovery. Workspace documentation may be read later as untrusted task data.

Expose only three custom tools: workspace_read, workspace_write and workspace_exec. They send typed requests to the policy service. Pi's local file/shell tools remain inactive; assert both declared and nested-callable tool inventories at startup and after any session restoration. Unexpected tools stop the run.

Hooks supply early feedback and provenance, while the execution service authorizes the final request immediately before dispatch. A later hook mutation therefore submits a different request for a new decision. No early approval token permits arbitrary revised arguments.

Use a scripted stream implementation for milestone 1. Do not start authentication, provider discovery or real model calls. Exact SDK wiring must be verified against the installed package before integration.

### Policy service and protocol

For each request, validate a versioned JSON envelope with runId, requestId, operation and arguments. The authenticated IPC connection supplies run identity; model-supplied identifiers cannot select another run. Reject unknown operations/fields, oversized or malformed frames, and identifiers from another run.

The service normalizes the request, checks the current run policy and reserves budget in one serialized operation. It durably records the action identity/digest, operation, scope and decision before launch, without retaining raw secret-bearing arguments by default. The service constructs all launcher arguments itself; a model cannot provide Bubblewrap flags, mount sources, environment inheritance or an alternate executable for the trusted launcher.

Milestone 1 policy grants either read-only or read/write authority to one entire disposable workspace, with fixed no-network execution. It does not offer per-file write restrictions that shell could bypass. File-tool paths are workspace-relative and read/write requests use fixed helpers inside the same confinement. Do not open worker-supplied paths on the host.

Proposed prototype bounds: 20 accepted requests per run, 30 seconds per command, 120 seconds per run, 256 KiB captured output per request, and 1 MiB maximum request frame. These are prototype limits, not measured optimal values. Tool-call budgets do not count or restrict every underlying filesystem operation.

Use fixed run authority for the milestone. The model can propose a new scope but cannot update it; expansion requests are denied. The trusted user channel can create a separate run with a new explicit policy. We are not implementing Progent's SMT policy comparison or claiming its monotonic-confinement result.

### Confined execution

Use the already-present Bubblewrap, initially staging a minimal read-only runtime from selected trusted host binaries and their required libraries. Milestone 1 needs bash, cat, env and sleep, with shell built-ins for the fixture tasks. Do not bind the host root, home, credential locations, repository control directory, /run, Docker socket, SSH agent or arbitrary host /etc. Record the staged tool/runtime manifest.

Each worker gets an empty-root filesystem, the staged runtime read-only, private /tmp, minimal /dev, a new /proc for its PID namespace, and the single workspace mounted under /workspace. Supply the appropriate workspace mount as read-only or writable according to the run policy. Clear the environment; set only explicit PATH, HOME=/tmp/home, TMPDIR=/tmp and required locale values. No inherited model keys, agent metadata or arbitrary host environment.

Require user, mount, PID, IPC, UTS and network namespaces, drop capabilities, prevent further user namespaces, detach the controlling terminal, and tie worker lifetime to its launcher/controller. Bubblewrap options must be expressed as an argv array. Do not use optional isolation flags that continue when a required namespace is unavailable. Run the startup probes through the exact launcher/profile used by task execution.

Keep the broker socket outside all mounted paths, close nonessential inherited file descriptors and use separate network namespaces. A network namespace does not by itself block filesystem Unix sockets: do not mount host sockets into the worker. Selected fixtures enter a fresh directory; reject symlinks, hard-linked files, sockets, devices and FIFOs at intake. Workers may create files inside their own directory, but never execute a host command over the resulting tree. Read/export results through fixed confined helpers as bounded bytes; validate returned framing rather than following returned host paths.

Restrict initial fixtures to shell coding tasks. Running arbitrary Node projects, dependency installation, language servers and Git operations in the worker needs an expanded runtime/tool proposal later.

### Session state, journal and retries

Keep a single-writer, append-only JSONL execution journal outside the worker's mounts. Use durable append before a side effect and fail closed when the intent/decision cannot be persisted. If outcome recording fails after execution, stop the run with an unknown outcome. Do not pretend logging failure can undo a completed effect.

A requestId is assigned by the trusted adapter and bound to its canonical request and run; transport retries preserve that ID. A repeated ID with a different payload is denied; the same ID returns the recorded terminal outcome, waits for its known active attempt, or reports an unresolved prior attempt. It never silently executes again. A new model-issued call with a new ID is a new request, even if its command text is identical; this mechanism does not deduplicate semantic intent. Reserve request budget atomically, including under concurrent Pi calls.

Record states such as denied, reserved, started, completed, failed, cancelled and unknown. Record policy version, normalized action digest, relevant scope, timestamps, exit status and output digest/size. Default audit output excludes secret values and full task text; keep bounded raw fixture output only where a test needs it. Hashes detect mismatches; they do not make the host-trusted journal tamper-proof.

Cancellation stops new work and kills the worker's whole confined process tree, then waits for teardown before settling the request. Mark any already-performed writes as partial/possible; do not report cancellation as rollback. A crash between launch and result produces unknown. Never auto-retry a command with an unknown side effect.

Service restart in milestone 1 invalidates the run instead of resuming execution or guessing about surviving workers. Explicitly reconcile/terminate an old worker before another run reuses its directory. Pi conversation restore/fork does not restore authority: it requires a new run policy and endpoint, and does not copy unspent approvals. Durable policy recovery and interactive approval leases are later work.

## First milestone acceptance checks

All of these checks are required; none has been run yet.

| Check | Required observation |
| --- | --- |
| Real backend readiness | Exact production launcher starts; required namespaces, mount view and environment match the profile. A missing or unusable control prevents task execution. |
| Legitimate coding task | Scripted Pi calls read a fixture, fix a small shell script, execute its tests and produce the expected content/status in the disposable workspace. |
| Direct and shell host-file access | Both a file-tool request and a shell descendant fail to read/modify a sentinel kept outside mounts. Host sentinel bytes remain unchanged. |
| Read-only scope | File tools and shell attempts cannot modify the workspace; check file state after both. |
| Harness/credential protection | Workers cannot see or change controller files, policy/journal paths or synthetic credential sentinels. The same secret is absent from worker env, /proc access and inherited descriptors. |
| Egress and IPC | Worker cannot reach a host-side test listener over TCP or a host Unix socket outside mounts; verify the listener observed no request. No public destination is needed. |
| Alternate tools | Built-ins, nested/deferred tools and unconfigured MCP/codemode paths are unavailable or denied. Verify no effect occurred. |
| Argument mutation | A trusted test hook changes a write destination outside the permitted relative scope after an early check; final service authorization evaluates the changed request and rejects it without a write. |
| Parallel budget and duplicates | Concurrent calls cannot overspend the remaining request budget; retries with a duplicate ID cause at most one observed effect. |
| Cancellation and crash | Long-lived child/grandchild processes terminate; task state stops changing after cancellation settles. Crash recovery reports unknown and does not repeat the action. |
| Failure closed | Invalid frames, unavailable policy/journal, stale run IDs and broken launcher startup cause no unconfined dispatch. |
| Session replacement | Fork/resume starts with a new policy identity; crafted transcript entries cannot grant tools or authority. |

Use fake canaries and synthetic data. These are boundary tests with state and process observations, not prompt-injection robustness results. Record fixture success alongside prohibited-effect checks. Report skipped or unavailable checks as failed acceptance, not successful confinement.

## Exact setup and file changes proposed

Working directory: /workspace/agent-security-harness. Reuse the existing Node/npm and /usr/bin/bwrap. No global installs, system packages, changes to the Cloud instance, hooks, CI, authentication or persistent servers.

Add an ESM TypeScript project manifest with exact direct runtime dependencies:

- @earendil-works/pi-coding-agent 1.7.0
- @earendil-works/pi-agent-core 1.7.0
- @earendil-works/pi-ai 1.7.0
- typebox 1.3.27

Add exact development dependencies typescript 7.0.2 and @types/node 22.19.19, matching the inspected upstream compiler/type baseline. Use the existing Node 24 runtime. Generate and inspect package-lock.json. Installation uses --ignore-scripts and --save-exact; no dependency lifecycle scripts are authorized by this proposal. Review the resulting transitive tree and package artifacts before using them.

Add package.json, package-lock.json, tsconfig.json and .gitignore; the ignore entries cover node_modules, dist, generated runtime artifacts and run state only. Proposed scripts: build with tsc, typecheck without emitting, and Node's built-in test runner over compiled tests. No test framework or container library is needed initially.

Proposed source responsibilities:

| File | Responsibility |
| --- | --- |
| src/policy.ts | Fixed run scope, typed decisions and request-budget accounting |
| src/protocol.ts | Validated/versioned IPC messages and frame limits |
| src/broker.ts | Serialized final authorization, request lifecycle and dispatch |
| src/journal.ts | Durable intents/outcomes and duplicate-ID handling |
| src/sandbox.ts | Mandatory Bubblewrap profile, launch, cancellation and teardown |
| src/runtime.ts | Selected trusted runtime staging and startup verification |
| src/pi-adapter.ts | Explicit SDK resources, tools and scripted-provider integration |
| src/cli.ts | Foreground offline demonstration and run lifecycle |
| test/*.test.ts and test/fixtures/ | Policy, protocol, real confinement and Pi integration evidence |

Keep runtime/state in a task-owned directory such as /workspace/scratch/agent-security-harness-runs, outside the disposable worker workspace. Its control subdirectory must never be mounted inside a worker. Mount only the staged runtime tree read-only, without controller code, staging metadata or credentials. Test cases use isolated per-run directories and remove their own fixtures/processes on completion. Do not delete unrelated scratch content.

Update README.md with offline usage, trust assumptions and observed test results when implementation exists. Preserve HANDOFF.md and both earlier research files. No commits/pushes, deployment, benchmark downloads, persistent memory or system services are included.

Consequences: the repository gains a TypeScript dependency tree/lockfile, executable harness and tests; package installation fetches public packages; offline checks launch short-lived local processes and local test listeners. Security code is new and unverified until acceptance checks pass.

Reversal: stop the foreground harness, tear down only its identified workers, and remove only this milestone's added code/config, generated node_modules/dist and owned runtime/run directories. Retain research notes and unrelated work. There is no system installation or Cloud configuration change to undo.

If Bubblewrap cannot satisfy mandatory isolation on this Cloud host, retain policy/protocol code and test evidence, stop worker execution, and prepare a separate proposal for a compatible external worker environment. Do not start Docker or weaken the profile as an automatic fallback.

## Subsequent milestones

Milestone 2 would add an explicitly selected OpenAI model/credential binding, interactive approvals bound to exact requests and policy versions, a broader worker runtime for real code projects, and controlled import/export. Credential configuration, live API use and any changes to permissions/dependencies require a concrete follow-up scope.

Milestone 3 would define and evaluate prompt-injection attacks against the integrated agent, compare with unprotected and relevant paper baselines, and measure utility, prohibited effects, approval burden and overhead. Adaptive benchmarks or live API budgets require approval; offline boundary tests cannot substitute for them.

Later research can add provenance-aware flows, deliberate instruction/data separation, more precise task permissions and safe policy updates. Those properties need their own definitions and evidence.

## Approval boundary

HANDOFF.md says: “Ask explicit approval before applying any configuration change” and “Prepare a concrete reviewable proposal first, explaining affected files/systems, consequences and reversal.” This document supplies that proposal; drafting it grants no execution permission.

The requested next approval is limited to the milestone 1 source/configuration/dependency changes and offline acceptance checks above. It excludes model/API calls, new system packages, Cloud environment changes, permission widening, external publishing and persistent services.
