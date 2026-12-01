// Explicit local input only. No artifact-reference traversal, executable imports or network fetching.
import { open, constants } from "node:fs/promises";
export async function readArtifactJSON(path: string, maxBytes = 1048576): Promise<unknown> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 1048576) throw new Error("INSPECTION_INVALID_READ_LIMIT");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error("INSPECTION_INPUT_NOT_BOUNDED_REGULAR_FILE");
    const bytes = Buffer.alloc(maxBytes + 1); let length = 0;
    while (length < bytes.length) {
      const read = await file.read(bytes, length, bytes.length - length, length);
      if (!read.bytesRead) break; length += read.bytesRead;
    }
    if (length > maxBytes) throw new Error("INSPECTION_INPUT_TOO_LARGE");
    return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length)));
  } finally { await file.close(); }
}
