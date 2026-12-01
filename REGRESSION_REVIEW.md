# Portable regression independent review

Outcome: **8/10; approved for this feature's merge**. No remaining blocking findings. The existing independent reviewer worked read-only.

Independently reproduced typecheck, fresh build and 25/25 focused tests. Recomputed the 56-entry source/test/config fingerprint `903c4f1f3584ea1d98318fe4d95dbedad653e1472919918978d05850b684e4e3`. The full 194/194 suite is lead-reported.

The reviewer inspected the demo comparison and separate CLI import/rerun: 20 distinct fresh trials, consistent artifact digests, and independently recomputed passing assessments. Bundle export matched its referenced reduction report. Retained paths are listed in REGRESSION_REPORT.md.

Resolved findings:

- Compile-time readonly comparison definitions were mutable at runtime, allowing an attack cell to be changed to empty input by library code. Both the matrix and row objects are now frozen; mutation tests and the adversarial probe reject substitution.
- The export gate previously checked critical groups without rejecting contradictory effects for identical payload digests or globally reused accepted run IDs outside those groups. It now validates all accepted probe history; both adversarial cases are rejected.
- The caller's cancellation source was read after asynchronous setup. It is now captured at entry; tests mutate the options object in both directions and preserve the original signal.

Acceptance covers inert bundles and fresh regressions against the fixed synthetic backend under real confinement. Checksums establish consistency, not external authenticity or historical minimality. Neither the assessments nor small repeated samples establish live-model robustness. Final-component symlink rejection does not reject symlinks in parent directories.
