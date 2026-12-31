/**
 * Official notes are fetched on the player's machine. This module keeps a title,
 * a date, and a short excerpt. It does not store a full article.
 * Daybreak's terms ask fansites to quote about a paragraph and link back.
 */

export type PatchKind = "hotfix" | "patch" | "note"

export interface PatchIndexEntry {
  pageName: string
  title: string
  url: string
  startDateEpoch: number
  publishedUtc: string
  date: string | null
  kind: PatchKind
  source: "official" | "wiki"
}

export interface PatchCard {
  pageName: string
  title: string
  url: string
  date: string | null
  publishedUtc: string | null
  postedPacific: string | null
  kind: PatchKind
  excerpt: string
  source: "official" | "wiki"
  partial: boolean
}

export class PatchListError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PatchListError"
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const OFFICIAL = "https://www.everquestlegends.com"

export function kindFromTitle(title: string): PatchKind {
  if (/hotfix/i.test(title)) return "hotfix"
  if (/patch/i.test(title)) return "patch"
  return "note"
}

export function dateFromTitle(title: string): string | null {
  const m = title.match(new RegExp(`(${MONTHS.join("|")})\\s+(\\d{1,2}),\\s+(\\d{4})`, "i"))
  if (!m) return null
  const month = MONTHS.findIndex((name) => name.toLowerCase() === m[1].toLowerCase())
  if (month < 0) return null
  const day = String(m[2]).padStart(2, "0")
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${day}`
}

export function parsePatchList(html: string): PatchIndexEntry[] {
  const marker = "window.EQL.News.articles"
  const i = html.indexOf(marker)
  if (i < 0) throw new PatchListError("The patch list page has no article list. The site layout may have changed.")
  const j = html.indexOf("[", i)
  if (j < 0) throw new PatchListError("The patch list page was missing its JSON array.")
  const articles = parseJsonArray(html.slice(j))
  if (!Array.isArray(articles)) throw new PatchListError("The patch list JSON was not an array.")
  const out: PatchIndexEntry[] = []
  for (const raw of articles) {
    if (!raw || typeof raw !== "object") continue
    const row = raw as Record<string, unknown>
    const pageName = String(row.pageName || "").trim()
    const title = String(row.title || "").trim()
    if (!pageName || !title) continue
    const epoch = Number(row.start_date_epoch)
    out.push({
      pageName,
      title,
      url: `${OFFICIAL}/patch-notes/${pageName}`,
      startDateEpoch: Number.isFinite(epoch) ? epoch : 0,
      publishedUtc: Number.isFinite(epoch) ? new Date(epoch * 1000).toISOString() : "",
      date: dateFromTitle(title),
      kind: kindFromTitle(title),
      source: "official"
    })
  }
  return out
}

/** First paragraph or first bullet, cut to a short excerpt. Older pages that lack a body return a partial card. */
export function excerptFromArticle(html: string, entry: Pick<PatchIndexEntry, "pageName" | "title" | "url" | "date" | "kind" | "publishedUtc">): PatchCard {
  const title = textContent(matchOne(html, /<h1 class="news-article-title">([\s\S]*?)<\/h1>/i) || "") || entry.title
  const posted = matchOne(html, /<time datetime="([^"]+)" class="news-article-posted-on"/i)
  let body = matchOne(html, /<section class="news-article-body">([\s\S]*?)<\/section>\s*<\/article>/i)
    || matchOne(html, /<section class="news-article-body">([\s\S]*?)<\/section>/i)
  let partial = false
  if (!body) {
    const ld = matchOne(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i)
    const decoded = ld ? decodeEntities(ld) : ""
    const articleBody = decoded.match(/"articleBody"\s*:\s*"([\s\S]*?)"\s*,/)
    body = articleBody ? decodeEntities(articleBody[1]).replace(/\\n/g, " ").replace(/\\"/g, '"') : null
    partial = true
  }
  if (!body) {
    return {
      pageName: entry.pageName,
      title,
      url: entry.url,
      date: entry.date || dateFromTitle(title),
      publishedUtc: entry.publishedUtc || null,
      postedPacific: posted,
      kind: kindFromTitle(title),
      excerpt: "This note did not include a readable body. Open it on the official site.",
      source: "official",
      partial: true
    }
  }
  const excerpt = firstExcerpt(body)
  if (!excerpt) partial = true
  return {
    pageName: entry.pageName,
    title,
    url: entry.url,
    date: entry.date || dateFromTitle(title),
    publishedUtc: entry.publishedUtc || null,
    postedPacific: posted,
    kind: kindFromTitle(title),
    excerpt: excerpt || "This older note did not parse into a short excerpt. Open it on the official site.",
    source: "official",
    partial
  }
}

/** Wiki fallback. Headings look like `== 2026-12-10 - Hotfix ==`. Text is CC BY-SA; still only an excerpt is kept. */
export function excerptsFromWiki(wikitext: string): PatchCard[] {
  const chunks = wikitext.split(/\r?\n(?=== )/)
  const cards: PatchCard[] = []
  for (const chunk of chunks) {
    const head = chunk.match(/^==\s*(.+?)\s*==/)
    if (!head) continue
    const heading = head[1].trim()
    if (!/\d{4}/.test(heading)) continue
    const title = heading.replace(/^(\d{4}-\d{1,2}-\d{1,2})\s*-\s*/, (_m, date: string) => {
      const parsed = date.split("-").map((n) => Number(n))
      if (parsed.length !== 3 || parsed.some((n) => !n)) return heading
      const [y, mo, d] = parsed
      return `${heading.includes("Hotfix") ? "Hotfix Notes" : "Patch Notes"} - ${MONTHS[mo - 1] || ""} ${d}, ${y}`.replace(heading, "")
    })
    const pretty = prettyWikiTitle(heading)
    const bullet = chunk.split(/\r?\n/).map((line) => line.replace(/^[\*\#]+\s*/, "").replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1").trim()).find((line) => line && !line.startsWith("=") && !line.startsWith("{{"))
    cards.push({
      pageName: `wiki-${heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      title: pretty,
      url: "https://eqlwiki.com/Patch_Notes",
      date: wikiDate(heading),
      publishedUtc: null,
      postedPacific: null,
      kind: kindFromTitle(pretty),
      excerpt: clip(bullet || "The wiki heading had no bullet text."),
      source: "wiki",
      partial: !bullet
    })
    void title
  }
  return cards
}

function prettyWikiTitle(heading: string): string {
  const m = heading.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s*-\s*(.+)$/)
  if (!m) return heading
  const month = MONTHS[Number(m[2]) - 1] || m[2]
  const label = /hotfix/i.test(m[4]) ? "Hotfix Notes" : "Patch Notes"
  return `${label} - ${month} ${Number(m[3])}, ${m[1]}`
}

function wikiDate(heading: string): string | null {
  const m = heading.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (!m) return null
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`
}

function firstExcerpt(html: string): string {
  const li = html.match(/<li[^>]*>([\s\S]*?)<\/li>/i)
  if (li) return clip(textContent(li[1]))
  const paragraphs = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => textContent(m[1])).filter(Boolean)
  const body = paragraphs.find((p) => !/^EverQuest Legends\b/i.test(p) && !/^UPDATE NOTIFICATION\b/i.test(p))
  return clip(body || paragraphs[0] || "")
}

export function clip(text: string, max = 380): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "))
  return (stop > 80 ? cut.slice(0, stop + 1) : cut.trimEnd()) + "…"
}

function textContent(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
}

function matchOne(html: string, re: RegExp): string | null {
  const m = html.match(re)
  return m ? m[1] : null
}

function parseJsonArray(text: string): unknown {
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === "\\") esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === "[") depth++
    else if (c === "]") {
      depth--
      if (depth === 0) return JSON.parse(text.slice(0, i + 1))
    }
  }
  throw new PatchListError("The patch list JSON was cut off.")
}

export const PATCH_CREDIT = "Patch notes © Daybreak Game Company LLC. Source: everquestlegends.com/patch-notes. Lorekeeper shows a short excerpt and links to the full note. The wiki fallback is EverQuest Legends Wiki, CC BY-SA 4.0, and it lags the official list."
export const PATCH_TIME_NOTE = "Times are Pacific. A note can be posted the evening before the date in its title. Hotfix or patch is taken from the title, not the page name."
