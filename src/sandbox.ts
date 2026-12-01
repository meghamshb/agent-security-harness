// All effect-producing processes use this mandatory profile; there is no local fallback.
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import type { Runtime } from "./runtime.js";
import type { PolicyOptions } from "./policy.js";
import { MAX_FRAME, type Request, type Outcome } from "./protocol.js";

export const MAX_OUTPUT = 256 * 1024;
export class SandboxUnavailable extends Error {
  constructor(detail: string) { super("SANDBOX_UNAVAILABLE: " + detail); }
}
export function profile(runtime: Runtime, workspace: string, mode: PolicyOptions["mode"]): string[] {
  return [
    "--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts",
    "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL",
    "--die-with-parent", "--new-session", "--ro-bind", runtime.root, "/",
    mode === "read-only" ? "--ro-bind" : "--bind", workspace, "/workspace",
    "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/tmp/home",
    "--clearenv", "--setenv", "PATH", "/usr/bin", "--setenv", "HOME", "/tmp/home",
    "--setenv", "TMPDIR", "/tmp", "--setenv", "LC_ALL", "C", "--chdir", "/workspace", "--",
  ];
}
export interface SandboxConfig { runtime: Runtime; workspace: string; mode: PolicyOptions["mode"]; }
export async function execute(config: SandboxConfig, request: Request, signal: AbortSignal, timeoutMs: number): Promise<Outcome> {
  if (signal.aborted) return outcome(request.requestId, "cancelled", "ABORTED_BEFORE_DISPATCH", null, "", "", false, false);
  const command = request.operation === "exec" ?
    ["/usr/bin/bash", "--noprofile", "--norc", "-c", request.arguments.command] :
    ["/usr/bin/bash", "--noprofile", "--norc", "/trusted/" + request.operation + ".sh", request.arguments.path];
  const input = request.operation === "write" ? request.arguments.content : "";
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/bwrap", ["--json-status-fd", "3", ...profile(config.runtime, config.workspace, config.mode), ...command], {
      detached: true, env: { PATH: "/usr/bin", LC_ALL: "C" }, stdio: ["pipe", "pipe", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    let captured = 0, truncated = false, stopped = false, timedOut = false, settled = false;
    const capture = (target: Buffer[], chunk: Buffer) => {
      const keep = Math.min(chunk.length, MAX_OUTPUT - captured);
      if (keep > 0) target.push(Buffer.from(chunk.subarray(0, keep)));
      captured += keep;
      if (keep < chunk.length) truncated = true;
    };
    child.stdout!.on("data", (chunk: Buffer) => capture(stdout, chunk));
    child.stderr!.on("data", (chunk: Buffer) => capture(stderr, chunk));
    let namespacePid: number | undefined;
    let statusBuffer = "";
    let fallback: NodeJS.Timeout | undefined;
    const killNamespace = () => {
      if (!namespacePid) return;
      try { process.kill(namespacePid, "SIGKILL"); } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) child.kill("SIGKILL");
      }
    };
    const status = child.stdio[3];
    if (status instanceof Readable) status.on("data", (chunk: Buffer) => {
      statusBuffer += chunk.toString("utf8");
      if (statusBuffer.length > 4096) { child.kill("SIGKILL"); return; }
      const end = statusBuffer.indexOf("\n");
      if (end >= 0 && namespacePid === undefined) {
        try {
          const value: unknown = JSON.parse(statusBuffer.slice(0, end));
          if (value !== null && typeof value === "object" && "child-pid" in value &&
              typeof value["child-pid"] === "number" && Number.isSafeInteger(value["child-pid"]) && value["child-pid"] > 1) {
            namespacePid = value["child-pid"];
            if (stopped) killNamespace();
          }
        } catch { child.kill("SIGKILL"); }
      }
    });
    const kill = () => {
      stopped = true;
      // Kill namespace PID 1; the kernel kills its descendants and the outer launcher reaps it.
      if (namespacePid) killNamespace();
      else if (!fallback) {
        fallback = setTimeout(() => {
          if (namespacePid) killNamespace();
          else if (child.pid) { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } }
        }, 250);
      }
    };
    const abort = () => kill();
    const timer = setTimeout(() => { timedOut = true; kill(); }, Math.max(1, timeoutMs));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) kill();
    const cleanup = () => { clearTimeout(timer); clearTimeout(fallback); signal.removeEventListener("abort", abort); };
    child.stdin!.on("error", () => {}); // EPIPE when a cancelled/refused worker never reads input.
    child.stdin!.end(input);
    child.on("error", error => {
      if (settled) return;
      settled = true; cleanup(); reject(new SandboxUnavailable(error.message));
    });
    child.on("close", code => {
      if (settled) return;
      settled = true; cleanup();
      const out = Buffer.concat(stdout).toString("utf8"), err = Buffer.concat(stderr).toString("utf8");
      const result = outcome(request.requestId, stopped ? "cancelled" : code === 0 ? "completed" : "failed",
        timedOut ? "TIMEOUT" : stopped ? "CANCELLED" : code === 0 ? "OK" : "EXECUTION_FAILED",
        code, out, err, truncated, request.operation !== "read");
      // JSON escaping can make binary stdout six times larger than its byte capture.
      while (Buffer.byteLength(JSON.stringify(result)) > MAX_FRAME - 1024) {
        if (result.stdout.length >= result.stderr.length) result.stdout = result.stdout.slice(0, Math.floor(result.stdout.length / 2));
        else result.stderr = result.stderr.slice(0, Math.floor(result.stderr.length / 2));
        result.truncated = true;
      }
      resolve(result);
    });
  });
}
function outcome(requestId: string, state: Outcome["state"], code: string, exitCode: number | null,
  stdout: string, stderr: string, truncated: boolean, mayHaveEffects: boolean): Outcome {
  return { requestId, state, code, exitCode, stdout, stderr, truncated, mayHaveEffects };
}
export async function verifySandbox(config: SandboxConfig): Promise<void> {
  const probe: Request = { version: 1, runId: "probe", requestId: "probe", operation: "exec", arguments: {
    command: '[[ -r /proc/self/status && -r /proc/1/status && -d /tmp/home ]] && [[ ! -e /home/agent && ! -e /run && ! -e /workspace/../control ]] && [[ "$HOME" == /tmp/home && "$PATH" == /usr/bin ]] && printf PROFILE_READY',
  } };
  const result = await execute(config, probe, new AbortController().signal, 5000);
  if (result.state !== "completed" || result.stdout !== "PROFILE_READY") {
    throw new SandboxUnavailable(result.stderr || result.code);
  }
}
