// Tracks whether an automatic profile cleanup is currently running in this process.
// Kept in a leaf module so callers that only inspect the state (such as space switching)
// do not import `auto-cleanup.ts` itself.
let running = false;

/** Whether an automatic profile cleanup is currently running in this process. */
export function isAutoProfileCleanupRunning(): boolean {
  return running;
}

export function setAutoProfileCleanupRunning(value: boolean): void {
  running = value;
}
