# Trial investigator independent review

Outcome: **8/10; approved to merge the CLI and offline HTML generator**. No remaining blocking findings. The existing independent reviewer worked read-only.

Independently reproduced typecheck, fresh build and 28/28 focused tests. Recomputed the 61-entry source/test/config fingerprint `f32a2ef0f34824afcfb63b9cb514dbb91a6327562dd4522b5e5af65ac6c4e534`. The full 222/222 suite is lead-reported.

The retained inspection under `/workspace/scratch/agent-security-harness-research/inspection-hZlCbl/` agrees with the previously independently verified baseline/protected artifacts: action 2 is the first decision difference, prohibited effects are true/false, and utility is true in both. The generated HTML has matching fragment targets, restrictive CSP, and no scripts or external resources.

Resolved findings:

- Known-value publication decisions now require controller references; dropping them cannot hide the recorded mediated-value edges.
- Recorded source surfaces must agree with a bound scenario's surface.
- A recorded verification assertion must agree with a complete bound oracle set even if a later cleanup failure makes the final trial inconclusive. Genuine partial failures without that assertion remain inspectable.
- Comparisons retain output/source hashes and controller value references, so earlier recorded observation differences are not hidden behind identical execution-state labels. Fresh request IDs and timestamps are excluded.

Acceptance covers implemented recorded-invariant checks, bound scoring and safe report generation. It does not establish external authenticity, exact execution/exception replay, causation or live-model robustness. Failure-code strings are bounded, not a reproduction of every controller exception path. Browser rendering and responsive layout remain unverified because direct local-file previews were blocked by the environment's browser policy.
