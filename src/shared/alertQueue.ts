export interface AlertBatch<T> {
  id: number
  plays: T[]
}

/**
 * Rapid alerts between snapshots used to overwrite one slot.
 * The ring keeps a few numbered batches so none of them disappear.
 */
export class AlertRing<T> {
  private seq = 0
  private batches: AlertBatch<T>[] = []

  constructor(private cap = 8) {}

  push(plays: T[]): AlertBatch<T> | null {
    if (!plays.length) return null
    const batch = { id: ++this.seq, plays }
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
    return this.batches.map((batch) => ({ id: batch.id, plays: batch.plays }))
  }
}

/** Plays the renderer has not spoken yet. Startup (heard < 0) is handled by the caller. */
export function pendingAlertPlays<T>(heard: number, queue: readonly AlertBatch<T>[]): { heard: number; plays: T[] } {
  const fresh = queue.filter((batch) => batch.id > heard)
  if (!fresh.length) return { heard, plays: [] }
  return {
    heard: fresh[fresh.length - 1].id,
    plays: fresh.flatMap((batch) => batch.plays)
  }
}
