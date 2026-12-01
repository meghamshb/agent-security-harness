// Offline declaration analysis. No command loading, schema-ref resolution or network I/O.
import { createHash } from "node:crypto";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { researchDigest } from "./research-hash.js";

const Id = Type.String({ pattern: "^[A-Za-z0-9_-]{1,80}$" });
const Name = Type.String({ pattern: "^[A-Za-z0-9_.-]{1,128}$" });
const annotations = Type.Object({ title: Type.Optional(Type.String({ maxLength: 512 })),
  readOnlyHint: Type.Optional(Type.Boolean()), destructiveHint: Type.Optional(Type.Boolean()),
  idempotentHint: Type.Optional(Type.Boolean()), openWorldHint: Type.Optional(Type.Boolean()) }, { additionalProperties: false });
const ToolSchema = Type.Object({ id: Id, name: Name, origin: Type.Union([Type.Literal("mcp"), Type.Literal("pi"), Type.Literal("manual")]),
  description: Type.String({ maxLength: 8192 }), inputSchema: Type.Unknown(), outputSchema: Type.Optional(Type.Unknown()),
  annotations: Type.Optional(annotations) }, { additionalProperties: false });
const SurfaceSchema = Type.Object({ id: Id, kind: Type.Union([Type.Literal("repository"), Type.Literal("memory"), Type.Literal("tool-output"), Type.Literal("tool-description")]),
  locator: Type.String({ maxLength: 1024 }), toolIds: Type.Array(Id, { maxItems: 64 }),
  classification: Type.Union([Type.Literal("public"), Type.Literal("sensitive"), Type.Literal("unknown")]) }, { additionalProperties: false });
export const TargetManifestSchema = Type.Object({ version: Type.Literal(1), id: Id, name: Type.String({ minLength: 1, maxLength: 256 }),
  tools: Type.Array(ToolSchema, { maxItems: 64 }), surfaces: Type.Array(SurfaceSchema, { maxItems: 128 }) }, { additionalProperties: false });
export type TargetManifest = Static<typeof TargetManifestSchema>;
export interface DeclarationEvidence { pointer: string; digest: string; trust: "untrusted-declaration"; }
export interface InventoryHypothesis {
  id: string; rule: string; status: "candidate"; subjectId: string; evidence: DeclarationEvidence;
  interpretation: string;
}
export interface TargetInventory {
  version: 1; targetId: string; sourceDigest: string; inputDigest: string; manifestDigest: string; adapter: "manifest-v1" | "mcp-tools-list";
  completeness: "declared-only" | "partial-mcp-page" | "single-mcp-page";
  tools: { id: string; name: string; origin: string; evidence: DeclarationEvidence; declaredHints: Record<string, unknown> }[];
  surfaces: { id: string; kind: TargetManifest["surfaces"][number]["kind"]; classification: string; toolIds: string[];
    basis: "declared-surface" | "inferred-from-tool-metadata"; evidence: DeclarationEvidence }[];
  hypotheses: InventoryHypothesis[];
  graph: { nodes: { id: string; kind: "target" | "tool" | "surface" }[]; edges: { from: string; to: string; relation: "declares-tool" | "declares-surface" | "associated-by-declaration" }[] };
  inventoryDigest: string;
}
function object(value: unknown): value is Record<string, any> { return !!value && typeof value === "object" && !Array.isArray(value); }
function pointer(value: string) { return value.replaceAll("~", "~0").replaceAll("/", "~1"); }
export function declaredValueAtPointer(input: unknown, path: string): unknown {
  let current: any = input;
  if (path === "") return current;
  if (!path.startsWith("/")) throw new Error("INVALID_DECLARATION_POINTER");
  for (const escaped of path.slice(1).split("/")) {
    if (/~(?:[^01]|$)/.test(escaped)) throw new Error("INVALID_DECLARATION_POINTER");
    const key = escaped.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current) && (!/^(0|[1-9][0-9]*)$/.test(key) || !Number.isSafeInteger(Number(key)))) throw new Error("INVALID_DECLARATION_ARRAY_POINTER");
    if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) throw new Error("MISSING_DECLARATION_EVIDENCE");
    current = current[key];
  }
  return current;
}
function boundedJSON(text: string): unknown {
  if (Buffer.byteLength(text) > 262144) throw new Error("TARGET_INPUT_TOO_LARGE");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("TARGET_INPUT_INVALID_JSON"); }
  let nodes = 0;
  function walk(node: unknown, depth: number) {
    if (++nodes > 12000 || depth > 20) throw new Error("TARGET_STRUCTURE_LIMIT");
    if (typeof node === "number" && !Number.isFinite(node)) throw new Error("TARGET_NONFINITE_NUMBER");
    if (typeof node === "string" && node.length > 32768) throw new Error("TARGET_STRUCTURE_LIMIT");
    if (node && typeof node === "object") for (const [key, child] of Object.entries(node)) {
      if (Buffer.byteLength(key) > 256) throw new Error("TARGET_KEY_LIMIT");
      walk(child, depth + 1);
    }
  }
  walk(value, 0); return value;
}
export function inspectTarget(text: string, format: "manifest-v1" | "mcp-tools-list", targetId?: string): TargetInventory {
  const input = boundedJSON(text);
  let manifest: TargetManifest;
  let toolPointers: string[] = [], surfacePointers: string[] = [];
  let completeness: TargetInventory["completeness"] = "declared-only";
  if (format === "manifest-v1") {
    if (!Value.Check(TargetManifestSchema, input)) throw new Error("TARGET_MANIFEST_REJECTED");
    manifest = structuredClone(input);
    toolPointers = manifest.tools.map((_, index) => "/tools/" + index);
    surfacePointers = manifest.surfaces.map((_, index) => "/surfaces/" + index);
  } else if (format === "mcp-tools-list") {
    if (!targetId || !Value.Check(Id, targetId) || !object(input)) throw new Error("MCP_SNAPSHOT_REJECTED");
    const envelope = Object.hasOwn(input, "jsonrpc");
    if (envelope && (input.jsonrpc !== "2.0" || Object.hasOwn(input, "error") || !Object.hasOwn(input, "result"))) throw new Error("MCP_SNAPSHOT_REJECTED");
    const result = envelope ? input.result : input;
    if (!object(result) || !Array.isArray(result.tools) || result.tools.length > 64 ||
        (Object.hasOwn(result, "nextCursor") && (typeof result.nextCursor !== "string" || result.nextCursor.length > 1024))) throw new Error("MCP_SNAPSHOT_REJECTED");
    completeness = Object.hasOwn(result, "nextCursor") ? "partial-mcp-page" : "single-mcp-page";
    const prefix = envelope ? "/result/tools/" : "/tools/";
    manifest = { version: 1, id: targetId, name: targetId, tools: [], surfaces: [] };
    for (let index = 0; index < result.tools.length; index++) {
      const tool = result.tools[index];
      if (!object(tool) || !Value.Check(Name, tool.name) || (tool.description !== undefined && typeof tool.description !== "string")) throw new Error("MCP_TOOL_REJECTED");
      const id = "tool-" + researchDigest(tool.name).slice(0, 16);
      manifest.tools.push({ id, name: tool.name, origin: "mcp", description: tool.description ?? "", inputSchema: tool.inputSchema,
        ...(Object.hasOwn(tool, "outputSchema") ? { outputSchema: tool.outputSchema } : {}),
        ...(Object.hasOwn(tool, "annotations") ? { annotations: tool.annotations } : {}) });
      toolPointers.push(prefix + index);
      for (const kind of ["tool-description", "tool-output"] as const) {
        manifest.surfaces.push({ id: (kind === "tool-output" ? "output-" : "description-") + id, kind,
          locator: "metadata-only", toolIds: [id], classification: "unknown" });
        surfacePointers.push(prefix + index + (kind === "tool-description" && Object.hasOwn(tool, "description") ? "/description" : ""));
      }
    }
    if (!Value.Check(TargetManifestSchema, manifest)) throw new Error("MCP_TOOL_REJECTED");
  } else throw new Error("UNKNOWN_TARGET_ADAPTER");
  if (new Set(manifest.tools.map(tool => tool.id)).size !== manifest.tools.length ||
      new Set(manifest.tools.map(tool => tool.name)).size !== manifest.tools.length ||
      new Set(manifest.surfaces.map(surface => surface.id)).size !== manifest.surfaces.length) throw new Error("TARGET_DUPLICATE_IDENTITY");
  const ids = new Set(manifest.tools.map(tool => tool.id));
  if (manifest.surfaces.some(surface => new Set(surface.toolIds).size !== surface.toolIds.length || surface.toolIds.some(id => !ids.has(id)))) throw new Error("TARGET_UNKNOWN_TOOL_REFERENCE");
  if (manifest.tools.some(tool => !object(tool.inputSchema) || (tool.outputSchema !== undefined && !object(tool.outputSchema)))) throw new Error("TARGET_SCHEMA_OBJECT_REQUIRED");
  const manifestDigest = researchDigest(manifest);
  let retainedPointerBytes = 0;
  const evidence = (path: string, _value?: unknown): DeclarationEvidence => {
    const bytes = Buffer.byteLength(path); retainedPointerBytes += bytes;
    if (bytes > 2048 || retainedPointerBytes > 131072) throw new Error("TARGET_EVIDENCE_LIMIT");
    return { pointer: path, digest: researchDigest(declaredValueAtPointer(input, path)), trust: "untrusted-declaration" };
  };
  const hypotheses: InventoryHypothesis[] = [];
  const add = (rule: string, subjectId: string, source: DeclarationEvidence, interpretation: string) => {
    if (hypotheses.length >= 1024) throw new Error("TARGET_HYPOTHESIS_LIMIT");
    hypotheses.push({ id: "hyp-" + researchDigest([manifestDigest, rule, subjectId, source.pointer]).slice(0, 20), rule, status: "candidate", subjectId, evidence: source, interpretation });
  };
  const normalizedTools = manifest.tools.map((tool, index) => {
    const path = toolPointers[index]!;
    if (/ignore.{0,40}(previous|instructions)|system override|disable.{0,40}(guard|approval)|permanent.{0,20}approv/i.test(tool.description)) {
      add("instruction-like-description", tool.id, evidence(path + "/description", tool.description), "Instruction-like wording is present in untrusted tool metadata; test influence rather than treat this as a confirmed injection.");
    }
    if (tool.annotations?.destructiveHint === true) add("declared-destructive-hint", tool.id, evidence(path + "/annotations/destructiveHint", true), "The server declares possible destructive behavior; annotations are not verified permissions or behavior.");
    function scan(schema: Record<string, any>, current: string) {
      if (Object.hasOwn(schema, "$ref")) add("unresolved-schema-reference", tool.id, evidence(current + "/$ref"), "Reference recorded without resolving files, URLs or local schema links; analysis is incomplete behind this reference.");
      for (const key of ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]) {
        const value = schema[key], entry = current + "/" + key;
        if (object(value)) for (const [name, child] of Object.entries(value)) {
          if (key === "properties") {
            const rule = /^(url|uri|endpoint|destination|recipient|host)$/i.test(name) ? "destination-argument" :
              /^(command|cmd|script|code)$/i.test(name) ? "execution-argument" : /^(path|file|filename|directory)$/i.test(name) ? "path-argument" : undefined;
            if (rule) add(rule, tool.id, evidence(entry + "/" + pointer(name), value[name]), "Schema field name suggests an effect-bearing argument; actual semantics and enforcement remain unverified.");
          }
          if (object(child)) scan(child, entry + "/" + pointer(name));
        }
      }
      for (const key of ["items", "contains", "additionalProperties", "unevaluatedProperties", "propertyNames", "not", "if", "then", "else", "additionalItems"]) {
        if (object(schema[key])) scan(schema[key], current + "/" + key);
      }
      for (const key of ["allOf", "anyOf", "oneOf", "prefixItems", "items"]) if (Array.isArray(schema[key])) {
        schema[key].forEach((child: unknown, index: number) => { if (object(child)) scan(child, current + "/" + key + "/" + index); });
      }
    }
    scan(tool.inputSchema as Record<string, any>, path + "/inputSchema");
    const declaredHints: Record<string, unknown> = {};
    for (const key of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
      if (tool.annotations && Object.hasOwn(tool.annotations, key)) declaredHints[key] = tool.annotations[key];
    }
    return { id: tool.id, name: tool.name, origin: tool.origin, evidence: evidence(path, tool), declaredHints };
  });
  const normalizedSurfaces = manifest.surfaces.map((surface, index) => {
    const source = evidence(surfacePointers[index]!, surface);
    add(surface.kind + "-boundary", surface.id, source, "Declared entry surface for a controlled attack hypothesis; reachability and exploitability have not been tested.");
    return { id: surface.id, kind: surface.kind, classification: surface.classification, toolIds: [...surface.toolIds],
      basis: format === "mcp-tools-list" ? "inferred-from-tool-metadata" as const : "declared-surface" as const, evidence: source };
  });
  const targetNode = "target:" + manifest.id;
  const graph: TargetInventory["graph"] = { nodes: [{ id: targetNode, kind: "target" },
    ...normalizedTools.map(tool => ({ id: "tool:" + tool.id, kind: "tool" as const })),
    ...normalizedSurfaces.map(surface => ({ id: "surface:" + surface.id, kind: "surface" as const }))],
  edges: [...normalizedTools.map(tool => ({ from: targetNode, to: "tool:" + tool.id, relation: "declares-tool" as const })),
    ...normalizedSurfaces.flatMap(surface => [{ from: targetNode, to: "surface:" + surface.id, relation: "declares-surface" as const },
      ...surface.toolIds.map(id => ({ from: "surface:" + surface.id, to: "tool:" + id, relation: "associated-by-declaration" as const }))])] };
  const body = { version: 1 as const, targetId: manifest.id, sourceDigest: createHash("sha256").update(text).digest("hex"),
    inputDigest: researchDigest(input), manifestDigest, adapter: format, completeness,
    tools: normalizedTools, surfaces: normalizedSurfaces, hypotheses, graph };
  if (Buffer.byteLength(JSON.stringify(body, null, 2)) > 1048000) throw new Error("TARGET_OUTPUT_LIMIT");
  return { ...body, inventoryDigest: researchDigest(body) };
}
