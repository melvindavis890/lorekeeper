export const LIVE_PUBLISH_MS = 200
export const BUSY_PUBLISH_MS = 1000

/** Initial load and history backfill publish on a slow cadence. Live play stays at 200ms. */
export function publishDelay(busy: boolean): number {
  return busy ? BUSY_PUBLISH_MS : LIVE_PUBLISH_MS
}
