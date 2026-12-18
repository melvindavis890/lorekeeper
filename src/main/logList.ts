import { existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { parseLogName } from "../shared/logName"
import type { LogChoice } from "../shared/view"

const DEFAULT_MAX_AGE = 2000

let stamp = 0
let cache: { dir: string; stamp: number; at: number; logs: LogChoice[] } | null = null

/** A directory watcher calls this so the next scan is not served from the timer cache. */
export function invalidateLogList(): void {
  stamp += 1
}

/** Log writes are `change`. A new or removed file is `rename`, which is the only reason to rescan. */
export function logWatchShouldInvalidate(event: string): boolean {
  return event === "rename"
}

export function listLogFiles(dir: string, opts?: { maxAge?: number; now?: number }): LogChoice[] {
  const maxAge = opts?.maxAge ?? DEFAULT_MAX_AGE
  const now = opts?.now ?? Date.now()
  if (
    cache &&
    cache.dir === dir &&
    cache.stamp === stamp &&
    maxAge > 0 &&
    now - cache.at < maxAge
  ) {
    return cache.logs
  }
  const logs = scanLogDir(dir)
  cache = { dir, stamp, at: now, logs }
  return logs
}

function scanLogDir(dir: string): LogChoice[] {
  if (!dir || !existsSync(dir)) return []
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const out: LogChoice[] = []
  for (const name of names) {
    const parsed = parseLogName(name)
    if (!parsed) continue
    try {
      const full = path.join(dir, name)
      const st = statSync(full)
      out.push({ path: full, character: parsed.character, server: parsed.server, mtime: st.mtimeMs })
    } catch {
      // Skip a file that disappears mid-scan.
    }
  }
  out.sort((a, b) => b.mtime - a.mtime)
  return out
}
