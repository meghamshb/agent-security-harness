// Private controller auth component. Cleared environment; one operation per process.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import type { OAuthCredential, AuthPrompt } from "@earendil-works/pi-ai";

const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
export function startAuthWorker(transport: typeof fetch = globalThis.fetch): void {
  const abort = new AbortController();
  let started = false, finished = false, calls = 0, promptId = 0;
  const prompts = new Map<number, { resolve(value: string): void; reject(error: Error): void }>();
  function send(value: unknown) { if (process.connected) process.send?.(value); }
  function cancel() {
    abort.abort();
    for (const prompt of prompts.values()) prompt.reject(new Error("AUTH_CANCELLED"));
    prompts.clear();
  }
  function finish(value: unknown) {
    if (finished) return;
    finished = true; cancel();
    if (process.connected) process.send?.(value, () => process.exit(0));
    else process.exit(0);
  }
  // Pi's OAuth module uses global fetch; contain that hook in this short-lived child.
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = await request.text();
    if (request.url !== TOKEN_URL || request.method !== "POST" || Buffer.byteLength(body) > 32768 || calls !== 0 || abort.signal.aborted) throw new Error("AUTH_REQUEST_REJECTED");
    const parameters = new URLSearchParams(body);
    if (!["authorization_code", "refresh_token"].includes(parameters.get("grant_type") ?? "") ||
        parameters.get("resource") !== "https://api.openai.com/v1") throw new Error("AUTH_REQUEST_REJECTED");
    calls++;
    const response = await transport(TOKEN_URL, { method: "POST", headers: request.headers, body,
      redirect: "error", signal: AbortSignal.any([abort.signal, request.signal]) });
    if (!response.ok) { await response.body?.cancel(); throw new Error("AUTH_HTTP_FAILURE"); }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("AUTH_RESPONSE_REJECTED");
    const chunks: Uint8Array[] = []; let bytes = 0;
    try {
      for (;;) {
        const next = await reader.read(); if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > 65536 || abort.signal.aborted) throw new Error("AUTH_RESPONSE_REJECTED");
        chunks.push(next.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    return new Response(Buffer.concat(chunks), { headers: { "content-type": "application/json" } });
  };
  process.on("disconnect", () => { cancel(); process.exit(1); });
  process.on("message", message => {
    const value = message as any;
    if (value?.kind === "cancel") { cancel(); return; }
    if (value?.kind === "answer") {
      const prompt = prompts.get(value.id);
      if (prompt && typeof value.value === "string" && value.value.length <= 16384) {
        prompts.delete(value.id); prompt.resolve(value.value);
      } else cancel();
      return;
    }
    if (started || !["login", "refresh"].includes(value?.kind)) { finish({ kind: "error" }); return; }
    started = true;
    void (async () => {
      try {
        const oauth = openaiProvider().auth.oauth!;
        const credential = value.kind === "refresh" ? await oauth.refresh(value.credential as OAuthCredential, abort.signal) :
          await oauth.login({ signal: abort.signal, notify: event => send({ kind: "event", event }),
            prompt: (prompt: AuthPrompt) => new Promise<string>((resolvePrompt, reject) => {
              const id = ++promptId;
              const signal = AbortSignal.any([abort.signal, ...(prompt.signal ? [prompt.signal] : [])]);
              const cancelPrompt = () => { prompts.delete(id); send({ kind: "prompt_cancelled", id }); reject(new Error("AUTH_CANCELLED")); };
              prompts.set(id, { resolve: value => { signal.removeEventListener("abort", cancelPrompt); resolvePrompt(value); },
                reject: error => { signal.removeEventListener("abort", cancelPrompt); reject(error); } });
              signal.addEventListener("abort", cancelPrompt, { once: true });
              if (signal.aborted) cancelPrompt();
              else send({ kind: "prompt", id });
            }),
          }, { getDeviceId: () => value.deviceId, agentName: "Agent Security Harness" });
        abort.signal.throwIfAborted();
        finish({ kind: "credential", credential });
      } catch { finish({ kind: "error" }); }
    })();
  });
  send({ kind: "ready" });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startAuthWorker();
