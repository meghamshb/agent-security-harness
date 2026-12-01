# Runtime foundation comparison: recommend Pi

Research date: 1 December 2026 (Hong Kong). This continues HANDOFF.md and RESEARCH_NOTES.md. The user confirmed a coding agent with shell, filesystem and network access as the first workload, wants a custom AI safety-focused harness, and prefers Pi if the evidence supports it. This document recommends a foundation; it does not authorize installation or select a complete safety design.

## Recommendation

Use Pi's TypeScript SDK as the foundation, with a host-controlled tool set and a separate policy/enforcement service. Reuse model integration, conversation/session handling and agent orchestration. Own the authorization, execution isolation, approval state, provenance and security evidence.

Pi is the better fit for this project's desired control and scope. DeepSeek Harness has more built-in security plumbing, including denial-only guards and filesystem sandbox backends; this assessment does not establish that Pi is inherently more secure. Both need additional work for the proposed threat model.

Start with SDK composition and custom execution tools rather than committing to an upstream fork. Decide on core patches only after checking the proposed execution paths against explicit invariants. An ordinary permission extension alone is insufficient for the intended security boundary.

## Versions and method

| Source | Inspected revision | Manifest version at that revision | Local source checkout |
| --- | --- | --- | --- |
| [Pi](https://github.com/earendil-works/pi) | `459edb38d6e2f948c1089838099a08376926b8ee`, main | coding-agent, agent-core and pi-ai: 1.7.0 | `/workspace/scratch/pi` |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | `841f76d3c51966375ebed9b25512ebce4ac02079`, master | root: 0.2.3-alpha.3 | `/workspace/scratch/deepseek-harness` |

The former `badlogic/pi-mono` remote and `earendil-works/pi` resolved to the same HEAD during this review. Current Pi package names use `@earendil-works/`; older tutorials may use different names or APIs. Manifest versions are not independent verification of a published release. Implementation should explicitly choose a release/revision and inspect any difference from these sources.

Method: official repository discovery through GitHub and Firecrawl developer search, followed by local source/documentation inspection of the relevant execution, SDK, extension, sandbox, provider and session paths. Selected upstream test definitions were read as evidence of intended behavior. No dependencies, launchers, test suites, benchmark workloads or model/API experiments were run. Neither project received an exhaustive security audit.

## Comparison

| Concern | Pi | DeepSeek Harness | Implication |
| --- | --- | --- | --- |
| Custom harness integration | In-process TypeScript SDK; explicit tools, resource loader, model runtime, settings and session manager. A full-control example replaces discovery. [P1–P2] | Cordis composition makes the loop, tools, models and persistence replaceable plugins. Supported applications launch through dsh profiles; SDK uses JSON-RPC. A minimal SDK profile exists. [D1] | Both are extensible. Pi's direct SDK better matches a focused custom coding harness; dsh offers broader application composition. |
| Tool interception | Schema validation precedes the blocking hook. Hook exceptions prevent execution; nested calls through the supported executeTool route use the same hooks. [P3–P4] | Shared pipeline supports pre/around/post execution and registered denial-only guards after pre-execute/approval. Missing approval channels deny asks. [D2–D3] | dsh has useful built-in policy composition. Pi needs final enforcement in our execution service, beyond an early hook. |
| Mutable arguments | Extensions can mutate arguments; later handlers see the mutation and no schema revalidation follows. This is documented and covered by an upstream test. [P4–P5] | Pipeline snapshots/freezes initial argument values, checks guards and captures definition identity. Extensible waterfalls remain part of the trusted runtime. [D2] | A Pi hook approving one value does not ensure a later trusted extension leaves it unchanged. Final validation/authorization must cover the exact dispatched request. |
| Shell/filesystem | Default shell runs locally. File tools accept absolute paths; cwd chooses a base directory, not confinement. Pluggable operations and a Gondolin example demonstrate execution redirection. [P6–P8] | Built-in local confinement selects bwrap/Landlock, Seatbelt, or Windows ACL backends. Confined-policy setup must fail closed; partial enforcement is reported. [D4] | Pi requires an isolation backend we choose and validate. dsh supplies more of this already. |
| Network and confidentiality | Default shell has ambient host access; its environment starts from process.env. [P6–P7] | Sandbox modes constrain file effects, not network or process visibility. Inspected Linux profiles expose the host root read-only and do not request network isolation. [D4–D5] | Neither reviewed default is sufficient to claim sensitive-data confinement. Workspace-write permissions do not imply secret-read or egress protection. |
| Plugins and runtime control | Extensions are trusted Node code; pi.exec directly invokes a command helper. The SDK can replace resource discovery and omit CLI built-ins such as MCP/codemode unless added. [P1–P2, P9] | Plugin tree and reversible effects enable extensive runtime replacement; dynamic host runner docs explicitly say its VM is not a security boundary. [D1, D6] | Control the plugin supply and keep enforcement immutable to the agent. Same-process hooks cannot contain a malicious same-process plugin. |
| Sessions and recovery | Persistent session tree, compaction, event subscriptions, abort/dispose and replaceable session manager. Nested tool events need explicit audit handling. [P1, P3] | Durable append-only Session events, tool call/result logging, cancellation tracking, SDK projections and persistence migrations. [D1–D2] | dsh has richer event infrastructure. Pi supplies a useful base but needs an authoritative policy/effect ledger outside model history. |
| OpenAI models | Native OpenAI Responses provider, API-key and documented sign-in integration. [P10] | Multi-provider adapter uses pi-ai, including OpenAI Responses; official docs show an OpenAI route. [D7] | Both can retain OpenAI. DeepSeek Harness does not require selecting a DeepSeek model. Actual current-model compatibility remains untested. |
| Maintenance and license | MIT; documented SDK and focused embedding path. The full monorepo also contains other applications; we need only the relevant packages. [P1, P11] | MIT; explicitly developer preview with compatibility-breaking changes and an unaudited-software safety notice. More seams/profile machinery to maintain in a full composition. [D1, D8] | Pi is my maintenance preference for this scope. No performance or reliability advantage has been experimentally established. |

## Why the Pi caveats change our design

A concrete failure mode is an early permission hook approving a shell command, followed by a later extension changing the command. Pi intentionally permits this. Another is blocking the write tool while leaving shell able to perform the same write. These are reasons to place final checks at the effect-producing service and isolate the execution environment. They are not newly reproduced upstream vulnerabilities.

Pi's permission-gate example checks a few command patterns, and its protected-path example checks write/edit tool inputs. Those are examples of extension mechanics, not adequate policies for hostile coding workloads. A path denylist also needs to account for aliases, symlinks and concurrent changes; kernel/runtime confinement must support the intended promise.

The execution service should receive a canonical request, validate and authorize that exact request, then perform the effect within the approved environment. A separate process alone is insufficient: filesystem mounts, OS permissions, process credentials and network access must prevent the agent's subprocesses from modifying or reaching around it.

## Proposed ownership, pending design approval

| Reuse from Pi | Build and protect in our harness |
| --- | --- |
| Model/provider transport and streaming | Policy evaluation and scoped authority |
| Conversation/session APIs and orchestration | Approval records bound to exact actions, scope and policy version |
| Tool registration and progress events | Broker-backed file and shell tools with mandatory final checks |
| Session tree and compaction support | Policy/effect ledger that survives compaction, resume and forks |
| UI primitives where useful | Clear approval/denial explanations and source provenance |

The model would propose actions. Our tools would submit requests to the execution service, which would authorize them and execute through a confined worker. Model credentials, harness code, policy state and audit records would live outside the agent-writable workspace. Untrusted repository content could be task data without becoming authority to alter the enforcement system.

Every exposed effect route needs a decision: shell descendants, file/search tools, MCP/codemode, user-shell shortcuts, extension exec and provider/network access. Start with a deliberately small supported set; adding another route requires showing it crosses the same enforcement boundary. Trusted harness/model traffic and agent-controlled egress need distinct treatment.

For stateful policies, Pi's parallel preflight must not spend the same budget or approval twice. Side-effecting operations need reservations/serialization or equivalent atomic accounting. Cancellation must settle actual execution; interrupted operations can have partial or unknown outcomes. Retries need idempotency or reconciliation rather than automatic re-execution. Fork/resume must not restore wider permissions from a transcript or duplicate consumed approvals. Source inspection does not establish any of these custom properties yet.

CaMeL-style information-flow tracking and instruction/data separation remain additional design work. A Pi-based permissions system alone would not inherit CaMeL's guarantees or establish general AI safety. Our first defensible claims should concern specific prohibited effects and permission changes.

## What would change the recommendation

Prefer dsh if the product priority becomes a broad plugin application with its existing Web/desktop UI, native session/event infrastructure, subagent composition and platform sandbox providers. Its denial-only guard pattern is worth studying whichever foundation we choose. Pi remains my recommendation for a focused coding harness whose safety mechanisms we intend to own and evaluate.

Before implementation, prepare a concrete design and setup proposal naming dependencies, process topology, writable mounts, credentials, egress policy, approvals and the first measurable security property. No such configuration has been applied.

## Pinned sources

- [P1: Pi SDK and session lifecycle](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/docs/sdk.md)
- [P2: full-control SDK example](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/examples/sdk/12-full-control.ts)
- [P3: session hooks and nested execution](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/src/core/agent-session.ts#L735)
- [P4: tool loop preparation/execution](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/agent/src/agent-loop.ts#L708), [mutable-hook documentation](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/docs/extensions.md#L973)
- [P5: mutation-without-revalidation test](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/agent/test/agent-loop.test.ts#L581)
- [P6: local shell and replaceable operations](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/src/core/tools/bash.ts#L80)
- [P7: inherited shell environment](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/src/utils/shell.ts#L228)
- [P8: file path resolution](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/src/core/tools/path-utils.ts#L44), [Gondolin routing example](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/examples/extensions/gondolin/index.ts)
- [P9: extension exec implementation](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/coding-agent/src/core/extensions/loader.ts#L425)
- [P10: OpenAI provider](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/packages/ai/src/providers/openai.ts)
- [P11: Pi license](https://github.com/earendil-works/pi/blob/459edb38d6e2f948c1089838099a08376926b8ee/LICENSE)
- [D1: dsh architecture, launch, plugins and sessions](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/architecture.md)
- [D2: invocation pipeline implementation](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/pipeline.ts), [pipeline overview](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/tool-execution-pipeline.md)
- [D3: denial-only guard definition](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/contracts.ts#L419), [guard execution](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/index.ts#L530)
- [D4: sandbox mode and fail-closed contracts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/subsystems/sandbox.md), [backend selection](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-local/src/index.ts)
- [D5: platform confinement profiles](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-local/src/profiles.ts)
- [D6: dynamic runner trust limitation](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/extensions/cordis-host-runner/README.md#L83)
- [D7: pi-ai adapter and OpenAI configuration](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/README.md), [provider imports](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/src/provider.ts)
- [D8: developer-preview status](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/README.md#L11), [safety notice](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/SAFETY.md), [license](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/LICENSE)

All behavior descriptions above concern these source revisions. Upstream-authored tests were inspected, not run. Compatibility, overhead, attack resistance, sandbox effectiveness on this Cloud host and production readiness remain unverified.
