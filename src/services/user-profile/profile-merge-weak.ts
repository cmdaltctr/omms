import { cosineSimilarityNumbers, l2Normalize } from "../../utils/math.js";
import { log } from "../logger.js";
import {
  isMilestone,
  minEvidenceForEvolve,
  ensureArray,
  sampleBeta,
  syncConfidence,
} from "./profile-confidence.js";
import { initItem, mergeConfirmedMatch } from "./profile-merge-items.js";
import type {
  CandidateRank,
  MergeableItem,
  MergeOutcome,
  MergeRun,
  ProfileHost,
} from "./profile-host.js";

const CENTROID_EMA_WEIGHT = 0.85;
const CENTROID_EMA_WEIGHT_COMPLEMENT = 0.15;

/**
 * Weak embedding matches: the same-category forced merge and the Thompson-sampled
 * upgrade. Returns null when the best match is not weak.
 */
export async function matchWeak<T extends MergeableItem>(
  host: ProfileHost,
  run: MergeRun,
  existing: T[],
  newItem: T,
  newEmb: Float32Array,
  rank: CandidateRank
): Promise<MergeOutcome | null> {
  const config = host.config;
  const { itemType, profileId, driftThreshold } = run;
  const { top1Score, top1Idx, top1SameCat, top1Band } = rank;
  let matched = 0;
  let added = 0;

  if (top1Idx >= 0 && top1Band === "weak") {
    const existingItem = existing[top1Idx]!;

    if (top1SameCat) {
      const existingDriftBelow = existingItem.driftBelowCount || 0;
      const centroid = existingItem.centroid ?? [];
      const anchor = existingItem.anchor;
      const newEmbArr = Array.from(newEmb);
      const updatedCentroid = l2Normalize(
        centroid.map(
          (v, i) => CENTROID_EMA_WEIGHT * v + CENTROID_EMA_WEIGHT_COMPLEMENT * (newEmbArr[i] ?? 0)
        )
      );

      let driftBelowCount = existingDriftBelow;
      if (anchor && anchor.length === updatedCentroid.length) {
        const driftScore = cosineSimilarityNumbers(updatedCentroid, anchor);
        if (driftScore < driftThreshold) {
          driftBelowCount = existingDriftBelow + 1;
        } else {
          driftBelowCount = 0;
        }
      }

      if (driftBelowCount >= 2) {
        const driftCentroid = Array.from(newEmb);
        const driftAnchor = driftCentroid;
        const frozenItem: T = { ...existingItem, centroid, driftBelowCount };
        existing[top1Idx] = frozenItem;
        existing.push(initItem(newItem, itemType, driftCentroid, driftAnchor, config));
        added++;
        log("profile drift fuse: forced merge path, frozen existing", {
          type: itemType,
          idx: top1Idx,
          driftBelowCount,
          driftScore: anchor
            ? Math.round(cosineSimilarityNumbers(updatedCentroid, anchor) * 100) / 100
            : null,
        });
        return { matched, added };
      }

      const combined: T = {
        ...existingItem,
        alpha: (existingItem.alpha || 1) + top1Score * 1.0,
        frequency: (existingItem.frequency || 1) + 1,
        evidence: [
          ...new Set([
            newItem.description,
            ...ensureArray(newItem.evidence),
            ...ensureArray(existingItem.evidence),
          ]),
        ].slice(0, 10),
        weakAlpha: 1,
        weakBeta: 1,
        weakHitCount: 0,
        lastWeakHitAt: null,
        lastMatchTime: Date.now(),
        centroid: updatedCentroid,
        anchor,
        driftBelowCount,
      };
      syncConfidence(combined, config);

      existing[top1Idx] = combined;
      matched++;

      const driftInfo =
        anchor && anchor.length === updatedCentroid.length
          ? {
              driftScore: Math.round(cosineSimilarityNumbers(updatedCentroid, anchor) * 100) / 100,
              driftBelowCount,
            }
          : {};

      log("profile matched: same-cat forced merge", {
        type: itemType,
        idx: top1Idx,
        cat: existingItem.category,
        score: Math.round(top1Score * 100) / 100,
        confidence: `${Math.round((existingItem.confidence || 0) * 100) / 100}→${Math.round((combined.confidence ?? 0) * 100) / 100}`,
        frequency: `${existingItem.frequency || 1}→${combined.frequency || "?"}`,
        ...driftInfo,
      });

      const newFreq = combined.frequency || 1;
      if (
        isMilestone(newFreq) &&
        (combined.evidence?.length ?? 0) >= minEvidenceForEvolve(itemType)
      ) {
        await host.evolveAndUpdate(combined, itemType, profileId);
      }

      return { matched, added };
    }

    const weakAlpha = (existingItem.weakAlpha || 1) + top1Score;
    const weakBeta = (existingItem.weakBeta || 1) + (1 - top1Score);
    const effectiveAlpha = weakAlpha;
    const effectiveBeta = weakBeta;
    const upgraded =
      effectiveAlpha + effectiveBeta > 7
        ? effectiveAlpha / (effectiveAlpha + effectiveBeta) >= 0.45
        : sampleBeta(effectiveAlpha, effectiveBeta) >= 0.5;
    if (upgraded) {
      const oldFreq = existingItem.frequency || 1;
      const centroid = existingItem.centroid ?? [];
      const anchor = existingItem.anchor;
      const newEmbArr = Array.from(newEmb);
      const updatedCentroid = l2Normalize(
        centroid.map(
          (v, i) => CENTROID_EMA_WEIGHT * v + CENTROID_EMA_WEIGHT_COMPLEMENT * (newEmbArr[i] ?? 0)
        )
      );

      const combined = mergeConfirmedMatch(existingItem, newItem, itemType, false, config);
      combined.centroid = updatedCentroid;
      combined.anchor = anchor;
      combined.alpha = (combined.alpha ?? 1) + 0.5;
      combined.weakAlpha = 1;
      combined.weakBeta = 1;
      combined.driftBelowCount = existingItem.driftBelowCount || 0;
      syncConfidence(combined, config);

      existing[top1Idx] = combined;
      matched++;
      log("profile matched: weak upgrade (thompson)", {
        type: itemType,
        idx: top1Idx,
        cat: existingItem.category,
        score: Math.round(top1Score * 100) / 100,
        weakAlpha: Math.round(weakAlpha * 100) / 100,
        weakBeta: Math.round(weakBeta * 100) / 100,
        forced: effectiveAlpha + effectiveBeta > 7,
        frequency: `${oldFreq}→${combined.frequency || "?"}`,
        incomingDesc: (newItem.description || "").substring(0, 40),
      });

      const newFreq = combined.frequency || 1;
      if (
        isMilestone(newFreq) &&
        (combined.evidence?.length ?? 0) >= minEvidenceForEvolve(itemType)
      ) {
        await host.evolveAndUpdate(combined, itemType, profileId);
      }

      return { matched, added };
    }
    if (effectiveAlpha + effectiveBeta <= 7) {
      existingItem.weakAlpha = effectiveAlpha;
      existingItem.weakBeta = effectiveBeta;
    } else {
      existingItem.weakAlpha = 1;
      existingItem.weakBeta = 1;
    }
    existingItem.lastSeen = Date.now();
    existingItem.lastWeakHitAt = Date.now();
    log("profile weak hit (thompson)", {
      type: itemType,
      idx: top1Idx,
      cat: existingItem.category,
      score: Math.round(top1Score * 100) / 100,
      weakAlpha: Math.round(weakAlpha * 100) / 100,
      weakBeta: Math.round(weakBeta * 100) / 100,
      forcedReset: effectiveAlpha + effectiveBeta > 7,
      incomingDesc: (newItem.description || "").substring(0, 40),
    });
    return { matched, added };
  }

  return null;
}
