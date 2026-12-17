import { createHash } from "node:crypto"
import { APP_VERSION, UPDATE_INTERVAL_MS, UPDATE_REPO, isNewerVersion } from "./version"

export const RELEASES_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
export const DATA_RAW = `https://raw.githubusercontent.com/${UPDATE_REPO}/main/data`

export type UpdateStatus = "idle" | "checking" | "available" | "current" | "none" | "offline"

export interface ReleaseAsset {
  name?: string
  browser_download_url?: string
}

export interface ReleasePayload {
  tag_name?: string
  body?: string | null
  assets?: ReleaseAsset[]
}

export interface ReleaseInfo {
  tag: string
  version: string
  notes: string
  exeUrl: string
  shaUrl: string
  setupUrl: string | null
  setupShaUrl: string | null
}

export interface UpdateOutcome {
  status: Exclude<UpdateStatus, "idle" | "checking">
  release: ReleaseInfo | null
}

export function shouldCheckForUpdate(input: {
  enabled: boolean
  manual: boolean
  lastCheckedAt: number | null
  now: number
}): boolean {
  if (input.manual) return true
  if (!input.enabled) return false
  if (input.lastCheckedAt == null) return true
  return input.now - input.lastCheckedAt >= UPDATE_INTERVAL_MS
}

export function interpretRelease(status: number, body: string, current = APP_VERSION): UpdateOutcome {
  if (status === 404) return { status: "none", release: null }
  if (status === 403 || status === 429 || status < 200 || status >= 300) return { status: "offline", release: null }
  let payload: ReleasePayload
  try {
    payload = JSON.parse(body) as ReleasePayload
  } catch {
    return { status: "offline", release: null }
  }
  const tag = payload.tag_name || ""
  const exe = payload.assets?.find((asset) => asset.name === "Lorekeeper.exe")
  const sha = payload.assets?.find((asset) => asset.name === "Lorekeeper.exe.sha256")
  const setup = payload.assets?.find((asset) => asset.name === "Lorekeeper-Setup.exe")
  const setupSha = payload.assets?.find((asset) => asset.name === "Lorekeeper-Setup.exe.sha256")
  if (!tag || !exe?.browser_download_url || !sha?.browser_download_url) return { status: "none", release: null }
  const release: ReleaseInfo = {
    tag,
    version: tag.replace(/^v/i, ""),
    notes: (payload.body || "").trim(),
    exeUrl: exe.browser_download_url,
    shaUrl: sha.browser_download_url,
    setupUrl: setup?.browser_download_url || null,
    setupShaUrl: setupSha?.browser_download_url || null
  }
  if (!isNewerVersion(release.version, current)) return { status: "current", release: null }
  return { status: "available", release }
}

export function outcomeFromFailure(err: unknown): UpdateOutcome {
  const message = err instanceof Error ? err.message : String(err)
  if (/\b404\b/.test(message)) return { status: "none", release: null }
  return { status: "offline", release: null }
}

export function parseSha256File(text: string): string | null {
  const match = text.trim().match(/\b([a-fA-F0-9]{64})\b/)
  return match ? match[1].toLowerCase() : null
}

export function sha256Of(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

export function checksumMatches(bytes: Buffer, published: string): boolean {
  const expected = parseSha256File(published)
  if (!expected) return false
  return sha256Of(bytes) === expected
}

const ALLOWED_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "raw.githubusercontent.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com"
])

export function allowedUpdateUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    if (!ALLOWED_HOSTS.has(parsed.hostname)) return false
    if (parsed.hostname === "github.com" || parsed.hostname === "api.github.com" || parsed.hostname === "raw.githubusercontent.com") {
      return parsed.pathname.includes(`/${UPDATE_REPO}/`)
    }
    return true
  } catch {
    return false
  }
}
