import { open } from "node:fs/promises"
import { MAX_LOG_LINE, lineStartInWindow, takeCompleteLines } from "./logRead"

export type HistoryMode = "all" | "7d" | "30d" | "40mb"

const DAY_MS = 24 * 60 * 60 * 1000

export function historyCutoff(mode: HistoryMode, lastT: number): number | null {
  if (!lastT) return null
  if (mode === "7d") return lastT - 7 * DAY_MS
  if (mode === "30d") return lastT - 30 * DAY_MS
  return null
}

export function shouldReadOlder(mode: HistoryMode, fileSize: number, tailBytes: number): boolean {
  if (mode === "40mb") return false
  return fileSize > tailBytes
}

/**
 * Move a byte cut onto the start of the line that contains it.
 * A partial result means the line is longer than {@link MAX_LOG_LINE}, so the caller
 * should keep skipping until the next newline.
 */
export async function alignLogCut(file: string, cut: number): Promise<{ start: number; partial: boolean }> {
  if (cut <= 0) return { start: 0, partial: false }
  const fh = await open(file, "r")
  try {
    const lookbehind = Math.min(cut, MAX_LOG_LINE + 1)
    const buf = Buffer.allocUnsafe(lookbehind)
    const read = await fh.read(buf, 0, lookbehind, cut - lookbehind)
    const start = lineStartInWindow(buf.subarray(0, read.bytesRead), cut - lookbehind, cut)
    if (start == null) {
      // The window reached byte 0, so this is the file's first line, not a fragment.
      if (cut - lookbehind === 0) return { start: 0, partial: false }
      return { start: cut, partial: true }
    }
    return { start, partial: false }
  } finally {
    await fh.close()
  }
}

/**
 * Stream [0, end) in chunks. `end` is the first byte of a line.
 * Bytes after the last newline in that range are not emitted, so a mid-line
 * `end` would drop the line that crosses it. The tail read owns the line that starts at `end`.
 * The line callback must aggregate; this function does not keep the text.
 */
export async function scanLogPrefix(opts: {
  file: string
  end: number
  chunkBytes?: number
  yieldEvery?: number
  cancelled?: () => boolean
  onProgress?: (pct: number) => void
  onLine: (line: string) => void
}): Promise<void> {
  if (opts.end <= 0) return
  const chunkBytes = opts.chunkBytes ?? 2 * 1024 * 1024
  const yieldEvery = opts.yieldEvery ?? 4000
  const fh = await open(opts.file, "r")
  let pending: Buffer = Buffer.alloc(0)
  let skipping = false
  let pos = 0
  let lines = 0
  try {
    while (pos < opts.end) {
      if (opts.cancelled?.()) return
      const n = Math.min(chunkBytes, opts.end - pos)
      const buf = Buffer.allocUnsafe(n)
      const read = await fh.read(buf, 0, n, pos)
      if (!read.bytesRead) break
      pos += read.bytesRead
      const split = takeCompleteLines(pending, buf.subarray(0, read.bytesRead), skipping)
      const atEnd = pos >= opts.end
      pending = atEnd ? Buffer.alloc(0) : split.pending
      skipping = atEnd ? false : split.skipping
      for (const line of split.lines) {
        opts.onLine(line)
        lines++
        if (yieldEvery > 0 && lines % yieldEvery === 0) {
          await yieldNow()
          if (opts.cancelled?.()) return
        }
      }
      opts.onProgress?.(Math.min(100, Math.round((pos / opts.end) * 100)))
      await yieldNow()
    }
  } finally {
    await fh.close()
  }
}

function yieldNow(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}
