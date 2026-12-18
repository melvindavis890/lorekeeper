import path from "node:path"

export function parseLogName(base: string): { character: string; server: string } | null {
  const m = path.basename(base).match(/^eqlog_([^_]+)_([^.]+)\.txt$/i)
  if (!m?.[1] || !m[2]) return null
  return { character: m[1], server: m[2] }
}
