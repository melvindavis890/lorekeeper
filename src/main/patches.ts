import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { excerptFromArticle, excerptsFromWiki, parsePatchList, type PatchCard } from "../shared/patchNotes"
import type { PatchView } from "../shared/view"
import { delay, getText } from "./net"

const LIST = "https://www.everquestlegends.com/patch-notes"
const WIKI = "https://eqlwiki.com/api.php?action=parse&page=Patch_Notes&prop=wikitext&format=json"
const SITE = "everquestlegends.com"

const NETWORK_ERROR = /EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|ECONNRESET|EHOSTUNREACH|getaddrinfo|socket hang up|fetch failed|network/i

/** A down site should read as a sentence, not a resolver code. */
export function friendlySiteError(message: string, site = SITE): string {
  if (NETWORK_ERROR.test(message)) return `Couldn't reach ${site}.`
  return message
}

export class PatchBook {
  cards: PatchView[] = []
  error: string | null = null
  loading = false
  private flight: Promise<void> | null = null

  constructor(private file: string) {
    this.cards = readCache(file)
  }

  refresh(firstLaunch: boolean, onCard: (maxEpoch: number) => void, fetchText: (url: string) => Promise<string> = getText): Promise<void> {
    if (this.flight) return this.flight
    this.flight = this.runRefresh(firstLaunch, onCard, fetchText).finally(() => {
      this.flight = null
    })
    return this.flight
  }

  private async runRefresh(firstLaunch: boolean, onCard: (maxEpoch: number) => void, fetchText: (url: string) => Promise<string>): Promise<void> {
    this.loading = true
    this.error = null
    try {
      const html = await fetchText(LIST)
      const list = parsePatchList(html)
      const maxEpoch = list.reduce((m, row) => Math.max(m, row.startDateEpoch), 0)
      if (firstLaunch) onCard(maxEpoch)
      this.cards = this.cards.filter((card) => card.source !== "wiki" && !card.pageName.startsWith("wiki-"))
      const have = new Set(this.cards.filter((card) => !card.partial).map((card) => card.pageName))
      const fresh = list.filter((row) => !have.has(row.pageName))
      for (const row of fresh) {
        await delay(400)
        this.cards = this.cards.filter((card) => card.pageName !== row.pageName)
        try {
          const article = await fetchText(row.url)
          const card = excerptFromArticle(article, row)
          this.cards.push({ ...card, startDateEpoch: row.startDateEpoch, isNew: false })
          this.write()
        } catch (err) {
          this.cards.push({
            pageName: row.pageName,
            title: row.title,
            url: row.url,
            date: row.date,
            publishedUtc: row.publishedUtc || null,
            postedPacific: null,
            kind: row.kind,
            excerpt: "This note could not be fetched. Open it on the official site.",
            source: "official",
            partial: true,
            startDateEpoch: row.startDateEpoch,
            isNew: false
          })
          this.error = friendlySiteError(err instanceof Error ? err.message : "A patch note could not be fetched.")
        }
      }
      this.cards.sort((a, b) => b.startDateEpoch - a.startDateEpoch)
      this.write()
    } catch (err) {
      const message = friendlySiteError(err instanceof Error ? err.message : "The patch list could not be read.")
      const official = this.cards.some((card) => card.source !== "wiki")
      if (!official) {
        try {
          const raw = await fetchText(WIKI)
          const parsed = JSON.parse(raw) as { parse?: { wikitext?: { "*"?: string } } }
          const text = parsed.parse?.wikitext?.["*"] || ""
          this.cards = excerptsFromWiki(text).map((card: PatchCard, i) => ({
            ...card,
            startDateEpoch: 0,
            isNew: false,
            pageName: card.pageName || `wiki-${i}`
          }))
          this.write()
          this.error = `The official list could not be read (${message}). Showing the wiki fallback, which lags the official notes.`
        } catch {
          this.error = message
        }
      } else {
        this.error = `Could not refresh the official list (${message}). Showing the notes already saved on this computer.`
      }
    } finally {
      this.loading = false
    }
  }

  private write() {
    mkdirSync(path.dirname(this.file), { recursive: true })
    const slim = this.cards.map((card) => ({
      pageName: card.pageName,
      title: card.title,
      url: card.url,
      date: card.date,
      publishedUtc: card.publishedUtc,
      postedPacific: card.postedPacific,
      kind: card.kind,
      excerpt: card.excerpt,
      source: card.source,
      partial: card.partial,
      startDateEpoch: card.startDateEpoch
    }))
    writeFileSync(this.file, JSON.stringify(slim))
  }
}

function readCache(file: string): PatchView[] {
  try {
    const rows = JSON.parse(readFileSync(file, "utf8")) as PatchView[]
    if (!Array.isArray(rows)) return []
    return rows.filter((row) => row && typeof row.title === "string" && typeof row.excerpt === "string")
  } catch {
    return []
  }
}
