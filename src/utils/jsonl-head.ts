import { closeSync, openSync, readSync } from "node:fs";
import { open } from "node:fs/promises";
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
    const tail = pending + decoder.end();
    if (tail.length > 0) visit(tail);
  } finally {
    closeSync(fd);
  }
}

/**
 * Asynchronously read up to `maxBytes` from the end of `file`, looping until
 * short reads complete and trimming any partial first line when truncated.
 */
export async function readFileTail(
  file: string,
  maxBytes: number
): Promise<{ text: string; truncated: boolean }> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    const length = Math.max(0, Math.min(size, maxBytes));
    const start = size - length;
    const buffer = Buffer.allocUnsafe(length);
    let totalRead = 0;
    while (totalRead < length) {
      const { bytesRead } = await handle.read(
        buffer,
        totalRead,
        length - totalRead,
        start + totalRead
      );
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }
    let text = buffer.subarray(0, totalRead).toString("utf8");
    if (start > 0) {
      const firstNewline = text.indexOf("\n");
      if (firstNewline >= 0) text = text.slice(firstNewline + 1);
    }
    return { text, truncated: size > maxBytes };
  } finally {
    await handle.close();
  }
}
