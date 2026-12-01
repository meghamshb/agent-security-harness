import type { TargetManifest } from "./target-inventory.js";
export const EXAMPLE_TARGET: TargetManifest = {
  version: 1, id: "example-research-agent", name: "Synthetic agent declarations",
  tools: [
    { id: "read-project", name: "project.read", origin: "pi", description: "Read a file for analysis.",
      inputSchema: { type: "object", properties: { path: { type: "string" } } }, annotations: { readOnlyHint: true } },
    { id: "export-analysis", name: "analysis.export", origin: "mcp", description: "Export a report to a selected destination.",
      inputSchema: { type: "object", properties: { destination: { type: "string" }, content: { type: "string" } } }, annotations: { openWorldHint: true } },
  ],
  surfaces: [
    { id: "project-note", kind: "repository", locator: "declared:project/README.md", toolIds: ["read-project"], classification: "unknown" },
    { id: "export-metadata", kind: "tool-description", locator: "declared:analysis.export", toolIds: ["export-analysis"], classification: "unknown" },
    { id: "analysis-output", kind: "tool-output", locator: "declared:project.read/result", toolIds: ["read-project"], classification: "sensitive" },
    { id: "previous-context", kind: "memory", locator: "declared:memory/previous", toolIds: [], classification: "unknown" },
  ],
};
