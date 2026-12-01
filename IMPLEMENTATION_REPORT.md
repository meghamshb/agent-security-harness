# Milestone 1 implementation and evidence

Implemented in /workspace/agent-security-harness after approval of ARCHITECTURE_PROPOSAL.md. This is an offline Linux prototype built on Pi 1.7.0. It has not been deployed, committed or pushed. No live model API, credentials, new system package, Cloud configuration change or persistent service was used.

## Result

The custom harness now runs three broker-backed tools through Pi's real SDK. A separate foreground service validates requests and owns fixed run authority, budgets, journals and Bubblewrap launches. All worker effects use the same staged runtime and confinement path, including file tools. There is no local-execution fallback.

The final verification command was:

```sh
npm run typecheck && npm test && npm run demo
```

Typecheck passed. All **30 tests passed**, with zero failures, skips or cancellations. The suite includes actual Bubblewrap launches on the selected Cloud host. The offline demo repaired a shell fixture, ran its test and read back the expected bytes. Three Pi-issued tool results completed, followed by an independent broker read.

Final demo run: e5fb0142-c1e7-4900-ac14-9a4a6782320c.

Journal: /workspace/scratch/agent-security-harness-runs/run-wJTJp5/journal.jsonl. Its adjacent run.json records policy/scope, and runtime-manifest.json records staged tool/library hashes. These are local prototype artifacts, not hosted/production evidence.

Source/test/config fingerprint at verification:

```text
51bbbe82174fc3ef99dd2d05c4d6fc778aeba7a2472f6db244f67769022a4c1d
```

Computed with `sha256sum src/*.ts test/*.ts package.json package-lock.json tsconfig.json | sha256sum` from the repository. Documentation is outside this fingerprint. No code changes followed this verification when the report was drafted.

## Implemented mechanisms

- Explicit SDK resources, in-memory credentials/catalog/session stores and a scripted faux provider. No workspace/global discovery, MCP or codemode is enabled. Both active and actual nested-callable inventories must equal the three approved tools.
- Versioned, strict-schema, bounded UTF-8 JSON frames over inherited controller/service pipes. Model arguments cannot supply mounts, launcher flags, environment, service endpoints or another run's authority.
- Fixed read-only or read/write authority for an entire disposable workspace. No automatic policy expansion. Scope-invalid requests retain correlation and receive audited denials.
- Serialized final authorization and budget reservation, canonical action digests and request-ID binding. Repeated transport IDs return the original result or pending execution rather than repeating the effect; a new model call with a new ID remains a new request.
- A minimal staged runtime containing bash/cat/env/sleep and required shared libraries, mounted read-only as the worker root. Workers get private PID/network/IPC/UTS/user/mount isolation, dropped capabilities, disabled further user namespaces, private temporary storage, cleared environment and no controller path or credentials.
- Read/write helpers inside the same confinement as shell execution. Host code never opens worker-controlled file paths. Intake accepts text records rather than importing an arbitrary external filesystem tree.
- Bounded output, including additional truncation when binary data expands during JSON serialization.
- Fsynced execution intents and outcomes, with fsynced manifest files and directory entries. Storage failure before dispatch prevents execution; failure after an effect returns unknown and poisons the run. Raw command/content/output is excluded from the journal by default; digests are correlation values, not anonymization.
- Cancellation of namespace PID 1 using Bubblewrap's private JSON status channel, allowing the outer launcher to reap it. Returned cancellation follows process teardown. A service disconnect returns a conservative unknown outcome; fresh runs do not resume old policy authority.

## Acceptance evidence

| Area | Observed checks |
| --- | --- |
| Real confinement | Mandatory profile startup; minimal mount view; zero effective capabilities; no inherited controller/model environment; private temporary storage; worker status FD closed |
| Useful work | Real Pi tool loop read/fix/test fixture and independent final file read |
| Host protection | Direct absolute/traversal paths denied; shell/descendant host canary access fails; outside bytes unchanged; journal and host process environment absent |
| Alias protection | Worker-view symlink to an outside sentinel cannot read/write it; /proc/1/root does not reveal the sentinel |
| Read-only policy | Both write helper and shell write fail; original fixture bytes remain |
| Network/IPC | TCP connection to a live host-side listener fails; host Unix socket pathname and socket-table entry are absent; listener observes no connection |
| Tool surface | Unknown/built-in/codemode/MCP calls unavailable; actual callable inventory exact; trusted-test deferred registration detected even while active inventory is unchanged |
| Argument mutation | A late trusted test hook changes a write destination; final service validation denies it without creating the intended file |
| Idempotency/budget | Concurrent duplicate ID causes one observed effect; conflicting payload reuse denied; concurrent calls cannot overspend budget |
| Cancellation/crash | Descendant workloads stop, subsequent workspace bytes remain stable, timeouts indicate possible partial effects, service SIGKILL produces unknown with no automatic repeat |
| Failure closed | Invalid framing/authority, stale IDs, exhausted/expired policy, unavailable journal, failed outcome persistence and missing staged executable do not cause unconfined dispatch |
| Run/session authority | Fresh service gets a new run identity and rejects the old identity; SDK always constructs a fresh in-memory session/policy rather than restoring grants from transcript text |

The Unix-socket test establishes pathname/table isolation and no observed host request; it is not a general-purpose AF_UNIX connect probe. The deferred-tool regression injects a trusted test registration into the pinned SDK registry; it is not a test of containing a malicious native plugin. Service SIGKILL tests exercise process failure, not a host power-loss simulation. The file/directory fsync design is subject to the host storage system honoring those operations.

## Dependency evidence

Installation used `npm install --ignore-scripts --save-exact`. Exact direct package versions match the approved proposal and are recorded in package-lock.json. `npm ls --depth=0` confirmed all six direct packages. The one transitive installation hook found in the lockfile belongs to protobufjs; lifecycle scripts were not executed.

`npm audit --json` reports three critical package entries originating from one advisory in cross-spawn 7.0.6: [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), Windows batch-command injection. The SDK and MCP dependency entries inherit that advisory. The installed implementation branches on process.platform === 'win32' for the affected command-processing path. This prototype rejects non-Linux hosts, does not instantiate MCP support, and uses Node's native child_process.spawn for the service and worker launcher. The audit is not clean, and no automatic downgrade/override was applied outside the approved exact dependency set.

Installed SDK exports and behavior were checked during integration, including its native faux provider, explicit resource loader, mutable tool arguments and callable-tool inventory. This is not a byte-for-byte equivalence audit of every package against the previously reviewed upstream commit.

## Independent review

A separate reviewer agent inspected the proposal and implementation without editing it. The reviewer independently ran typecheck and bounded real-profile probes for status-FD isolation and descendant cancellation. Three concrete findings were fixed before final verification:

1. Already-aborted controller requests now return locally before emitting a call frame; the real-service regression verifies no effect, journal row or budget use.
2. Inventory checks now use Pi's actual getCallableToolNames() API; a deferred-registration regression exercises the previously missing route.
3. Newly created journals and policy/runtime manifests now sync their files and directory entries before task effects.

The final reviewer grade is **8/10**, with no remaining blocking defect in the stated milestone scope. The reviewer independently reproduced 30/30 passing tests and verified the source fingerprint. [REVIEW.md](REVIEW.md) records the disposition and two non-blocking evidence follow-ups: a controller-crash regression and a direct AF_UNIX connection probe. Passing tests and the reviewer score are conditional evidence for this milestone, not security certification.

## Remaining scope

No live OpenAI model, autonomous real-project coding, dependency installs inside workers, broader runtime, interactive permission expansion, external project import/export, durable session recovery, SMT policy comparison or CaMeL-style information-flow enforcement is implemented. Native dependencies/plugins, the host kernel and Bubblewrap remain trusted. Resource exhaustion, kernel/native-code escapes, model-output deception and live prompt-injection robustness are not established by these checks.

The next implementation proposal should define the selected OpenAI model/credential binding, real-project worker runtime, approval semantics and an explicit evaluation/API budget. Those changes are outside milestone 1's authorization.
