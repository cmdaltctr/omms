/**
 * Fixed calibration set and midpoint helper for suggesting a reranker score cutoff.
 * Sends no user memory or prompt text and never imports CONFIG.
 */
import { rerankDocuments, type RerankCandidate, type RerankerSettings } from "./reranker.js";

export interface RerankerCalibrationQuery {
  query: string;
  match: RerankCandidate;
  nearMiss: RerankCandidate;
  unrelated: readonly RerankCandidate[];
}

export interface RerankerCutoffSuggestion {
  lowestMatch: number;
  highestNonMatch: number;
  suggested: number | null;
}

export const RERANKER_CALIBRATION_QUERIES: readonly RerankerCalibrationQuery[] = [
  {
    query: "Which database engine does the project use for memory storage?",
    match: {
      id: "cal-1-match",
      memory: "The memory store uses embedded libSQL with one SQLite file per shard.",
    },
    nearMiss: {
      id: "cal-1-near-miss",
      memory:
        "PostgreSQL was rejected for the memory store because it requires a separate server process.",
    },
    unrelated: [
      {
        id: "cal-1-unrelated-1",
        memory: "CSS layout tokens for the sidebar live in the web theme stylesheet.",
      },
      {
        id: "cal-1-unrelated-2",
        memory: "Release notes are generated automatically from conventional commit titles.",
      },
    ],
  },
  {
    query: "How do we run a single test file in isolation?",
    match: {
      id: "cal-2-match",
      memory:
        "Run a single test file through scripts/run-tests-isolated.sh so tests never touch the user store.",
    },
    nearMiss: {
      id: "cal-2-near-miss",
      memory:
        "Test fixtures store temporary SQLite shards inside the system temp directory and delete them on teardown.",
    },
    unrelated: [
      {
        id: "cal-2-unrelated-1",
        memory: "Bearer tokens for remote web access are hashed before saving to disk.",
      },
      {
        id: "cal-2-unrelated-2",
        memory: "Image avatars are resized to 64 pixels square during upload.",
      },
    ],
  },
  {
    query: "How should API keys be referenced in the configuration file?",
    match: {
      id: "cal-3-match",
      memory:
        "Store API keys in the config file using env://VAR_NAME or file://path secret references rather than literal secrets.",
    },
    nearMiss: {
      id: "cal-3-near-miss",
      memory:
        "Config validation rejects unknown keys and prints the accepted type without echoing any value.",
    },
    unrelated: [
      {
        id: "cal-3-unrelated-1",
        memory: "Scroll position in the memory list resets whenever the filter query changes.",
      },
      {
        id: "cal-3-unrelated-2",
        memory: "The worker pool limits concurrent file hashing jobs to four at a time.",
      },
    ],
  },
  {
    query: "Where should feature branches be checked out for development?",
    match: {
      id: "cal-4-match",
      memory:
        "Create each feature branch in a sibling git worktree named after the branch rather than switching the main checkout.",
    },
    nearMiss: {
      id: "cal-4-near-miss",
      memory:
        "Pull requests must pass lint, typecheck, and isolated unit tests before merging into main.",
    },
    unrelated: [
      {
        id: "cal-4-unrelated-1",
        memory:
          "Audio notifications play only when the tab is unfocused and permissions are granted.",
      },
      {
        id: "cal-4-unrelated-2",
        memory: "The markdown parser escapes raw HTML script blocks before rendering previews.",
      },
    ],
  },
  {
    query: "What is the default local runtime for generating text embeddings?",
    match: {
      id: "cal-5-match",
      memory:
        "The default local runtime for text embeddings is llama.cpp, using GGUF embedding models.",
    },
    nearMiss: {
      id: "cal-5-near-miss",
      memory: "Ollama is supported as an optional embedding preset in the web settings list.",
    },
    unrelated: [
      {
        id: "cal-5-unrelated-1",
        memory: "Keyboard shortcut Cmd+K opens the command palette from any settings page.",
      },
      {
        id: "cal-5-unrelated-2",
        memory: "Log rotation compresses diagnostic logs older than seven days into gzip archives.",
      },
    ],
  },
  {
    query: "How are private tags handled before storing a memory?",
    match: {
      id: "cal-6-match",
      memory:
        "Strip any text inside <private>...</private> tags before writing memories or capture traces to storage.",
    },
    nearMiss: {
      id: "cal-6-near-miss",
      memory:
        "Capture attempts record token counts and latency metadata without storing raw prompt text.",
    },
    unrelated: [
      {
        id: "cal-6-unrelated-1",
        memory: "Pagination cursors encode the last seen timestamp and row identifier in base64.",
      },
      {
        id: "cal-6-unrelated-2",
        memory: "The desktop build script signs the macOS binary before packaging the installer.",
      },
    ],
  },
];

function normaliseZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Compute the midpoint cutoff halfway between the lowest matching score and
 * the highest non-matching score, rounded to 2 decimal places. Returns null
 * when the reranker does not separate the samples.
 */
export function suggestRerankerCutoff(
  lowestMatch: number,
  highestNonMatch: number
): RerankerCutoffSuggestion {
  const low = normaliseZero(lowestMatch);
  const high = normaliseZero(highestNonMatch);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= high) {
    return { lowestMatch: low, highestNonMatch: high, suggested: null };
  }
  const midpoint = (low + high) / 2;
  const rounded = normaliseZero(Math.round(midpoint * 100) / 100);
  // Keep 2-decimal rounding when it stays inside (high, low]; for narrower gaps, keep exact precision.
  const suggested =
    rounded > high && rounded <= low
      ? rounded
      : midpoint > high && midpoint <= low
        ? midpoint
        : low;
  return {
    lowestMatch: low,
    highestNonMatch: high,
    suggested: normaliseZero(suggested),
  };
}

/**
 * Run the fixed calibration set against the configured reranker and compute a
 * suggested cutoff on its own score scale. Throws RerankError on server failure.
 */
export async function runRerankerCutoffSuggestion(
  settings: RerankerSettings,
  fetchImpl: typeof fetch = fetch
): Promise<RerankerCutoffSuggestion> {
  let lowestMatch = Number.POSITIVE_INFINITY;
  let highestNonMatch = Number.NEGATIVE_INFINITY;

  for (const item of RERANKER_CALIBRATION_QUERIES) {
    const documents = [item.match, item.nearMiss, ...item.unrelated];
    const { ordered, scores } = await rerankDocuments(settings, item.query, documents, fetchImpl);
    for (let i = 0; i < ordered.length; i++) {
      const candidate = ordered[i]!;
      const score = scores[i]!;
      if (candidate.id === item.match.id) {
        if (score < lowestMatch) lowestMatch = score;
      } else if (score > highestNonMatch) {
        highestNonMatch = score;
      }
    }
  }

  return suggestRerankerCutoff(lowestMatch, highestNonMatch);
}
