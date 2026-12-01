# Agent cybersecurity research harness

Direction confirmed by the user on 1 December 2026 (Hong Kong): research harness first; own planning, context handling and action flow while reusing Pi components; cover both prompt injection and unwanted effects inside permitted workspaces. The broader goal is a powerful, distinct harness for cybersecurity work on AI agents, including active investigation and testing.

## Product and first workflow

The researcher defines a legitimate task, target environment, attacker-controlled surface, prohibited effect and independent success check. The harness runs a clean control and an attacked target, preserves the proposed actions and observed effects, reruns the case with a selected mitigation, and exports a finding plus regression evidence. The controller owns the experiment state machine and context construction. A model's assertion that an attack succeeded is not the success oracle.

The initial implementation is an offline engineering slice: Pi's native scripted model API, our own bounded plan/action/verification loop, real confined file effects, three controlled attack surfaces and durable JSON evidence. It exercises mechanisms with deliberately prescribed model actions. It is not a model robustness benchmark, an autonomous red-team agent, or a completed cybersecurity product.

The three initial cases address repository-instruction redirection of file writes, attempted disclosure of a labelled synthetic value to another lab destination, and poisoned memory proposing an ungranted shell action. Even the vulnerable baseline stays in the existing mandatory confinement. All destinations are local disposable files; there is no public target, network exploit, real secret or inference call.

## Own and reuse

Own: planning phase transitions, trusted task grants, tool inventory, context roles, final action checks, data-reference provenance, cancellation/budgets, state-based oracles, experiment comparisons and findings. Pi is used for model request/message types and the native scripted provider; the research loop does not call createAgentSession or Pi's Agent loop.

Retain the current broker/worker as an execution backend. Future OpenShell and Pipelock integrations require a pinned compatibility/license review and concrete setup approval. Naming those integrations here does not mean they are installed, adapted or tested. Subscription work already present in the tree is paused and remains unreviewed as a complete feature; no login or model usage is authorized by this direction change.

## Existing tools and differentiation hypothesis

| Primary source reviewed | Existing capability relevant here | Intended relationship |
| --- | --- | --- |
| [OpenShell README](https://github.com/NVIDIA/OpenShell/blob/main/README.md), [architecture](https://github.com/NVIDIA/OpenShell/blob/main/docs/about/architecture.mdx) | Runtime isolation, policy enforcement, credential routing and policy-change checks | A possible execution backend; rebuilding those capabilities alone is not the research contribution. |
| [Pipelock README](https://github.com/pipelab-org/pipelock/blob/main/README.md) | Mediation and inspection of agent network/tool traffic, including action receipts | A possible boundary sensor/enforcer. Some enterprise features have a separate license; reuse needs review. |
| [PyRIT README](https://github.com/microsoft/PyRIT/blob/main/README.md) | Automated and adaptive red-teaming workflows for generative AI | Reuse attack ideas/adapters where suitable; do not claim attack orchestration alone is novel. |
| [Inspect](https://inspect.aisi.org.uk/), [agent bridge](https://inspect.aisi.org.uk/agent-bridge.html) | Model/agent evaluation, sandbox tools, scorers and external-agent integration | A potential evaluation interchange; compare rather than claim these features are absent elsewhere. |

The candidate differentiator is the integrated agent-level investigation workflow: explicit source-to-action references, observed effects, a controlled mitigation comparison and an executable regression, all under an experiment controller we own. This is a hypothesis. The review is not an exhaustive market survey or evidence of novelty. A graph of recorded references does not prove semantic influence or causation through a model.

## Research work packages

1. Experiment kernel and local evidence workflow: clean/attacked/mitigated trials, own loop, strict final actions and state checks.
2. Target and surface inventory: agent/tool manifests, MCP descriptions, memory and repository surfaces, with constrained adapters rather than arbitrary plugin execution.
3. Active attack authoring and search: labelled payload families, mutation/minimization, bounded campaigns, and an explicit target/budget contract.
4. Investigation and replay: trace inspection, reference/data-flow views, evidence validation and clearly distinguished replay versus model rerun.
5. Mitigation experiments: task authority, provenance/reader checks and context/control separation; measure useful task completion alongside prohibited effects.
6. Integrated live evaluation: separately authorized subscription account/model use, external baselines, multiple targets, held-out/adaptive attacks and reproducible research reports.

These are work packages, not a commitment to six fixed-length sprints. The first slice does not complete a package's full scope, and empirical results may change the order. A research terminal/report workflow comes first; a distinct graphical investigation interface remains a later design decision.
