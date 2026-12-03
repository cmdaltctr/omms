import { useEffect, useState } from "react";
import { readPreference, writePreference } from "$lib/preferences";
import {
  RANGE_KEY,
  TOP_LOADED,
  checkRange,
  normaliseActivity,
  rangeRequest,
  rangeText,
  readRange,
  type ActivityRange,
} from "$lib/skill-activity";
import { skillsApi, type SkillActivity } from "$lib/skills-api";

type Shown = { range: ActivityRange; activity: SkillActivity };

export interface SkillActivityState {
  activity: SkillActivity | null;
  range: ActivityRange;
  shownRange: ActivityRange;
  loading: boolean;
  error: string;
  onRange: (next: ActivityRange) => void;
}

/**
 * Owns the Skills page Activity range and loaded reply, so the charts band and
 * the Skills section (Unused filter) stay in sync on one range (design.md §6).
 */
export function useSkillActivity(reloadKey: number): SkillActivityState {
  const [range, setRange] = useState<ActivityRange>(() =>
    readRange(readPreference(RANGE_KEY, RANGE_KEY))
  );
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const onRange = (next: ActivityRange) => {
    writePreference(RANGE_KEY, rangeText(next));
    setRange(next);
  };

  useEffect(() => {
    let live = true;
    setLoading(true);
    void skillsApi.activity({ ...rangeRequest(range), top: TOP_LOADED }).then((reply) => {
      if (!live) return;
      if (!reply.ok) {
        setError(reply.error);
        setLoading(false);
        return;
      }
      const activity = normaliseActivity(reply.data);
      const checked = checkRange(range, activity.available);
      if (checked !== range) {
        // The saved month or year has no data any more; load the default instead.
        writePreference(RANGE_KEY, rangeText(checked));
        setRange(checked);
        return;
      }
      setShown({ range, activity });
      setError("");
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [range, reloadKey]);

  return {
    activity: shown?.activity ?? null,
    range,
    shownRange: shown?.range ?? range,
    loading,
    error,
    onRange,
  };
}
