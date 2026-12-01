# Proposed subscription-account support

Status: offline implementation approved by the user's “okay” instruction; partial source and mocked tests were added, then work was paused while the user clarified the research-harness goal. No real account connection, live inference, dependency or environment change was performed. The subscription feature has not received final acceptance/review. The completed milestone 2A API-key path remains historical baseline evidence.

## Verified options

The installed Pi 1.7.0 package includes both `openai` Sign in with ChatGPT support and an `openai-codex` subscription provider. The custom adapter currently deliberately selects API-key mode and rejects subscription tokens.

OpenAI documents explicit ChatGPT plan authorization for eligible open-source/local apps: [overview](https://developers.openai.com/siwc/token-sharing-open-source), [integration guide](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt). This authorizes a separate application connection; the harness does not inherit the Codex desktop app's authenticated session. Account/workspace eligibility, granted permissions, model access and usage allowance must be verified through that connection.

Recommendation: keep Pi and use its existing Sign in with ChatGPT integration for this custom harness, with explicit permission to use the user's plan. This preserves our own broker/tool boundary. Using Codex CLI as a second autonomous executor would require a separate boundary design and is not proposed here.

## Concrete offline implementation scope

- Add `src/subscription-auth.ts` and `src/subscription-cli.ts` for explicit account connection, disconnect and foreground execution. Login is initiated by the user; no ambient credential-file search or copying Codex tokens.
- Extend `src/openai-adapter.ts` and shared SDK composition to accept an explicitly authorized subscription credential through the existing in-memory store. Keep API-key mode explicit and separate; subscription mode cannot silently fall back to API-key billing.
- Keep credentials controller-only and in memory for the first prototype. Any required persistent non-secret OAuth registration/host identity would live in a dedicated task-owned profile directory with mode 0700 and files 0600. No change to Codex's own profile, global defaults or worker environment.
- Use the existing Pi OAuth implementation, with bounded login cancellation, verified required plan-use permission and sanitized failures. Any temporary callback listener must bind loopback only and close after login/cancellation; no public callback server or persistent daemon.
- Preserve exact tool inventory, action approvals, mandatory confinement, complete-response validation, no automatic inference retries, six model-dispatch attempts, 64 KiB request bodies, 2 MiB response buffering and the 120-second run deadline.
- Revalidate limits for subscription mode. Installed Pi's Sign in with ChatGPT Responses branch omits `max_output_tokens` because it treats that field as unsupported. Therefore the existing server-enforced 2,048-output-token claim cannot simply carry over. Offline tests must make the distinction explicit; no live run until the applicable provider/account usage limit and any changed output-bound design are reviewed. A client timeout or byte limit is not equivalent to a server token/spend bound.
- Add mocked login/refresh/rejection/cancellation tests and native provider request/response tests, including no API-key fallback, token redaction and zero live network calls. Preserve the existing 66 tests and both offline demos.
- Update README and implementation/review reports. Invoke the compiled subscription entry point directly initially; no package scripts, dependencies or lockfile changes are needed.

Consequences: new opt-in authentication path and task-owned registration metadata, without modifying upstream Pi, Codex account settings or system/Cloud configuration. Reversal: stop the foreground process, discard the in-memory credential, remove the dedicated registration directory and revert the targeted adapter/new-entry-point changes.

## Separate account connection and live trial

Offline implementation approval does not initiate OAuth, consume subscription usage, grant plan access or authorize inference. Once the implementation is reviewable, the user completes sign-in with the same ChatGPT account they use for Codex, reviews plan-sharing permissions/limits and selects an accessible model. The first inference trial uses only the synthetic Node fixture with an explicitly approved usage allowance. No credentials or callback URLs should be pasted into the chat.
