export const LIVE_PUBLISH_MS = 200
export const IDLE_PUBLISH_MS = 1000
export const BUSY_PUBLISH_MS = 1000
export const WATCH_DEBOUNCE_MS = 80
export const LOG_SCAN_MS = 5000

/** The first file read is slow. History backfill keeps the 200ms tick and throttles only the heavy main view. */
export function publishDelay(reading: boolean, combat = true, fast = false): number {
  if (reading) return BUSY_PUBLISH_MS
  if (fast || combat) return LIVE_PUBLISH_MS
  return IDLE_PUBLISH_MS
}

export function fullMainGap(history: boolean): number {
  return history ? BUSY_PUBLISH_MS : LIVE_PUBLISH_MS
}
