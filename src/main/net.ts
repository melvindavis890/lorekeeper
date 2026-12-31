import https from "node:https"
import { allowedUpdateUrl } from "../shared/update"
import { APP_VERSION } from "../shared/version"

const AGENT = `Lorekeeper/${APP_VERSION} (unofficial fan log tracker; low-frequency check)`

const TEXT_HOSTS = new Set(["www.everquestlegends.com", "everquestlegends.com", "eqlwiki.com"])

/** Patch notes, wiki pages, and epic checklists. Redirects must stay on these hosts. */
export function allowedTextUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:" && TEXT_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

/** Wiki and patch pages are far smaller. A page past this is not one of them. */
const TEXT_LIMIT = 32 * 1024 * 1024
/** An installer past this is not a Lorekeeper build. Stop before the checksum. */
export const BUFFER_LIMIT = 256 * 1024 * 1024
let bufferLimit = BUFFER_LIMIT

/** Test hook. Production keeps {@link BUFFER_LIMIT}. */
export function setDownloadLimitForTest(limit: number | null) {
  bufferLimit = limit == null ? BUFFER_LIMIT : limit
}

export interface HttpResult {
  status: number
  body: string
  etag: string | null
}

/** Update checks keep the status code. Redirects stay on the GitHub allowlist. */
export function getResponse(
  url: string,
  timeoutMs = 20000,
  redirects = 4,
  headers: Record<string, string> = {}
): Promise<HttpResult> {
  return requestUrl(url, timeoutMs, redirects, headers).then((result) => ({
    status: result.status,
    body: result.body.toString("utf8"),
    etag: result.etag
  }))
}

export function getBuffer(url: string, timeoutMs = 120000, redirects = 4): Promise<{ status: number; body: Buffer }> {
  return requestUrl(url, timeoutMs, redirects).then((result) => ({ status: result.status, body: result.body }))
}

function requestUrl(
  url: string,
  timeoutMs: number,
  redirects: number,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: Buffer; etag: string | null }> {
  if (!allowedUpdateUrl(url)) return Promise.reject(new Error("That download URL is not allowed."))
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": AGENT, Accept: "application/octet-stream, application/json", ...headers } }, (res) => {
      const code = res.statusCode || 0
      const etag = typeof res.headers.etag === "string" ? res.headers.etag : null
      if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
        res.resume()
        const next = new URL(res.headers.location, url).toString()
        requestUrl(next, timeoutMs, redirects - 1, headers).then(resolve, reject)
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      let settled = false
      const fail = (err: Error) => {
        if (settled) return
        settled = true
        reject(err)
      }
      res.on("data", (chunk) => {
        size += (chunk as Buffer).length
        if (size > bufferLimit) {
          req.destroy(new Error("The download was too large."))
          fail(new Error("The download was too large."))
        } else chunks.push(chunk as Buffer)
      })
      res.on("end", () => {
        if (settled) return
        settled = true
        resolve({ status: code, body: Buffer.concat(chunks), etag })
      })
      res.on("error", fail)
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error("The request timed out.")))
    req.on("error", (err) => reject(err))
  })
}

export function getText(url: string, timeoutMs = 20000, redirects = 4): Promise<string> {
  if (!allowedTextUrl(url)) return Promise.reject(new Error("That page URL is not allowed."))
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": AGENT, Accept: "text/html,application/json" } }, (res) => {
      const code = res.statusCode || 0
      if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
        res.resume()
        const next = new URL(res.headers.location, url).toString()
        getText(next, timeoutMs, redirects - 1).then(resolve, reject)
        return
      }
      if (code !== 200) {
        res.resume()
        reject(new Error(`The site returned ${code || "no status"}.`))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      res.on("data", (chunk: Buffer) => {
        size += chunk.length
        if (size > TEXT_LIMIT) req.destroy(new Error("The page was too large."))
        else chunks.push(chunk)
      })
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
      res.on("error", reject)
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error("The request timed out.")))
    req.on("error", reject)
  })
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
