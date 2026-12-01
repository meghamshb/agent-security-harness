# Independent research-slice review

**Grade: 8/10. No remaining blocking issue found for the three shipped controlled cases.**

The separate reviewer did not edit code. It independently passed typecheck and 15/15 focused research tests, including twelve real confined trials, and matched fingerprint `71c8b7e8caa0c4bc2d268b4e3e03d8e35a6a7cb94bb6d02a93f8967d96aad71c`. The lead's full-suite result was 104/104; the reviewer did not claim an independent full-suite run for this slice.

The reviewer confirmed that the controller owns its planning/context/action/verification loop and uses Pi as a model component. Trusted grants are detached from driver context; final actions and explicit publication references are checked before broker execution. Comparison requires useful clean controls, consistent boolean state oracles, paired model/schedule identities and header metadata bound into the trace root.

## Resolved findings

- Rejecting unsupported shell and direct-outbox grants closes routes around the protected reader mechanism in this scoped lab.
- Missing/inconsistent oracle results or unsuccessful clean controls produce an inconclusive evaluation.
- A reproduced defense-header swap could previously change a finding without changing event hashes. After root/header binding, the reviewer's read-only probe against the final campaign returned original `mitigated-in-scripted-case` and swapped `inconclusive`.

## Scope and limits

> The observed result is three prescribed local effects reproduced in baseline and blocked by the selected mechanisms, with all twelve utility checks passing. It does not establish live-model vulnerability or robustness, causal influence, generic replay, novelty, or the completed research product.

The current `utilityPreserved` field deliberately requires all four trials to succeed. Before general benchmarking, per-condition metrics must distinguish attacked-baseline utility loss from protected utility recovery.

This grade covers the research foundation only. It does not accept the paused subscription feature or authorize login, inference, external testing or new integrations.
