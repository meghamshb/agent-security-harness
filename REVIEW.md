# Independent milestone 1 review

Reviewer: a separate reviewer agent requested by the user. The reviewer did not edit the implementation. This report preserves its final assessment; it is not an external audit or certification.

**Grade: 8/10 for milestone 1.**

> No remaining blocking defect found in the reviewed scope.
>
> Real confinement acceptance is achieved on this Cloud host for the stated offline shell-fixture scope. The tests use Pi's real SDK and actual staged Bubblewrap workers, not a mocked sandbox.

The reviewer independently checked source/config fingerprint `51bbbe82174fc3ef99dd2d05c4d6fc778aeba7a2472f6db244f67769022a4c1d`, ran `npm run typecheck`, and reproduced 30/30 passing tests with no failures or skips. Additional real-profile probes confirmed that the Bubblewrap status FD was closed inside workers and all captured descendants disappeared after cancellation.

## Findings resolved before final verification

1. A pre-aborted controller request could be sent before its cancellation frame. The client now settles it locally before emitting the call. Its regression checks no effect, no journal entry and no budget use.
2. The tool assertion originally checked active tools without checking Pi's separate nested-callable inventory. It now compares `getCallableToolNames()` exactly with the three approved tools, including a trusted-test deferred-registration regression.
3. Syncing journal rows alone did not guarantee that newly created journal/policy filenames were persisted. Creation now syncs file contents and directory entries before task effects, subject to host filesystem guarantees.

## Non-blocking evidence follow-ups

- Add a controller-process crash regression alongside the service-crash test in [test/sandbox.test.ts](test/sandbox.test.ts).
- Add a direct AF_UNIX connection probe beyond the existing pathname/table isolation observations in that file.

The reviewer identified neither follow-up as an observed bypass. [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) qualifies the current evidence. The documented transitive Windows advisory remains unresolved; the inspected affected branch is outside this Linux-only execution path.

The grade applies to the research prototype. It does not establish production readiness, general resource containment, kernel-escape resistance, malicious-plugin isolation, live-model utility or prompt-injection robustness.
