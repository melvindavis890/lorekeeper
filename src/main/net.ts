import https from "node:https"

const AGENT = "Lorekeeper/1.0 (unofficial fan log tracker; low-frequency check)"

export function getText(url: string, timeoutMs = 20000, redirects = 4): Promise<string> {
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
      res.on("data", (chunk) => chunks.push(chunk as Buffer))
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error("The request timed out.")))
    req.on("error", reject)
  })
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
