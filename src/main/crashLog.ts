import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"

/** Local notes only. Nothing in this file is sent anywhere. */
export function crashLogDir(userData: string): string {
  return path.join(userData, "logs")
}

export function crashLogPath(userData: string): string {
  return path.join(crashLogDir(userData), "crash.log")
}

export const CRASH_LOG_MAX = 256 * 1024

/** Keep the tail. A rotated copy holds the previous file once, then the live file shrinks. */
export function trimCrashLog(text: string, max = CRASH_LOG_MAX): string {
  if (text.length <= max) return text
  const tail = text.slice(text.length - Math.floor(max / 2))
  const nl = tail.indexOf("\n")
  return nl >= 0 ? tail.slice(nl + 1) : tail
}

export function writeCrash(userData: string, kind: string, err: unknown) {
  try {
    const file = crashLogPath(userData)
    mkdirSync(path.dirname(file), { recursive: true })
    const text = err instanceof Error ? err.stack || err.message : typeof err === "string" ? err : safeString(err)
    const body = text.length > 8000 ? `${text.slice(0, 8000)}\n…` : text
    appendFileSync(file, `[${new Date().toISOString()}] ${kind}\n${body}\n`)
    const size = statSync(file).size
    if (size > CRASH_LOG_MAX) {
      const full = readFileSync(file, "utf8")
      writeFileSync(`${file}.1`, full)
      writeFileSync(file, trimCrashLog(full))
    }
  } catch {
    // The crash note must not throw.
  }
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}
