/** Lines longer than this are skipped so one bad write cannot pin memory. */
export const MAX_LOG_LINE = 64 * 1024

export interface LineSplit {
  lines: string[]
  pending: Buffer
  skipping: boolean
}

/**
 * Take complete newline-terminated lines out of `pending + chunk`.
 * Bytes after the last newline stay in `pending` for the next read.
 * A line over {@link MAX_LOG_LINE} is dropped, and further bytes are skipped
 * until the next newline.
 */
export function takeCompleteLines(pending: Buffer, chunk: Buffer, skipping: boolean): LineSplit {
  const buf = pending.length ? Buffer.concat([pending, chunk]) : chunk
  const lines: string[] = []
  let start = 0
  let skip = skipping
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 10) continue
    const len = i - start
    if (!skip && len <= MAX_LOG_LINE) lines.push(buf.toString("utf8", start, i))
    skip = false
    start = i + 1
  }
  const restLen = buf.length - start
  if (restLen > MAX_LOG_LINE) return { lines, pending: Buffer.alloc(0), skipping: true }
  const rest = restLen ? Buffer.from(buf.subarray(start)) : Buffer.alloc(0)
  return { lines, pending: rest, skipping: skip }
}
