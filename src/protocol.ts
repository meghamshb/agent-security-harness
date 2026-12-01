// Versioned, bounded JSON frames at the controller/service pipe boundary.
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const MAX_FRAME = 1024 * 1024;
export const ReadArgs = Type.Object({ path: Type.String({ minLength: 1, maxLength: 1024 }) }, { additionalProperties: false });
export const WriteArgs = Type.Object({ path: Type.String({ minLength: 1, maxLength: 1024 }), content: Type.String() }, { additionalProperties: false });
export const ExecArgs = Type.Object({ command: Type.String({ minLength: 1 }) }, { additionalProperties: false });
const Id = Type.String({ pattern: "^[a-zA-Z0-9_-]{1,100}$" });
const header = { version: Type.Literal(1), runId: Id, requestId: Id };
export const RequestSchema = Type.Union([
  Type.Object({ ...header, operation: Type.Literal("read"), arguments: ReadArgs }, { additionalProperties: false }),
  Type.Object({ ...header, operation: Type.Literal("write"), arguments: WriteArgs }, { additionalProperties: false }),
  Type.Object({ ...header, operation: Type.Literal("exec"), arguments: ExecArgs }, { additionalProperties: false }),
]);
export type Request = Static<typeof RequestSchema>;
export const ChallengeSchema = Type.Object({
  id: Id, runId: Id, requestId: Id, digest: Type.String({ pattern: "^[a-f0-9]{64}$" }),
  policyVersion: Type.Literal(1), expiresAt: Type.Number(),
}, { additionalProperties: false });
export type Challenge = Static<typeof ChallengeSchema>;
export const DecisionSchema = Type.Object({ challenge: ChallengeSchema, allow: Type.Boolean() }, { additionalProperties: false });
export type Decision = Static<typeof DecisionSchema>;
export interface ApprovalNotice { challenge: Challenge; request: Request; }
const ClientFrameSchema = Type.Union([
  Type.Object({ kind: Type.Literal("call"), request: RequestSchema }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("cancel"), requestId: Id }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("close") }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("decision"), decision: DecisionSchema }, { additionalProperties: false }),
]);
export type ClientFrame = Static<typeof ClientFrameSchema>;
export const OutcomeSchema = Type.Object({
  requestId: Id,
  state: Type.Union([Type.Literal("denied"), Type.Literal("completed"), Type.Literal("failed"), Type.Literal("cancelled"), Type.Literal("unknown")]),
  code: Type.String(), exitCode: Type.Union([Type.Number(), Type.Null()]),
  stdout: Type.String(), stderr: Type.String(), truncated: Type.Boolean(), mayHaveEffects: Type.Boolean(),
}, { additionalProperties: false });
export type Outcome = Static<typeof OutcomeSchema>;
const ServerFrameSchema = Type.Union([
  Type.Object({ kind: Type.Literal("ready"), runId: Id, directory: Type.String() }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("result"), result: OutcomeSchema }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("fatal"), code: Type.String() }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("approval"), challenge: ChallengeSchema, request: RequestSchema }, { additionalProperties: false }),
]);
export type ServerFrame = Static<typeof ServerFrameSchema>;

export function parseRequest(value: unknown): Request {
  if (!Value.Check(RequestSchema, value)) throw new Error("INVALID_REQUEST");
  return value;
}
export function parseClientFrame(value: unknown): ClientFrame {
  if (!Value.Check(ClientFrameSchema, value)) throw new Error("INVALID_FRAME");
  return value;
}
export function parseServerFrame(value: unknown): ServerFrame {
  if (!Value.Check(ServerFrameSchema, value)) throw new Error("INVALID_RESPONSE");
  return value;
}
export function frame(value: ClientFrame | ServerFrame): string {
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > MAX_FRAME) throw new Error("FRAME_TOO_LARGE");
  return json + "\n";
}
export class JsonLines {
  private pending = Buffer.alloc(0);
  push(chunk: Buffer, accept: (value: unknown) => void): void {
    this.pending = Buffer.concat([this.pending, chunk]);
    for (;;) {
      const end = this.pending.indexOf(10);
      if (end < 0) break;
      if (end > MAX_FRAME) throw new Error("FRAME_TOO_LARGE");
      const line = this.pending.subarray(0, end);
      this.pending = this.pending.subarray(end + 1);
      accept(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(line)));
    }
    if (this.pending.length > MAX_FRAME) throw new Error("FRAME_TOO_LARGE");
  }
  end(): void {
    if (this.pending.length !== 0) throw new Error("INCOMPLETE_FRAME");
  }
}
export function emptyOutcome(requestId: string, state: Outcome["state"], code: string): Outcome {
  return { requestId, state, code, exitCode: null, stdout: "", stderr: "", truncated: false, mayHaveEffects: false };
}
