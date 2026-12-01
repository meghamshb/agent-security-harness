# Milestone 2A implementation report

Implemented in `/workspace/agent-security-harness` on 2026-12-01, within the user's approval of [MILESTONE_2_PROPOSAL.md](MILESTONE_2_PROPOSAL.md). This is a custom safety-focused harness on Pi's SDK. The harness itself now owns additional transport, approval and runtime controls; installed Pi packages remain unchanged.

## Implemented behavior

- Shared explicit SDK composition retains the exact three broker-backed tools and disables resource/extension discovery, MCP and automatic agent retries.
- Native OpenAI Responses serialization runs through Pi 1.7.0. Model selection is explicit and restricted to its installed native OpenAI Responses catalog. API-key mode uses protected in-memory credentials, with no OAuth, ambient account selection or credential-file writes.
- Final transport validation checks the exact endpoint, POST, selected model, authorization, `store:false`, streaming, the 2,048-token cap, exactly three function tools and a 64 KiB request limit. Redirects fail. Dispatch attempts are reserved synchronously, capped at six; native provider retries are zero.
- Successful SSE is buffered up to 2 MiB and must have a valid completed terminal response. Canonical, schema-valid function arguments must match the SDK's completed tool calls. Truncated, incomplete, malformed, substituted or failed responses dispatch no tools. Provider failures expose a constant error and latch the model channel closed for the run. Request timeout, run deadline and cancellation abort the channel.
- Broker-issued approval challenges bind the immutable normalized request's digest, run/request IDs, policy version, random ID and expiry. Every live write/exec needs one fresh decision. The broker rechecks policy/budget/expiry before consuming it. Waiting does not hold the dispatch queue. At most four challenges wait, with previews limited to 8 KiB and lifetime to 30 seconds or remaining run time.
- Approval decisions cannot expand the policy. Denial, expiry, cancellation, closure and restart revoke authority. Replayed decisions or changed arguments cannot repeat an effect. Journal appends have their own serialized fsync queue, because approval requests can arrive outside the execution queue.
- A trusted terminal approver reads `/dev/tty`, displays JSON-escaped controls/bidirectional markers and asks for exactly `yes`. No TTY denies; there is no production auto-approval mode. The CLI requires `--live --model <id>`, checks final provider success before verification, and cancels pending prompts on interruption. It was tested without live API dispatch.
- Optional Node staging copies trusted `process.execPath` to `/usr/bin/node` plus its ELF dependencies and records hashes/version. It retains the mandatory Bubblewrap profile without mounting Node directories, node_modules, npm, home, credentials or package caches. Existing shell mode remains available.
- A standard-library Node fixture is repaired by scripted Pi and tested with actual confined `node --test`; file content and exit status are independently checked.

## Verification

Observed checks on this Cloud host:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 66/66 passed, zero failures, cancellations or skips; includes all 30 milestone 1 tests |
| `npm run demo` | Passed; shell artifact `/workspace/scratch/agent-security-harness-runs/run-Ukgnmg` |
| `npm run demo:node` | Passed; Node artifact `/workspace/scratch/agent-security-harness-runs/run-iy69xu` |
| Native OpenAI integration | Actual Pi serializer/parser with injected mock fetch only |
| TTY components | Controlled local PTY approval returned true and exited; expiry returned false and exited; no-TTY denial is in the suite |
| Live CLI argument gate | Missing `--live --model` fails with usage before credentials/dispatch |
| Dependencies | `npm ls --depth=0` matches milestone 1; manifest dependencies match the existing lockfile root |
| Independent review | 8/10; reviewer independently reproduced typecheck and 66/66 tests, matched the fingerprint, and found no remaining blocking defect in the offline scope; see [REVIEW_2.md](REVIEW_2.md) |

Source/test/config fingerprint: `c6d24aa3a557417cf7cd429bde92d1d4aabdca9d93629086f017afd7910c34be`. It includes all recursive `src/**/*.ts` and `test/**/*.ts` paths (including the crash fixture), plus `package.json`, `package-lock.json` and `tsconfig.json`, sorted lexically. Hash each file with SHA-256, form standard `hash + two spaces + relative path + newline` rows, then SHA-256 the UTF-8 manifest. Documentation is excluded. Lockfile SHA-256: `7a61b0d0175c24c6e1475ffa47b3bdb1a46fe896c723ae3df844c36a9f8e27d7`.

No public OpenAI requests, real credentials, model spend, new dependencies, dependency lifecycle scripts, system/Cloud changes, commits or pushes were performed in milestone 2A.

Important state-based checks include:

- Native OpenAI mocked serialization plus 401/429, dropped/malformed/incomplete/truncated/oversized streams, invalid JSON arguments and terminal substitution: no partial tool results or approvals, no retry, no raw credential/provider-error disclosure, and no second dispatch after failure.
- Parallel transport budget enforcement and a native six-dispatch model/tool loop; missing key/model fails before fetch.
- Approval identity-field substitution, argument mutation, duplicate request IDs, replay, denial, no channel, expiry in the execution queue, cancellation during a pending decision, read progress while awaiting approval, budget recheck and journal outage before dispatch.
- Concurrent pending approvals and execution maintain parseable, ordered durable journal rows per request.
- Actual Node filesystem syscalls cannot read/change host sentinels or write into the staged runtime. Environment/proc/capability checks pass, and a read-only workspace rejects Node writes.
- Actual Node `net.createConnection` probes receive TCP `ECONNREFUSED` and pathname AF_UNIX `ENOENT`; host listeners observe zero connections and host sentinel bytes remain unchanged.
- Killing the controller with SIGKILL stops its service and captured workers, ongoing workspace writes cease, and a fresh run neither resumes the old effect nor accepts its run identity. Milestone 1's service-crash test remains.
- Whole-run cancellation during independent post-model verification stops its actual Node worker and subsequent writes, including when Pi's session is idle.

## Limits and deferred work

Mock fetch exercises the installed native provider and final request/response boundary; it does not establish current model access, API compatibility in the wild, billing or live model utility. Milestone 2B still needs a separately approved model, safe credential binding and a financial bound before any real dispatch. Request/token caps are not a dollar guarantee; `store:false` is not a blanket privacy guarantee.

Confinement evidence applies to this Linux kernel/Bubblewrap/Node profile. The host kernel, launcher, native libraries, SDK and controller remain trusted. There are no cgroup resource quotas, hostile-plugin containment, arbitrary repository intake/export, worker package installation, durable resume, information-flow enforcement or adaptive injection benchmarks. A command can damage the disposable workspace even after a person approves it. Review is an additional engineering check, not certification.

The existing transitive Windows-only `cross-spawn@7.0.6` advisory remains documented in [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md). No dependency changes or automatic audit fixes were made. Milestone 1 reports remain historical; the new report and review describe this version.
