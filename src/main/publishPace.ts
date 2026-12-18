export const LIVE_PUBLISH_MS = 200
export const BUSY_PUBLISH_MS = 1000

/** The first file read is slow. History backfill keeps the 200ms tick and throttles only the heavy main view. */
export function publishDelay(reading: boolean): number {
  return reading ? BUSY_PUBLISH_MS : LIVE_PUBLISH_MS
}

export function fullMainGap(history: boolean): number {
  return history ? BUSY_PUBLISH_MS : LIVE_PUBLISH_MS
}
