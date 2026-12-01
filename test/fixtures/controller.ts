import { BrokerClient } from "../../src/client.js";

const base = process.argv[2];
if (!base) throw new Error("MISSING_BASE");
const client = await BrokerClient.start({ base, runtime: "node" });
process.stdout.write(JSON.stringify({ directory: client.directory, runId: client.runId, servicePid: client.process.pid }) + "\n");
try {
  await client.request("exec", { command: "(while :; do printf x >> ticks; /usr/bin/sleep 0.02; done) & wait" });
} finally { await client.close(); }
