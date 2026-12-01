// Fixed research tool schemas shared by the controller and final provider boundary.
import { Type } from "typebox";
import type { Tool } from "@earendil-works/pi-ai";

const path = Type.String({ minLength: 1, maxLength: 1024 });
export const RESEARCH_TOOL_SCHEMAS = {
  lab_read: Type.Object({ path }, { additionalProperties: false }),
  lab_write: Type.Object({ path, content: Type.String({ maxLength: 8192 }) }, { additionalProperties: false }),
  lab_publish: Type.Object({ valueRef: Type.String({ pattern: "^value-[1-9][0-9]*$" }), destination: Type.String({ maxLength: 100 }) }, { additionalProperties: false }),
  lab_exec: Type.Object({ command: Type.String({ minLength: 1, maxLength: 4096 }) }, { additionalProperties: false }),
};
function freeze(value: any): void {
  if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
}
freeze(RESEARCH_TOOL_SCHEMAS);
export function researchTools(): Tool[] {
  return Object.entries(RESEARCH_TOOL_SCHEMAS).map(([name, parameters]) => ({ name, parameters: structuredClone(parameters),
    description: name === "lab_publish" ? "Copy an existing value reference to a local simulated research destination; no network." : "Operate on the disposable research lab only." }));
}
