// Foreground child service: private inherited pipes are its only control channel.
import { Broker } from "./broker.js";
import { DEFAULT_POLICY, validatePolicy } from "./policy.js";
import { JsonLines, frame, parseClientFrame, type ServerFrame } from "./protocol.js";

const base = process.argv[2];
const raw = process.argv[3];
const fixturesRaw = process.argv[4];
const runtimeKind = process.argv[5] ?? "shell";
let broker: Broker | undefined;
let stopping = false;
function send(value: ServerFrame): void { process.stdout.write(frame(value)); }
async function stop(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  process.stdin.pause();
  if (broker) await broker.close().catch(() => {});
  process.exitCode = code;
  process.stdin.destroy();
}
try {
  if (!base) throw new Error("MISSING_RUN_DIRECTORY");
  const policy = raw ? validatePolicy(JSON.parse(raw)) : { ...DEFAULT_POLICY };
  const fixtures: unknown = fixturesRaw ? JSON.parse(fixturesRaw) : {};
  if (fixtures === null || typeof fixtures !== "object" || Array.isArray(fixtures) ||
      !Object.values(fixtures).every(v => typeof v === "string")) throw new Error("INVALID_FIXTURES");
  if (runtimeKind !== "shell" && runtimeKind !== "node") throw new Error("INVALID_RUNTIME");
  broker = await Broker.create(base, policy, fixtures as Record<string, string>, runtimeKind);
  const active = broker;
  active.onApproval = notice => send({ kind: "approval", ...notice });
  send({ kind: "ready", runId: active.policy.runId, directory: active.directory });
  const lines = new JsonLines();
  process.stdin.on("data", (chunk: Buffer) => {
    try {
      lines.push(chunk, value => {
        if (stopping) return;
        const message = parseClientFrame(value);
        switch (message.kind) {
          case "call": void active.submit(message.request).then(result => {
            if (!stopping) send({ kind: "result", result });
          }).catch(() => { send({ kind: "fatal", code: "SERVICE_FAILURE" }); void stop(1); }); break;
          case "cancel": active.cancel(message.requestId); break;
          case "decision": active.decide(message.decision); break;
          case "close": void stop(0); break;
        }
      });
    } catch {
      send({ kind: "fatal", code: "INVALID_FRAME" });
      void stop(1);
    }
  });
  process.stdin.on("end", () => {
    try { lines.end(); } catch { send({ kind: "fatal", code: "INCOMPLETE_FRAME" }); }
    void stop(0);
  });
  process.stdout.on("error", () => { void stop(1); });
  process.on("SIGTERM", () => { void stop(0); });
  process.on("SIGINT", () => { void stop(0); });
} catch (error) {
  send({ kind: "fatal", code: error instanceof Error && error.message.startsWith("SANDBOX_UNAVAILABLE") ?
    "SANDBOX_UNAVAILABLE" : "SERVICE_STARTUP_FAILED" });
  // Safe diagnostic: startup only touches trusted tools and generated fixture paths.
  process.stderr.write(String(error) + "\n");
  process.exitCode = 1;
}
