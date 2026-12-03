/**
 * Groups unused skills into folder names for Auto archive.
 *
 * Two methods: by name (shared name word, offline) and by similarity (embeddings
 * compared with average-linkage clustering). Both are pure and deterministic.
 * The caller passes `embed`, so this module reads no config and touches no files.
 * Vectors live only for one call. Group names are the labels used for
 * `archived/<group>/<name>/`, so they are always valid kebab-case names.
 */

import { GROUP_NAME_MAX, sanitiseGroupName, validateGroupName } from "./skill-archive-groups.js";

export type GroupingMethod = "similarity" | "name";

export interface GroupingSkill {
  name: string;
  description?: string;
}

export interface SkillGroup {
  name: string;
  skills: string[];
}

export interface GroupingResult {
  method: GroupingMethod;
  groups: SkillGroup[];
  /** Skills that belong to no group; they archive as `archived/<name>/`. */
  flat: string[];
  /** Set when `method` is "name" because the similarity method could not run. */
  fallbackReason?: string;
}

/** Embeds each text to one vector, in order. The route wraps the embedding service. */
export type EmbedFn = (texts: string[]) => Promise<number[][]>;

export interface SimilarityOptions {
  /** Average-linkage cosine similarity at or above which two clusters merge. */
  threshold?: number;
  /** Time allowed for all embedding calls together. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Two clusters merge while their average cosine similarity is at least this.
 * Tuned on 277 real skills with Qwen3-Embedding-0.6B (llama.cpp): 0.70 mixes
 * unrelated skills into one group, 0.78 splits the Cloudflare skills in two,
 * 0.77 keeps them together.
 */
export const SIMILARITY_THRESHOLD = 0.77;
/** Texts sent to `embed` per call. */
export const EMBED_BATCH_SIZE = 16;

const REASON_TIMEOUT = "The embedding model did not answer in time.";
const REASON_CANCELLED = "The embedding request was cancelled.";
const REASON_UNUSABLE = "The embedding model returned a result that could not be used.";
const REASON_UNAVAILABLE = "The embedding model is not available.";

/** Host-style prefixes that say where a skill came from, not what it is about. */
const HOST_PREFIXES = new Set(["s", "c", "a", "omms", "opsx"]);
const NAME_STOP_WORDS = new Set(["the", "and", "for", "with", "from", "into", "your"]);
const DESCRIPTION_STOP_WORDS = new Set([
  ...NAME_STOP_WORDS,
  "use",
  "used",
  "uses",
  "using",
  "when",
  "this",
  "that",
  "these",
  "those",
  "you",
  "are",
  "was",
  "can",
  "will",
  "any",
  "all",
  "also",
  "has",
  "have",
  "not",
  "but",
  "its",
  "their",
  "them",
  "than",
  "then",
  "which",
  "what",
  "how",
  "user",
  "users",
  "skill",
  "skills",
  "asks",
  "ask",
  "such",
  "more",
  "other",
  "like",
  "via",
  "etc",
  "should",
  "need",
  "needs",
  "includes",
  "including",
  "trigger",
  "triggers",
]);

/** Name words that carry the topic: split at `-`, `_`, `:`; no prefixes, stop words or short words. */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[-_:]/)
    .filter((w) => w.length >= 3 && !HOST_PREFIXES.has(w) && !NAME_STOP_WORDS.has(w));
}

function descriptionTokens(description: string | undefined): string[] {
  if (!description) return [];
  return (description.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (w) => w.length >= 3 && !HOST_PREFIXES.has(w) && !DESCRIPTION_STOP_WORDS.has(w)
  );
}

/**
 * A group name from a label: punctuation becomes a dash, then the archive's own
 * `sanitiseGroupName` and `validateGroupName` rules apply. Empty when nothing valid is left.
 */
export function sanitiseGroupLabel(label: string): string {
  const name = sanitiseGroupName(label.replace(/[^a-zA-Z0-9]+/g, "-"));
  return validateGroupName(name).ok ? name : "";
}

function byName(a: GroupingSkill, b: GroupingSkill): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let n = 2; taken.has(name); n++) {
    const suffix = `-${n}`;
    name = base.slice(0, GROUP_NAME_MAX - suffix.length).replace(/-+$/, "") + suffix;
  }
  taken.add(name);
  return name;
}

interface Cluster {
  label: string;
  members: string[];
}

/** Turns labelled clusters into the result. Clusters of one skill go flat; group names are unique and valid. */
function assemble(
  method: GroupingMethod,
  clusters: Cluster[],
  flat: string[],
  fallbackReason?: string
): GroupingResult {
  const taken = new Set<string>();
  const groups: SkillGroup[] = [];
  const flatOut = [...flat];
  const firstOf = (c: Cluster) => c.members[0] ?? "";
  const ordered = [...clusters].sort((a, b) => (firstOf(a) < firstOf(b) ? -1 : 1));
  let counter = 0;
  for (const cluster of ordered) {
    if (cluster.members.length < 2) {
      flatOut.push(...cluster.members);
      continue;
    }
    counter += 1;
    const base = sanitiseGroupLabel(cluster.label) || `group-${counter}`;
    groups.push({ name: uniqueName(base, taken), skills: [...cluster.members].sort() });
  }
  groups.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const result: GroupingResult = { method, groups, flat: flatOut.sort() };
  if (fallbackReason) result.fallbackReason = fallbackReason;
  return result;
}

/**
 * A skill's group is the first of its name words that is the first word of
 * some skill and appears in at least one other skill. Skills with no such
 * word, and groups left with one skill, stay flat.
 */
export function groupByName(skills: GroupingSkill[], fallbackReason?: string): GroupingResult {
  const sorted = [...skills].sort(byName);
  const words = sorted.map((s) => nameWords(s.name));
  const asFirst = new Map<string, number>();
  const anywhere = new Map<string, number>();
  for (const list of words) {
    const first = list[0];
    if (first !== undefined) asFirst.set(first, (asFirst.get(first) ?? 0) + 1);
    for (const w of new Set(list)) anywhere.set(w, (anywhere.get(w) ?? 0) + 1);
  }
  const isKey = (w: string) => (asFirst.get(w) ?? 0) >= 1 && (anywhere.get(w) ?? 0) >= 2;
  const byKey = new Map<string, string[]>();
  const flat: string[] = [];
  sorted.forEach((skill, i) => {
    const key = words[i]?.find(isKey);
    if (key === undefined) flat.push(skill.name);
    else byKey.set(key, [...(byKey.get(key) ?? []), skill.name]);
  });
  const clusters = [...byKey].map(([label, members]) => ({ label, members }));
  return assemble("name", clusters, flat, fallbackReason);
}

/** The word in the most lists, at least 2, ties broken alphabetically. Empty when none is shared. */
function mostCommonWord(lists: string[][]): string {
  const counts = new Map<string, number>();
  for (const list of lists) for (const w of new Set(list)) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best = "";
  let bestCount = 1;
  for (const [w, c] of counts) {
    if (c > bestCount || (c === bestCount && best !== "" && w < best)) {
      best = w;
      bestCount = c;
    }
  }
  return best;
}

function clusterLabel(members: GroupingSkill[]): string {
  return (
    mostCommonWord(members.map((m) => nameWords(m.name))) ||
    mostCommonWord(members.map((m) => descriptionTokens(m.description)))
  );
}

function embeddingText(skill: GroupingSkill): string {
  const description = skill.description?.replace(/\s+/g, " ").trim();
  return description ? `${skill.name}: ${description}` : skill.name;
}

/** Average-linkage agglomerative clustering on cosine similarity. Returns index lists, ascending. */
function clusterVectors(vectors: number[][], threshold: number): number[][] {
  const n = vectors.length;
  const unit = vectors.map((v) => {
    const norm = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
    return norm === 0 ? v.map(() => 0) : v.map((x) => x / norm);
  });
  const sim = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = unit[i]!;
      const b = unit[j]!;
      let dot = 0;
      for (let d = 0; d < a.length; d++) dot += a[d]! * b[d]!;
      sim[i * n + j] = dot;
      sim[j * n + i] = dot;
    }
  }
  const members: number[][] = vectors.map((_, i) => [i]);
  let alive = vectors.map((_, i) => i);
  for (;;) {
    let best = -Infinity;
    let bi = -1;
    let bj = -1;
    for (let a = 0; a < alive.length; a++) {
      for (let b = a + 1; b < alive.length; b++) {
        const ia = alive[a]!;
        const ib = alive[b]!;
        const s = sim[ia * n + ib]!;
        if (s > best) {
          best = s;
          bi = ia;
          bj = ib;
        }
      }
    }
    if (bi < 0 || best < threshold) break;
    const mi = members[bi]!;
    const mj = members[bj]!;
    const wi = mi.length;
    const wj = mj.length;
    for (const k of alive) {
      if (k === bi || k === bj) continue;
      const merged = (wi * sim[bi * n + k]! + wj * sim[bj * n + k]!) / (wi + wj);
      sim[bi * n + k] = merged;
      sim[k * n + bi] = merged;
    }
    members[bi] = [...mi, ...mj].sort((x, y) => x - y);
    alive = alive.filter((k) => k !== bj);
  }
  return alive.map((k) => members[k]!);
}

class Unusable extends Error {}

/** Rejects when `signal` aborts first; a late rejection of `promise` is absorbed. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error("aborted"));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function embedAll(texts: string[], embed: EmbedFn, signal: AbortSignal): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    if (signal.aborted) throw new Error("aborted");
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    const reply = await raceAbort(embed(batch), signal);
    if (!Array.isArray(reply) || reply.length !== batch.length) throw new Unusable();
    vectors.push(...reply);
  }
  const dim = vectors[0]?.length ?? 0;
  const usable = vectors.every(
    (v) => Array.isArray(v) && v.length === dim && dim > 0 && v.every(Number.isFinite)
  );
  if (!usable) throw new Unusable();
  return vectors;
}

/**
 * Groups skills whose "<name>: <description>" embeddings are close. When the
 * embedding step fails, times out or is cancelled, returns the by-name grouping
 * with `method: "name"` and a plain-words `fallbackReason`. The reason never
 * carries the raw error text, so it cannot leak a URL or key.
 */
export async function groupBySimilarity(
  skills: GroupingSkill[],
  embed: EmbedFn,
  options: SimilarityOptions = {}
): Promise<GroupingResult> {
  const sorted = [...skills].sort(byName);
  if (sorted.length < 2) {
    return { method: "similarity", groups: [], flat: sorted.map((s) => s.name) };
  }
  const controller = new AbortController();
  let timedOut = false;
  const onOuterAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener("abort", onOuterAbort, { once: true });
  const timer =
    options.timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, options.timeoutMs);
  try {
    const vectors = await embedAll(sorted.map(embeddingText), embed, controller.signal);
    const threshold = options.threshold ?? SIMILARITY_THRESHOLD;
    const clusters = clusterVectors(vectors, threshold).map((indexes) => {
      const members = indexes.flatMap((i) => sorted[i] ?? []);
      return { label: clusterLabel(members), members: members.map((m) => m.name) };
    });
    return assemble("similarity", clusters, []);
  } catch (error) {
    const reason = timedOut
      ? REASON_TIMEOUT
      : controller.signal.aborted
        ? REASON_CANCELLED
        : error instanceof Unusable
          ? REASON_UNUSABLE
          : REASON_UNAVAILABLE;
    return groupByName(skills, reason);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
  }
}
