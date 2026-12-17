import { createHash } from "node:crypto"
import { APP_VERSION, UPDATE_INTERVAL_MS, UPDATE_REPO, isNewerVersion } from "./version"

export const RELEASES_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
export const DATA_RAW = `https://raw.githubusercontent.com/${UPDATE_REPO}/main/data`

export type UpdateStatus = "idle" | "checking" | "available" | "current" | "none" | "offline" | "limited"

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
  detail?: string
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
  if (status === 403 || status === 429) {
    return { status: "limited", release: null, detail: "GitHub is rate-limiting update checks. Try again in a few minutes." }
  }
  if (status < 200 || status >= 300) {
    return { status: "offline", release: null, detail: "GitHub didn't answer, so Lorekeeper could not check for an update." }
  }
  let payload: ReleasePayload | null
  try {
    payload = JSON.parse(body) as ReleasePayload | null
  } catch {
    return { status: "offline", release: null, detail: "GitHub's answer could not be read." }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { status: "offline", release: null, detail: "GitHub's answer could not be read." }
  }
  const tag = typeof payload.tag_name === "string" ? payload.tag_name : ""
  const assets = Array.isArray(payload.assets) ? payload.assets : null
  if (!assets) return { status: "offline", release: null, detail: "GitHub's answer did not include release files." }
  const exe = assets.find((asset) => asset.name === "Lorekeeper.exe")
  const sha = assets.find((asset) => asset.name === "Lorekeeper.exe.sha256")
  const setup = assets.find((asset) => asset.name === "Lorekeeper-Setup.exe")
  const setupSha = assets.find((asset) => asset.name === "Lorekeeper-Setup.exe.sha256")
  if (!tag || !exe?.browser_download_url || !sha?.browser_download_url) return { status: "none", release: null }
  const release: ReleaseInfo = {
    tag,
    version: tag.replace(/^v/i, ""),
    notes: typeof payload.body === "string" ? payload.body.trim() : "",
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
  if (/EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|ECONNRESET|getaddrinfo|offline/i.test(message)) {
    return { status: "offline", release: null, detail: "Lorekeeper could not reach GitHub, so it did not check for updates." }
  }
  return { status: "offline", release: null, detail: "GitHub didn't answer, so Lorekeeper could not check for an update." }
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
    if (parsed.hostname === "github.com") return parsed.pathname.startsWith(`/${UPDATE_REPO}/releases/download/`)
    if (parsed.hostname === "api.github.com") return parsed.pathname.startsWith(`/repos/${UPDATE_REPO}/`)
    if (parsed.hostname === "raw.githubusercontent.com") return parsed.pathname.startsWith(`/${UPDATE_REPO}/`)
    return true
  } catch {
    return false
  }
}
