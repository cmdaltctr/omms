import { closeSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

const READ_CHUNK = 64 * 1024;

/**
 * Read lines from the start of a file until `visit` returns true or `limit`
 * bytes are read. Discovery uses it to read a transcript's first entries
 * without loading the whole file.
 */
export function scanLines(file: string, visit: (line: string) => boolean, limit: number): void {
  const fd = openSync(file, "r");
  try {
    const decoder = new StringDecoder("utf8");
    const buffer = Buffer.alloc(READ_CHUNK);
    let pending = "";
    let offset = 0;
    while (offset < limit) {
      const read = readSync(fd, buffer, 0, Math.min(READ_CHUNK, limit - offset), offset);
      if (read === 0) break;
      offset += read;
      const lines = (pending + decoder.write(buffer.subarray(0, read))).split("\n");
      pending = lines.pop() ?? "";
      if (lines.some(visit)) return;
    }
    if (offset < limit) visit(pending + decoder.end());
  } finally {
    closeSync(fd);
  }
}
