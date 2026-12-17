import { open } from "node:fs/promises"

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
 * Stream [0, end) in chunks. A trailing partial line is left for the tail read.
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
  let pending = Buffer.alloc(0)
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
      pending = Buffer.concat([pending, buf.subarray(0, read.bytesRead)])
      const atEnd = pos >= opts.end
      const cut = lastNewline(pending)
      let text = ""
      if (!atEnd) {
        if (cut < 0) {
          opts.onProgress?.(Math.min(99, Math.round((pos / opts.end) * 100)))
          await yieldNow()
          continue
        }
        text = pending.subarray(0, cut).toString("utf8")
        pending = Buffer.from(pending.subarray(cut + 1))
      } else if (pending.length && pending[pending.length - 1] !== 10 && cut >= 0) {
        text = pending.subarray(0, cut).toString("utf8")
        pending = Buffer.alloc(0)
      } else {
        text = pending.toString("utf8").replace(/\n$/, "")
        pending = Buffer.alloc(0)
      }
      if (text) {
        const parts = text.split("\n")
        for (const line of parts) {
          opts.onLine(line)
          lines++
          if (yieldEvery > 0 && lines % yieldEvery === 0) {
            await yieldNow()
            if (opts.cancelled?.()) return
          }
        }
      }
      opts.onProgress?.(Math.min(100, Math.round((pos / opts.end) * 100)))
      await yieldNow()
    }
  } finally {
    await fh.close()
  }
}

function lastNewline(buf: Buffer): number {
  for (let i = buf.length - 1; i >= 0; i--) {
    if (buf[i] === 10) return i
  }
  return -1
}

function yieldNow(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}
