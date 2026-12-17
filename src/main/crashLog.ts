import { appendFileSync, mkdirSync } from "node:fs"
import path from "node:path"

/** Local notes only. Nothing in this file is sent anywhere. */
export function crashLogDir(userData: string): string {
  return path.join(userData, "logs")
}

export function crashLogPath(userData: string): string {
  return path.join(crashLogDir(userData), "crash.log")
}

export function writeCrash(userData: string, kind: string, err: unknown) {
  try {
    const file = crashLogPath(userData)
    mkdirSync(path.dirname(file), { recursive: true })
    const text = err instanceof Error ? err.stack || err.message : typeof err === "string" ? err : safeString(err)
    const body = text.length > 8000 ? `${text.slice(0, 8000)}\n…` : text
    appendFileSync(file, `[${new Date().toISOString()}] ${kind}\n${body}\n`)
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
