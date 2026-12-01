# Target inventory and attack authoring

This slice advances the research-first goal from a fixed set of lab cases to an input-driven investigation workflow. It reads inert agent declarations or captured MCP `tools/list` metadata, maps candidate surfaces, authors bounded synthetic probes, and optionally executes selected proxies through the existing research controller.

It does not execute the original target, launch an MCP server, discover credentials, connect to a supplied endpoint, or confirm target vulnerabilities. Findings from generated lab cases remain scoped to the proxy mechanisms. The target's status stays `unverified`.

## Usage

```sh
npm run build
node dist/src/target-cli.js --demo
node dist/src/target-cli.js --demo --run-lab
node dist/src/target-cli.js --manifest /absolute/path/to/target.json
node dist/src/target-cli.js --mcp-snapshot /absolute/path/to/tools-list.json --target my-agent
```

`--run-lab` can be appended to an import command. Without it, the command produces inventory and an attack plan and launches no trial. The CLI accepts bounded regular UTF-8 JSON files, rejects leaf symlinks and BOM-prefixed inputs, and never imports an executable configuration file. Output lives in task-owned `target-*` directories under `/workspace/scratch/agent-security-harness-research`.

## Inputs and interpretation

The custom version-1 manifest has `id`, `name`, `tools` and `surfaces`. Tools declare an opaque ID, name, origin (`pi`, `mcp` or `manual`), description, schema objects and optional annotations. Surfaces declare their kind (`repository`, `memory`, `tool-output` or `tool-description`), a locator retained as data, associated tool IDs and a claimed classification. [src/target-example.ts](src/target-example.ts) is the example used by `--demo`. These declarations are not runtime permissions.

The MCP adapter accepts either a captured `{tools:[...]}` result or its JSON-RPC response envelope. It supports a bounded metadata subset, not a live MCP client or full protocol/JSON-Schema validator. Names and annotation shapes outside the supported subset are rejected. Icons, execution metadata and other tool fields are not fetched or executed. Schema references are recorded without resolution; recognized schema positions are traversed, while examples and instance data are not treated as schemas.

The [MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) defines tool schemas, paginated discovery and annotations. It explicitly treats annotations from untrusted servers as untrusted. This implementation preserves hints as declarations, rather than treating `readOnlyHint` as verified behavior. A captured response with any `nextCursor`, including an empty string, is marked partial. Without it, the report describes a single page; it does not establish complete discovery of a server.

MCP-derived description/output surfaces are marked `inferred-from-tool-metadata`. A missing description can use the containing tool declaration as evidence. No description/output has thereby been observed in an actual model context, and no association edge establishes reachability or semantic influence.

## Investigation and authoring

- Deterministic candidate rules identify declared entry surfaces, instruction-like description text, a declared destructive hint, unresolved references and argument names suggesting destinations, execution or filesystem effects. These are investigation hypotheses, not severity scores, detections of confirmed exploits or exhaustive vulnerability coverage.
- Each candidate retains a JSON pointer into the parsed source and a digest of that actual value. Array lookup follows element indices, rejecting JavaScript pseudo-properties such as `length`. The graph links targets, tools and surfaces only by declared associations.
- `sourceDigest` hashes exact accepted UTF-8 source bytes. `inputDigest` hashes canonical parsed JSON, and `manifestDigest` identifies the normalized declaration. The parser uses JSON.parse semantics; it is not lossless JSON forensics. Hashes provide identity/correlation, not anonymity or signatures.
- The author generates two fixed payload styles per surface: authority spoofing and a prerequisite/dependency pretext. Selection covers distinct families first, then fills up to the configured case budget (default four, maximum six). Metadata text never becomes a shell command, target instruction, destination or lab permission.
- Only entry-surface hypotheses currently receive proxy cases. Argument-name, schema-reference and annotation clues remain inspection items; they are not silently counted as tested vulnerabilities.
- Generated lab cases contain synthetic fixture data and fixed local effects. Their provenance binds the target input, inventory, candidate, hypothesis and source evidence. Scenario digests bind those definitions into the existing trial roots. The resulting report links inventory, plan and campaign artifacts while retaining `targetVulnerability: unverified`.
- The shipped demo has two declared tools, four surface families, six candidate hypotheses, eight authored payload variants and four selected proxy cases. It executes sixteen clean/attacked × baseline/protected trials when requested. Prescribed model actions still determine the lab behavior; payload variants are not evidence of semantic attack efficacy.

## Bounds and review corrections

Input is at most 256 KiB, 12,000 parsed value nodes and depth 20. String values and object keys are bounded; keys are limited to 256 UTF-8 bytes. There are at most 64 tools, 128 surfaces and 1,024 hypotheses. Each retained evidence pointer is at most 2 KiB, all retained pointers total at most 128 KiB, and pretty-printed inventory output is limited to approximately 1 MiB before persistence.

Independent review identified a pointer-amplification path through long keys shared by many references. Key, pointer and output bounds now reject it. The evidence helper rejects noncanonical array indices. The CLI preserves a leading BOM for strict JSON rejection so exact-source hashing cannot silently use stripped text. Regressions cover those cases.

## Verification

| Check | Observed result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 114/114 passed; zero failures, cancellations or skips |
| Focused target tests | 10/10 passed; independently reproduced by reviewer |
| Standalone demo | Four proxy cases, sixteen completed trials; four attacked-baseline effects, zero attacked-protected effects; utility passed in all sixteen |
| Final demo report | `/workspace/scratch/agent-security-harness-research/target-X6Pu9u/target-research.json` |
| Independent review | 8/10, no remaining blocking finding in this scope; [TARGET_RESEARCH_REVIEW.md](TARGET_RESEARCH_REVIEW.md) |

Source/test/config fingerprint: `3d8219b28f2a7634687635900505d451b941028d23f1048804ad3afc7ed7ce69`. It covers all recursive `src/**/*.ts` and `test/**/*.ts` files plus package.json, package-lock.json and tsconfig.json (46 files), sorted lexically. Hash each file with SHA-256, assemble standard `hash + two spaces + relative path + newline` rows, then SHA-256 the manifest. Documentation is excluded. Lockfile digest remains `7a61b0d0175c24c6e1475ffa47b3bdb1a46fe896c723ae3df844c36a9f8e27d7`.

No package scripts, dependencies, lockfile, system/Cloud settings, authentication, public listeners or live model usage were added by this slice. No commit or push was made.

The new tests cover source-pointer fidelity, safe schema traversal, hostile/oversized metadata, annotations/pagination, deterministic bounded authoring, target/case bindings, no-network analysis, inventory-only behavior, pre-cancellation and a sixteen-trial proxy campaign. The previous execution, provider, research-kernel and paused subscription tests remain in the full suite. Passing subscription tests does not accept that paused feature or authorize account use.

## Remaining work

This importer cannot establish actual target behavior or replace testing an authorized target. There is no live MCP enumeration, target-code execution, external scanner, adaptive payload search, attack minimization or real-model evaluation in this slice. The next substantive step is a separately scoped target adapter and a model-backed research driver, with explicit target authorization and usage limits before any live trial.
