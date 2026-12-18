export interface AlertBatch<T> {
  id: number
  plays: T[]
  /** Unix ms when the batch was queued. Missing means "play it". */
  at?: number
}

/** Hidden-to-tray playback skips batches older than this instead of speaking them all at once. */
export const ALERT_PLAY_WINDOW_MS = 4000

/**
 * Rapid alerts between snapshots used to overwrite one slot.
 * The ring keeps a few numbered batches so none of them disappear.
 */
export class AlertRing<T> {
  private seq = 0
  private batches: AlertBatch<T>[] = []

  constructor(private cap = 8) {}

  push(plays: T[], at = Date.now()): AlertBatch<T> | null {
    if (!plays.length) return null
    const batch = { id: ++this.seq, plays, at }
    this.batches.push(batch)
    if (this.batches.length > this.cap) this.batches.splice(0, this.batches.length - this.cap)
    return batch
  }

  get latest(): AlertBatch<T> | null {
    return this.batches[this.batches.length - 1] ?? null
  }

  get headId(): number {
    return this.seq
  }

  all(): AlertBatch<T>[] {
    return this.batches.map((batch) => ({ id: batch.id, plays: batch.plays, at: batch.at }))
  }
}

/** Plays the renderer has not spoken yet. Startup (heard < 0) is handled by the caller. */
export function pendingAlertPlays<T>(
  heard: number,
  queue: readonly AlertBatch<T>[],
  now = Date.now(),
  maxAge = ALERT_PLAY_WINDOW_MS
): { heard: number; plays: T[] } {
  const newer = queue.filter((batch) => batch.id > heard)
  if (!newer.length) return { heard, plays: [] }
  const fresh = newer.filter((batch) => batch.at == null || now - batch.at <= maxAge)
  return {
    heard: newer[newer.length - 1].id,
    plays: fresh.flatMap((batch) => batch.plays)
  }
}
