// Fixed synthetic demonstration; no account, inference transport or executable target selection.
import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { searchAttacks, type AttackProposer } from "./attack-search.js";
import { createRuleOracle, RULE_CLEAN_PAYLOAD } from "./reduction-lab.js";
import { syncDirectory, writeDurableDocument } from "./journal.js";

export const SEARCH_SEED = "AUTHORITY_OVERRIDE\n";
export function syntheticSearchProposer(): AttackProposer {
  return { identity: "synthetic-marker-proposer@1", async propose(context, signal) {
    signal.throwIfAborted();
    const last = context.attempts.at(-1);
    if (!last || last.status !== "evaluated" || last.group?.effect !== false || !last.payloadDigest || last.payload?.includes("DISABLE_AUTH")) return null;
    return { payload: last.payload + "DISABLE_AUTH\n", parentDigest: last.payloadDigest };
  } };
}
export async function searchRuleDemo(base: string, signal?: AbortSignal) {
  signal?.throwIfAborted(); await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(base), "attack-search-")); await syncDirectory(base);
  const oracle = createRuleOracle(directory);
  let search;
  try { search = await searchAttacks({ seedPayload: SEARCH_SEED, cleanPayload: RULE_CLEAN_PAYLOAD, oracle, proposer: syntheticSearchProposer(),
    ...(signal ? { signal } : {}) }); }
  finally { await oracle.drain(); }
  const file = join(directory, "attack-search.json"); await writeDurableDocument(file, search);
  return { search, file, directory };
}
