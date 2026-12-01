// Explicit ChatGPT plan connection. No ambient credentials, persistence of tokens or billing fallback.
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, lstat, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { OAuthCredential, AuthInteraction } from "@earendil-works/pi-ai";
import { syncDirectory } from "./journal.js";

export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function checkedCredential(value: unknown): OAuthCredential {
  const credential = value as any;
  if (!credential || credential.type !== "oauth" || typeof credential.access !== "string" ||
      !credential.access || credential.access.startsWith("sk-") || /\s/.test(credential.access) || credential.access.length > 16384 ||
      typeof credential.refresh !== "string" || !credential.refresh || credential.refresh.length > 16384 ||
      typeof credential.clientId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(credential.clientId) ||
      !Array.isArray(credential.scopes) || !credential.scopes.every((scope: unknown) => typeof scope === "string") ||
      !credential.scopes.includes(PLAN_SCOPE) || !Number.isFinite(credential.expires) || credential.expires <= Date.now()) throw new Error("SUBSCRIPTION_CREDENTIAL_REJECTED");
  return { type: "oauth", access: credential.access, refresh: credential.refresh,
    expires: credential.expires, clientId: credential.clientId, scopes: [...credential.scopes] };
}
async function installationId(directory: string): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 ||
      await realpath(directory) !== resolve(directory)) throw new Error("UNSAFE_SUBSCRIPTION_PROFILE");
  const path = join(directory, "installation.json");
  let file;
  try {
    file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    const id = randomUUID();
    await file.writeFile(JSON.stringify({ version: 1, deviceId: id }) + "\n"); await file.sync();
    await file.close(); file = undefined; await syncDirectory(directory);
    return id;
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  finally { await file?.close(); }
  file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const metadata = await file.stat();
    if (!metadata.isFile() || metadata.uid !== process.getuid?.() || (metadata.mode & 0o077) !== 0 || metadata.size > 256) throw new Error("UNSAFE_SUBSCRIPTION_PROFILE");
    const value = JSON.parse(await file.readFile("utf8"));
    if (value.version !== 1 || typeof value.deviceId !== "string" || !UUID.test(value.deviceId)) throw new Error("INVALID_SUBSCRIPTION_PROFILE");
    return value.deviceId;
  } finally { await file.close(); }
}

export interface SubscriptionOptions {
  /** Dedicated trusted profile directory. Only a non-secret installation UUID is persisted. */
  profileDirectory: string;
  /** Trusted test fixture only; the CLI cannot supply a worker path. */
  workerURL?: URL;
  loginTimeoutMs?: number;
}
export class SubscriptionAccount {
  private credential: OAuthCredential | undefined;
  private operation: AbortController | undefined;
  private refreshing: Promise<OAuthCredential> | undefined;
  private readonly authOperations = new Set<Promise<OAuthCredential>>();
  private readonly disconnected = new AbortController();
  private constructor(private readonly deviceId: string, private readonly options: SubscriptionOptions) {}
  get signal(): AbortSignal { return this.disconnected.signal; }
  get connected(): boolean { return !!this.credential && !this.signal.aborted; }
  static async open(options: SubscriptionOptions): Promise<SubscriptionAccount> {
    const timeout = options.loginTimeoutMs ?? 300_000;
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 300_000) throw new Error("INVALID_LOGIN_TIMEOUT");
    return new SubscriptionAccount(await installationId(options.profileDirectory), { ...options, loginTimeoutMs: timeout });
  }
  async login(interaction: AuthInteraction): Promise<void> {
    if (this.operation || this.signal.aborted) throw new Error("SUBSCRIPTION_ACCOUNT_UNAVAILABLE");
    this.credential = undefined;
    try {
      const credential = await this.perform({ kind: "login", deviceId: this.deviceId }, interaction, this.options.loginTimeoutMs!);
      this.signal.throwIfAborted(); this.credential = credential;
    }
    catch { this.disconnect(); throw new Error("SUBSCRIPTION_LOGIN_FAILED"); }
  }
  async authorize(signal: AbortSignal): Promise<OAuthCredential> {
    signal.throwIfAborted();
    if (!this.credential || this.signal.aborted) throw new Error("SUBSCRIPTION_SIGN_IN_REQUIRED");
    if (this.credential.expires - Date.now() <= 5 * 60_000) {
      this.refreshing ??= this.perform({ kind: "refresh", credential: this.credential }, { signal,
        notify() {}, prompt: async () => { throw new Error("UNEXPECTED_AUTH_PROMPT"); } }, 10_000)
        .then(credential => { this.signal.throwIfAborted(); this.credential = credential; return credential; })
        .catch(() => { this.disconnect(); throw new Error("SUBSCRIPTION_REFRESH_FAILED"); })
        .finally(() => { this.refreshing = undefined; });
      await this.refreshing;
    }
    signal.throwIfAborted();
    if (!this.credential || this.signal.aborted || this.credential.expires - Date.now() <= 5 * 60_000) {
      this.disconnect(); throw new Error("SUBSCRIPTION_REFRESH_FAILED");
    }
    return checkedCredential(this.credential);
  }
  disconnect(): void { this.credential = undefined; this.disconnected.abort(); this.operation?.abort(); }
  /** Owners await teardown; disconnect remains the synchronous cancellation signal. */
  async close(): Promise<void> { this.disconnect(); await Promise.allSettled([...this.authOperations]); this.credential = undefined; }
  private perform(initial: unknown, interaction: AuthInteraction, timeout: number): Promise<OAuthCredential> {
    const job = this.performWorker(initial, interaction, timeout); this.authOperations.add(job);
    const finished = () => { this.authOperations.delete(job); };
    void job.then(finished, finished); return job;
  }
  private async performWorker(initial: unknown, interaction: AuthInteraction, timeout: number): Promise<OAuthCredential> {
    if (this.operation || this.signal.aborted) throw new Error("SUBSCRIPTION_ACCOUNT_UNAVAILABLE");
    const operation = new AbortController(); this.operation = operation;
    const signal = AbortSignal.any([operation.signal, this.signal, ...(interaction.signal ? [interaction.signal] : [])]);
    const child = fork(this.options.workerURL ?? new URL("./subscription-auth-worker.js", import.meta.url), [], {
      env: { PATH: "/usr/bin", LC_ALL: "C" }, stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "json",
    });
    const prompts = new Map<number, AbortController>();
    let credential: OAuthCredential | undefined, failed = false, ready = false;
    const killTimer = { value: undefined as NodeJS.Timeout | undefined };
    const send = (value: unknown) => { if (child.connected) child.send(value as any, () => {}); };
    const cancel = () => {
      failed = true; send({ kind: "cancel" });
      for (const prompt of prompts.values()) prompt.abort();
      killTimer.value ??= setTimeout(() => child.kill("SIGKILL"), 500);
    };
    const timer = setTimeout(() => operation.abort(), timeout);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    try {
      return await new Promise<OAuthCredential>((resolveCredential, reject) => {
        child.on("error", cancel);
        child.on("message", message => {
          if (signal.aborted || failed) return;
          try {
            if (Buffer.byteLength(JSON.stringify(message)) > 65536) throw new Error();
            const value = message as any;
            switch (value?.kind) {
              case "ready": if (ready) throw new Error(); ready = true; send(initial); break;
              case "credential": if (credential || !ready) throw new Error(); credential = checkedCredential(value.credential); break;
              case "event": {
                if (!ready) throw new Error();
                if (value.event?.type === "auth_url") {
                  const url = new URL(value.event.url);
                  if (url.origin !== "https://auth.openai.com" || url.pathname !== "/api/accounts/authorize") throw new Error();
                  interaction.notify({ type: "auth_url", url: url.toString(), instructions: "Authorize this harness and its ChatGPT plan allowance in your browser." });
                } else if (value.event?.type === "progress") interaction.notify({ type: "progress", message: "Completing subscription authorization." });
                else throw new Error();
                break;
              }
              case "prompt": {
                if (!ready || !Number.isSafeInteger(value.id) || prompts.has(value.id)) throw new Error();
                const prompt = new AbortController(); prompts.set(value.id, prompt);
                void interaction.prompt({ type: "manual_code", message: "Complete browser sign-in, or enter its final callback URL in this private terminal:",
                  signal: AbortSignal.any([signal, prompt.signal]) }).then(answer => {
                  if (!prompt.signal.aborted && !signal.aborted) send({ kind: "answer", id: value.id, value: answer });
                }, () => { if (!prompt.signal.aborted) operation.abort(); });
                break;
              }
              case "prompt_cancelled": prompts.get(value.id)?.abort(); prompts.delete(value.id); break;
              default: throw new Error();
            }
          } catch { cancel(); }
        });
        child.once("close", code => {
          for (const prompt of prompts.values()) prompt.abort();
          if (code === 0 && credential && !failed && !signal.aborted) resolveCredential(credential);
          else reject(new Error("SUBSCRIPTION_AUTH_FAILED"));
        });
      });
    } finally {
      clearTimeout(timer); if (killTimer.value) clearTimeout(killTimer.value);
      signal.removeEventListener("abort", cancel); this.operation = undefined;
    }
  }
}
