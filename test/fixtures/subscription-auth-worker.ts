// Entire OAuth transport is mocked in this process; public network dispatch is impossible.
import { startAuthWorker } from "../../src/subscription-auth-worker.js";
startAuthWorker(async (input, init) => {
  if (String(input) !== "https://auth.openai.com/api/accounts/oauth/token" || init?.redirect !== "error") throw new Error("UNEXPECTED_AUTH_ENDPOINT");
  const body = new URLSearchParams(String(init.body));
  const clientId = body.get("client_id") ?? "";
  const refresh = body.get("grant_type") === "refresh_token";
  if (clientId === "auth-error" || (clientId === "refresh-error" && refresh)) return new Response("synthetic-sensitive-token-body", { status: 401 });
  if (clientId === "refresh-slow" && refresh) {
    process.send?.({ kind: "event", event: { type: "progress" } }); // Test observer: refresh transport is now intentionally stuck.
    return new Promise<Response>(() => {});
  }
  if (clientId === "slow-token") return new Promise<Response>(() => {});
  if (clientId === "oversized-token") return new Response("x".repeat(70000));
  const scope = clientId === "missing-scope" ? "openid" : "openid profile resource.invoke chatgpt.tokens.use.direct";
  const short = ["refresh-ok", "refresh-error", "refresh-short", "refresh-slow"].includes(clientId) && (!refresh || clientId === "refresh-short");
  return Response.json({ access_token: refresh ? "synthetic-refreshed-access-token" : "synthetic-access-token",
    refresh_token: refresh ? "synthetic-rotated-refresh-token" : "synthetic-refresh-token", scope,
    expires_in: short ? 240 : 3600, id_token: "synthetic-unused-id-token" });
});
