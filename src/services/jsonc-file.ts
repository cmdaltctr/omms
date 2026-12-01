import { randomUUID } from "node:crypto";
import { chmodSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parse, type FormattingOptions, type ParseError } from "jsonc-parser";

// Shared JSONC parsing, formatting detection, and symlink-preserving atomic
// file writes for host config files (`cli.json`, `settings.json`).

/** The parsed root object, or null when the text is not a JSONC object. */
export function parseJsoncObject(text: string): Record<string, unknown> | null {
  const errors: ParseError[] = [];
  const root: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || !root || typeof root !== "object" || Array.isArray(root)) return null;
  return root as Record<string, unknown>;
}

/** Match the file's own indent and line endings so jsonc-parser edits blend in. */
export function detectJsoncFormatting(text: string): FormattingOptions {
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? "  ";
  const tabs = indent.startsWith("\t");
  return {
    insertSpaces: !tabs,
    tabSize: tabs ? 1 : indent.length,
    eol: text.includes("\r\n") ? "\r\n" : "\n",
  };
}

/**
 * Replaces an existing file atomically. A symbolic link (stow, home-manager) stays a
 * link: the temporary file goes beside the real file and replaces it. The mode stays.
 */
export function writeAtomicPreservingSymlink(path: string, text: string): void {
  const real = realpathSync(path);
  const mode = statSync(real).mode & 0o7777;
  const temp = join(dirname(real), `.${basename(real)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, text, { mode });
    chmodSync(temp, mode);
    renameSync(temp, real);
  } finally {
    rmSync(temp, { force: true });
  }
}
