export const APP_VERSION = "1.1.11"
export const DATA_SCHEMA = 1
export const UPDATE_REPO = "melvindavis890/lorekeeper"
export const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000

export function parseSemver(input: string): [number, number, number] | null {
  const match = input.trim().replace(/^v/i, "").match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/)
  if (!match) return null
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

/** Positive when `remote` is newer than `current`. */
export function compareSemver(remote: string, current: string): number | null {
  const left = parseSemver(remote)
  const right = parseSemver(current)
  if (!left || !right) return null
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return 0
}

export function isNewerVersion(remote: string, current: string): boolean {
  const cmp = compareSemver(remote, current)
  return cmp != null && cmp > 0
}
