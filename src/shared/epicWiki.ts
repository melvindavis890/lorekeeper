import type { EpicGuide, EpicItem, EpicStep } from "./epics"
import { normalizeItemName } from "./text"

/**
 * Class pages on the EverQuest Legends Wiki. Add a row and re-run
 * `npm run scrape:epics -- --classes "Paladin"` when a guide should be refreshed.
 * Project 1999 is not listed here: the scraper follows a project1999.com link
 * only when that EQL page defers to it.
 */
export interface EpicClassEntry {
  class: string
  eqlPage: string
}

export const EPIC_CLASS_REGISTRY: EpicClassEntry[] = [
  { class: "Bard", eqlPage: "Bard_Epic_Quest" },
  { class: "Beastlord", eqlPage: "Beastlord_Epic_Quest" },
  { class: "Berserker", eqlPage: "Berserker_Epic_Quest" },
  { class: "Cleric", eqlPage: "Cleric_Epic_Quest" },
  { class: "Druid", eqlPage: "Druid_Epic_Quest" },
  { class: "Enchanter", eqlPage: "Enchanter_Epic_Quest" },
  { class: "Magician", eqlPage: "Magician_Epic_Quest" },
  { class: "Monk", eqlPage: "Monk_Epic_Quest" },
  { class: "Necromancer", eqlPage: "Necromancer_Epic_Quest" },
  { class: "Paladin", eqlPage: "Paladin_Epic_Quest" },
  { class: "Ranger", eqlPage: "Ranger_Epic_Quest" },
  { class: "Rogue", eqlPage: "Rogue_Epic_Quest" },
  { class: "Shadow Knight", eqlPage: "Shadow_Knight_Epic_Quest" },
  { class: "Shaman", eqlPage: "Shaman_Epic_Quest" },
  { class: "Warrior", eqlPage: "Warrior_Epic_Quest" },
  { class: "Wizard", eqlPage: "Wizard_Epic_Quest" }
]

/** The 1.0 epics for the freeport trio. Other classes stay in the registry until scraped. */
export const DEFAULT_SCRAPE_CLASSES = ["Shadow Knight", "Necromancer", "Shaman"]

const LICENSE_NOTE =
  "EverQuest Legends Wiki text is licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/); credit EverQuest Legends Wiki and link the source page. Derived data here is shared under CC BY-SA 4.0."

const GENERIC = new Set([
  "symbol", "gem", "head", "journal", "book", "books", "booklet", "report", "reports",
  "pelt", "ring", "tear", "scale", "diary", "note", "letter", "tome", "box", "page",
  "pages", "seal", "coin", "token", "herb", "moss", "robe", "item", "items", "epic", "icon"
])

const FILLER = new Set([
  "the", "a", "an", "his", "her", "of", "and", "small", "tiny", "slot", "refined",
  "prepared", "twisted", "scaled", "child", "childs", "completed", "6", "3", "1"
])

export function eqlPageUrl(page: string): string {
  return `https://eqlwiki.com/${page}`
}

export function eqlApiUrl(page: string): string {
  return `https://eqlwiki.com/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`
}

export function epicEntry(className: string): EpicClassEntry | undefined {
  const key = className.trim().toLowerCase()
  return EPIC_CLASS_REGISTRY.find((entry) => entry.class.toLowerCase() === key)
}

export function wikiPlain(input: string): string {
  let s = input.replace(/[’‘]/g, "'")
  s = s.replace(/\{\{:\s*([^}|]+?)\s*\}\}/g, "$1")
  s = s.replace(/\{\{[^{}]*\}\}/g, " ")
  s = s.replace(/\[\[(?:File|Image):[^\]]+\]\]/gi, " ")
  s = s.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => {
    return (label || target).replace(/_/g, " ").trim()
  })
  s = s.replace(/'{2,}/g, "")
  s = s.replace(/<[^>]+>/g, " ")
  s = s.replace(/\[(https?:\/\/[^\s\]]+)\s+([^\]]+)\]/g, "$2")
  s = s.replace(/&nbsp;/g, " ").replace(/&#39;/g, "'")
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
  s = s.replace(/[ \t]{2,}/g, " ")
  return s.trim()
}

export function extractChecklist(wikitext: string): string {
  const lines = wikitext.split(/\r?\n/)
  const heading = /^(=+)\s*(.*?)\s*\1\s*$/
  let start = -1
  let level = 2
  for (let i = 0; i < lines.length; i++) {
    const mark = lines[i].match(heading)
    if (mark && /checklist/i.test(mark[2])) {
      start = i
      level = mark[1].length
      break
    }
  }
  if (start < 0) {
    const stage = lines.findIndex((line) => /^=+\s*Stage\b/i.test(line))
    return stage < 0 ? "" : lines.slice(stage).join("\n")
  }
  const body: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    const mark = lines[i].match(heading)
    if (mark && mark[1].length <= level) {
      const title = mark[2]
      const kept = body.join("\n")
      const bullets = kept.match(/^\*/gm)?.length || 0
      if (/walkthrough|dialogue|reference|^guides?$/i.test(title)) break
      if (mark[1].length < level) break
      if (bullets >= 3 && !/making|stage|checklist|trial|part/i.test(title)) break
    }
    body.push(lines[i])
  }
  return body.join("\n")
}

/** A project1999.com URL written on the page, if the EQL article points at one. */
export function deferralUrl(wikitext: string): string | null {
  const direct = wikitext.match(/https?:\/\/wiki\.project1999\.com\/[^\s\]|}<'"]+/i)
  if (!direct) return null
  return direct[0].replace(/[),.;]+$/, "")
}

/** Fewer than three checklist bullets means the EQL page is not the walkthrough. */
export function checklistIsThin(wikitext: string): boolean {
  const bullets = extractChecklist(wikitext).match(/^\*/gm)
  return !bullets || bullets.length < 3
}

export function eqlNotesFrom(wikitext: string): string[] {
  const brackets = wikitext.match(/\[EQL:[^\]\n]+[)\]]|\(EQL:[^)\n]+\)/gi) || []
  const lines: string[] = []
  for (const line of wikitext.split(/\r?\n/)) {
    if (!/\bEQL\b|EverQuest Legends/i.test(line)) continue
    const plain = wikiPlain(line)
    const at = plain.search(/EverQuest Legends|\bEQL\b/i)
    if (at < 0) continue
    lines.push(plain.slice(Math.max(0, at - 90), at + 240).trim())
  }
  return unique([...brackets.map((note) => wikiPlain(note)), ...lines]).slice(0, 8)
}

/** Build one class guide from the EQL wikitext, following a Project 1999 page only when the checklist defers. */
export function guideFromWikiSources(input: {
  className: string
  pageUrl: string
  eqlText: string
  fetchedAt: string
  deferredText?: string | null
}): EpicGuide {
  const deferred = deferralUrl(input.eqlText)
  let wikitext = input.eqlText
  let authoritative = input.pageUrl
  const extraNotes: string[] = []
  if (deferred && checklistIsThin(input.eqlText)) {
    if (input.deferredText) {
      wikitext = input.deferredText
      authoritative = deferred
      extraNotes.push(`The EverQuest Legends Wiki checklist points at ${deferred}. Steps were parsed from that page.`)
    } else {
      extraNotes.push(`The EverQuest Legends Wiki points at ${deferred}, and that page was not available. No steps were invented.`)
    }
  } else if (deferred) {
    extraNotes.push(`The EverQuest Legends Wiki links to ${deferred} and also has its own checklist. Steps were parsed from the EQL checklist.`)
  }
  return parseEpicWikitext({
    className: input.className,
    pageUrl: authoritative,
    fetchedAt: input.fetchedAt,
    wikitext,
    sourceUrls: authoritative === input.pageUrl ? [] : [input.pageUrl],
    extraNotes,
    authoritative,
    deferredUrl: deferred
  })
}

export function mergeScrapedGuides(existing: EpicGuide[], scraped: EpicGuide[]): EpicGuide[] {
  const byClass = new Map(scraped.map((guide) => [guide.class, guide]))
  const seen = new Set<string>()
  const merged = existing.map((guide) => {
    const next = byClass.get(guide.class)
    if (!next) return guide
    seen.add(guide.class)
    return next
  })
  for (const guide of scraped) {
    if (!seen.has(guide.class)) merged.push(guide)
  }
  return merged
}

interface LinkSpan {
  name: string
  target: string
  start: number
  end: number
}

interface FoundItem {
  name: string
  count: number
  ambiguous: boolean
  how: string
  note?: string
}

interface BulletFacts {
  optional: boolean
  text: string
  npcs: string[]
  zones: string[]
  items: FoundItem[]
  rewards: string[]
  currency: string[]
}

interface RawStep {
  title: string
  /** Wiki markup, used to tell items, NPCs, and zones apart. */
  rawBullets: string[]
  /** Same bullets with markup removed, shown to the player. */
  bullets: string[]
  prose: string
}

export interface ParseEpicOptions {
  className: string
  pageUrl: string
  fetchedAt: string
  wikitext: string
  sourceUrls?: string[]
  extraNotes?: string[]
  authoritative?: string
  deferredUrl?: string | null
}

export function parseEpicWikitext(opts: ParseEpicOptions): EpicGuide {
  const checklist = extractChecklist(opts.wikitext)
  const rewards = rewardNames(opts.wikitext)
  const rawSteps = splitChecklist(checklist)
  const namedReports = numberedItemLinks(opts.wikitext, "City of Mist Reports")
  const priorNames: string[] = []
  const steps: EpicStep[] = []
  for (const raw of rawSteps) {
    const facts = raw.rawBullets.map(analyzeBullet)
    const built = buildStep(raw, facts, priorNames, namedReports, opts.pageUrl, opts.wikitext)
    for (const item of built.required_items) priorNames.push(item.name)
    for (const reward of built.reward_items || []) priorNames.push(reward)
    steps.push(built)
  }
  markOptional(steps, checklist)
  applyPageNames(steps, opts.wikitext)
  const checklistNotes = checklistNotesFrom(checklist)
  const eqlNotes = unique([...(opts.extraNotes || []), ...eqlNotesFrom(opts.wikitext)])
  const related = relatedQuestUrls(checklist, opts.pageUrl)
  const sources = unique([opts.pageUrl, ...(opts.deferredUrl ? [opts.deferredUrl] : []), ...related, ...(opts.sourceUrls || [])])
  return {
    class: opts.className,
    epic_name: rewards[rewards.length - 1] || "",
    final_reward: rewards.join(", "),
    source_urls: sources,
    license_note: LICENSE_NOTE,
    scraped_at: opts.fetchedAt,
    eql_notes: eqlNotes,
    checklist_notes: checklistNotes,
    authoritative: opts.authoritative || opts.pageUrl,
    deferred_url: opts.deferredUrl || null,
    steps: steps.map((step, index) => ({ ...step, n: index + 1 }))
  }
}

function applyPageNames(steps: EpicStep[], wikitext: string) {
  const ring = /Engraved Ring/.test(wikitext) ? "Engraved Ring" : ""
  const diary = wikitext.match(/Neh`Ashiir's Diary/)?.[0] || wikitext.match(/Neh's Diary/)?.[0] || ""
  for (const step of steps) {
    for (const item of step.required_items) {
      const key = normalizeItemName(item.name)
      const said = item.name
      if (ring && (key === "ring" || key === "his ring")) {
        item.name = ring
        item.ambiguous = false
        item.how_obtained = `The checklist says "${said}". The walkthrough names ${ring}.`
      } else if (diary && (key === "diary" || key === "her diary")) {
        item.name = diary
        item.ambiguous = false
        item.how_obtained = `The checklist says "${said}". The walkthrough names ${diary}.`
      }
    }
    if (step.required_items.some((item) => item.ambiguous)) step.ambiguous = true
    else if (step.required_items.some((item) => !item.ambiguous) && step.required_items.length) {
      step.ambiguous = false
      step.verified = step.required_items.every((item) => !item.ambiguous)
    }
  }
}

function rewardNames(wikitext: string): string[] {
  const names: string[] = []
  const start = wikitext.search(/==\s*Rewards?\s*==/i)
  if (start >= 0) {
    let chunk = wikitext.slice(start)
    const end = chunk.slice(10).search(/\n==[^=]/)
    if (end >= 0) chunk = chunk.slice(0, end + 10)
    const re = /\{\{:\s*([^}|]+?)\s*\}\}/g
    let match: RegExpExecArray | null
    while ((match = re.exec(chunk))) names.push(match[1].replace(/_/g, " ").trim())
  }
  if (names.length) return unique(names)
  const heading = wikitext.match(/^==\s*([^=\n]+?)\s*==\s*$/m)
  if (!heading) return []
  const title = wikiPlain(heading[1])
  const epic = title.split(/\s+[—–-]\s+/).pop()?.trim() || ""
  return epic ? [epic] : []
}

function splitChecklist(checklist: string): RawStep[] {
  const body = checklist.replace(/^==\s*Checklist\s*==\s*/i, "")
  const heading = /^(={3,6})\s*(.*?)\s*\1\s*$/gm
  const marks = [...body.matchAll(heading)]
  if (marks.length === 0) return flatSteps(body)
  const steps: RawStep[] = []
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]
    const start = (mark.index ?? 0) + mark[0].length
    const end = i + 1 < marks.length ? (marks[i + 1].index ?? body.length) : body.length
    const chunk = body.slice(start, end)
    const title = wikiPlain(mark[2]).replace(/\s+/g, " ").trim()
    if (title) steps.push({ title, ...bulletSplit(chunk) })
  }
  return steps
}

function flatSteps(body: string): RawStep[] {
  const lines = body.split(/\r?\n/)
  const steps: RawStep[] = []
  let current: string[] = []
  const flush = () => {
    if (!current.length) return
    const text = wikiPlain(current[0].replace(/^[:*#]+\s*/, ""))
    if (text) {
      const rawBullets = current.map((line) => line.replace(/^[:*#]+\s*/, ""))
      steps.push({
        title: shortTitle(text),
        rawBullets,
        bullets: rawBullets.map((line) => wikiPlain(line)).filter(Boolean),
        prose: ""
      })
    }
    current = []
  }
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^\*(?!\*)/.test(trimmed)) {
      flush()
      current = [trimmed.replace(/^\*\s*/, "")]
    } else if (/^[:*#]/.test(trimmed) && current.length) {
      current.push(line)
    }
  }
  flush()
  return steps
}

function bulletSplit(chunk: string): { rawBullets: string[]; bullets: string[]; prose: string } {
  const rawBullets: string[] = []
  const prose: string[] = []
  for (const line of chunk.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^\{\{/.test(trimmed)) continue
    if (/^[:*#]/.test(trimmed)) rawBullets.push(trimmed.replace(/^[:*#]+\s*/, ""))
    else prose.push(trimmed)
  }
  return {
    rawBullets,
    bullets: rawBullets.map((line) => wikiPlain(line)).filter(Boolean),
    prose: wikiPlain(prose.join("\n"))
  }
}

function shortTitle(text: string): string {
  const sentence = text.split(/(?<=\.)\s/)[0] || text
  const clean = sentence.replace(/\.$/, "").trim()
  if (clean.length <= 88) return clean
  const words = text.split(/\s+/).slice(0, 12).join(" ")
  return words.length < text.length ? `${words}…` : words
}

function analyzeBullet(raw: string): BulletFacts {
  const optional = /^\(optional\)/i.test(raw.trim())
  const text = wikiPlain(raw)
  const source = raw
    .replace(/[’‘]/g, "'")
    .replace(/\(\s*NOTE:[^)]*\)/gi, " ")
    .replace(/\(\s*optional\s*\)/gi, " ")
    .replace(/\((?![^)]*\bdrop)[^)]*\)/gi, " ")
  const zones = zonesIn(source)
  const currency = currencyNotes(source)
  const pieces = clauses(source)
  const npcs: string[] = []
  const items: FoundItem[] = []
  const rewards: string[] = []
  for (const part of pieces) {
    readClause(part, text, npcs, items, rewards)
  }
  return {
    optional,
    text,
    npcs: unique(npcs),
    zones: unique(zones),
    items: optional ? [] : items,
    rewards: optional ? [] : unique(rewards),
    currency
  }
}

function clauses(raw: string): string[] {
  const parts = raw.split(/(?<=[.!;])\s+|(?:(?<=^)|(?<=\s)|(?<=,)|(?<=\band\s))(?=(?:give|kill|loot|loots|hail|combine|collect|buy|obtain|turn|take|gather)\b)/i)
  const out = parts.map((part) => part.trim()).filter(Boolean)
  return out.length ? out : [raw]
}

function readClause(part: string, how: string, npcs: string[], items: FoundItem[], rewards: string[]) {
  const partVerb = part.match(/^(?:\(\s*optional\s*\)\s*)?([A-Za-z]+)/i)?.[1].toLowerCase() || ""
  const links = linkSpans(part).filter((link) => keepLink(link))
  const zoneNames = new Set(zonesIn(part).map((zone) => normalizeItemName(zone)))
  const itemLinks = links.filter((link) => !zoneNames.has(normalizeItemName(link.name)) && !zoneish(link.name))
  const handIn = /^(give|turn|hand|combine|take)$/.test(partVerb) && (partVerb !== "take" || /\bto\b/i.test(part))
  if (/^(kill|hail|talk|speak)$/.test(partVerb)) {
    const npc = itemLinks.find((link) => !/\b(?:for|drops|drop|loot|loots|get|receive)\b/i.test(gapBefore(part, link)))
    if (npc) npcs.push(npc.name)
    let dropped = false
    for (const link of itemLinks) {
      if (npc && link === npc && !dropped) continue
      const before = gapBefore(part, link)
      const joined = dropped && /^\s*(?:&|and|,)\s*$/i.test(before)
      if (/\b(?:get|drops|drop|loot|loots|for)\b/i.test(before) || joined) {
        items.push(found(link.name, countBefore(part, link.start), how, true))
        dropped = true
      } else if (/^kill/.test(partVerb) && !/\b(?:in|from)\b/i.test(before)) {
        npcs.push(link.name)
        dropped = false
      }
    }
    const loose = !dropped ? looseLoot(part) : null
    if (loose && !items.some((item) => normalizeItemName(item.name) === normalizeItemName(loose))) items.push(found(loose, 1, how, false))
    const got = phraseAfter(part, /\b(?:to get|and get|get)\s+(?:a |an |the )?/)
    if (got && !items.some((item) => normalizeItemName(item.name) === normalizeItemName(got.name))) items.push(found(got.name, got.count, how, false))
    return
  }
  if (/^receive$/.test(partVerb)) {
    for (const link of itemLinks) rewards.push(link.name)
    const phrase = loosePhrase(part.replace(/^receive\s+/i, "")) || titledReward(part.replace(/^receive\s+/i, ""))
    if (phrase) rewards.push(phrase)
    return
  }
  if (/^(loot|loots|gather|collect|buy|obtain)$/.test(partVerb) || (partVerb === "take" && !handIn)) {
    const acquired = itemLinks.filter((link) => !/\b(?:from|in|of)\b/i.test(gapBefore(part, link)))
    if (acquired.length) {
      for (const link of acquired) items.push(found(link.name, countBefore(part, link.start), how, true))
    } else {
      const loose = looseLoot(part)
      if (loose) items.push(found(loose, 1, how, false))
    }
    return
  }
  if (handIn) {
    const rewardAt = part.search(/\b(?:for|to produce|to get|and receive|receive)\b/i)
    const npcAt = part.search(/\b(?:to|into)\b(?!\s+(?:get|produce|receive)\b)/i)
    let npcLink: LinkSpan | null = null
    if (npcAt >= 0) {
      npcLink = itemLinks.find((link) => link.start > npcAt && (rewardAt < 0 || link.start < rewardAt)) || null
      if (!npcLink && (rewardAt < 0 || npcAt < rewardAt)) {
        const plainNpc = loosePhrase(part.slice(npcAt).replace(/^\s*(?:to|into)\s+/i, ""))
        if (plainNpc && !isAmbiguousName(plainNpc) && !zoneish(plainNpc)) npcs.push(plainNpc)
      }
    } else if (/^give/.test(partVerb) && itemLinks.length > 1 && itemLinks[0].start < 20) {
      npcLink = itemLinks[0]
    }
    if (npcLink) npcs.push(npcLink.name)
    for (const link of itemLinks) {
      if (npcLink && link === npcLink) continue
      if (rewardAt >= 0 && link.start >= rewardAt) rewards.push(link.name)
      else items.push(found(link.name, countBefore(part, link.start), how, true))
    }
    if (rewardAt >= 0) {
      const rewardPhrase = loosePhrase(part.slice(rewardAt).replace(/^\s*(?:for|to produce|to get|and receive|receive)\s+/i, ""))
      if (rewardPhrase) rewards.push(rewardPhrase)
    }
    const inputEnd = rewardAt >= 0 ? rewardAt : part.length
    const inputStart = 0
    const npcCut = npcAt >= 0 && npcAt < inputEnd ? npcAt : inputEnd
    for (const phrase of loosePhrases(part.slice(inputStart, npcCut))) {
      if (items.some((item) => normalizeItemName(item.name) === normalizeItemName(phrase))) continue
      items.push(found(phrase, 1, how, false))
    }
    return
  }
  for (const link of itemLinks) {
    const before = gapBefore(part, link)
    if (/\b(?:receive|loot|loots|drops|drop)\b/i.test(before)) {
      if (/\breceive\b/i.test(before) && !/\b(?:loot|drops|drop)\b/i.test(before)) rewards.push(link.name)
      else items.push(found(link.name, countBefore(part, link.start), how, true))
    } else if (/\b(?:talking to|talk to|hail|speaking to|speak to|kill)\b/i.test(before)) npcs.push(link.name)
  }
  const received = part.match(/\breceive\s+(?:a |an |the )?([A-Za-z][^,.;\[]{1,40})/i)
  if (received && !/\[\[/.test(received[1])) {
    const name = received[1].replace(/\s+\b(?:from|in)\b.*$/i, "").trim()
    if (name && !rewards.some((reward) => normalizeItemName(reward) === normalizeItemName(name))) items.push(found(name, 1, how, false))
  }
}

function gapBefore(part: string, link: LinkSpan): string {
  const links = linkSpans(part)
  const index = links.findIndex((row) => row.start === link.start)
  const from = index > 0 ? links[index - 1].end : 0
  return part.slice(from, link.start)
}

function buildStep(
  raw: RawStep,
  facts: BulletFacts[],
  priorNames: string[],
  namedReports: string[],
  pageUrl: string,
  wikitext: string
): EpicStep {
  const items: FoundItem[] = []
  const rewards: string[] = []
  const npcs: string[] = []
  const zones: string[] = []
  const notes: string[] = []
  for (const fact of facts) {
    npcs.push(...fact.npcs)
    zones.push(...fact.zones)
    for (const note of fact.currency) notes.push(note)
    for (const item of fact.items) {
      const resolved = resolveName(item.name, [...priorNames, ...items.map((row) => row.name), ...rewards])
      const renamed = resolved.name !== item.name
      const next: FoundItem = {
        ...item,
        name: resolved.name,
        ambiguous: renamed ? resolved.ambiguous : item.ambiguous,
        how: renamed && resolved.note ? resolved.note : item.how
      }
      if (coveredBy(items, next.name) || !saneItem(next.name)) continue
      if (!renamed && resolved.note) notes.push(resolved.note)
      pushItem(items, next)
    }
    for (const reward of fact.rewards) {
      const resolved = resolveName(reward, [...priorNames, ...rewards])
      if (resolved.ambiguous && resolved.name === reward) continue
      if (!saneItem(resolved.name)) continue
      rewards.push(resolved.name)
    }
  }
  if (namedReports.length && /6 reports/i.test(`${raw.title} ${raw.bullets.join(" ")}`)) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (/report/i.test(items[i].name)) items.splice(i, 1)
    }
    for (const name of namedReports) {
      pushItem(items, {
        name,
        count: 1,
        ambiguous: false,
        how: "Named under The City of Mist Reports on this page. The checklist only says \"6 reports\"."
      })
    }
    notes.push("Item names come from the City of Mist Reports section on this page. The checklist only says \"6 reports\".")
  }
  for (const pair of SPELLING) {
    const stepText = `${raw.title} ${raw.bullets.join(" ")} ${items.map((item) => item.name).join(" ")}`
    if (stepText.includes(pair[0]) && wikitext.includes(pair[1])) {
      notes.push(stepText.includes(pair[1])
        ? `The checklist uses both "${pair[0]}" and "${pair[1]}".`
        : `This checklist uses "${pair[0]}". Elsewhere on the page the spelling is "${pair[1]}".`)
    }
  }
  const ambiguity = unique(notes.filter((note) => /does not give an item name/i.test(note)))
  const spelling = unique(notes.filter((note) => /spelling is|uses both/i.test(note)))
  const currency = unique(notes.filter((note) => /not an inventory row/i.test(note)))
  const reportNote = unique(notes.filter((note) => /City of Mist Reports/i.test(note)))
  const ambiguous = items.some((item) => item.ambiguous)
  const solid = items.filter((item) => !item.ambiguous)
  const rewardItems = unique(rewards).filter((name) => !items.some((item) => normalizeItemName(item.name) === normalizeItemName(name)))
  return {
    n: 0,
    title: raw.title,
    npc: unique(npcs).join("; "),
    zone: unique(zones).join("; "),
    location_hint: coordinateHints(`${raw.bullets.join(" ")} ${raw.prose}`).join("; "),
    instructions: raw.prose,
    bullets: raw.bullets,
    required_items: items.map(toEpicItem),
    reward_items: rewardItems,
    reward: rewardItems,
    log_hints: logHints(wikitext, rewardItems),
    verified: !ambiguous && solid.length > 0,
    source_url: pageUrl,
    source_type: namedReports.length && /6 reports/i.test(raw.bullets.join(" "))
      ? "EQL wiki checklist; item names from the walkthrough on the same page"
      : "EQL wiki checklist",
    ambiguous,
    ambiguity_notes: unique([...ambiguity, ...(ambiguous && !ambiguity.length ? ["The wiki wording for this step is incomplete."] : [])]),
    notes: unique([...spelling, ...currency, ...reportNote]).join(" ")
  }
}

const SPELLING: [string, string][] = [
  ["Mainsi", "Manisi"],
  ["Regents", "Reagents"],
  ["Gkzzallk in a Bottle", "Gkzzallk in a Box"]
]

function markOptional(steps: EpicStep[], checklist: string): void {
  const plain = wikiPlain(checklist)
  const match = plain.match(/([^.]+)\bare not required\b/i)
  if (!match) return
  const sentence = match[1]
  for (const step of steps) {
    if (sentence.toLowerCase().includes(step.title.toLowerCase())) step.optional = true
  }
}

function checklistNotesFrom(checklist: string): string[] {
  const body = checklist.replace(/^==\s*Checklist\s*==\s*/i, "")
  const firstHeading = body.search(/^={3,}/m)
  const scope = firstHeading >= 0 ? body.slice(0, firstHeading) : body
  const notes: string[] = []
  for (const line of scope.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^[=:*#]/.test(trimmed) || /^\{\{/.test(trimmed)) continue
    const plain = wikiPlain(trimmed)
    if (plain.length >= 40) notes.push(plain)
  }
  const notRequired = body.split(/\r?\n/).find((row) => /\bare not required\b/i.test(row))
  if (notRequired) notes.push(wikiPlain(notRequired))
  return unique(notes).slice(0, 4)
}

function numberedItemLinks(wikitext: string, heading: string): string[] {
  const re = new RegExp(`==+\\s*[^\\n]*${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*\\n([\\s\\S]*?)(?:\\n==|$)`, "i")
  const chunk = wikitext.match(re)?.[1] || ""
  const names: string[] = []
  const linkRe = /^\d+\)\s*\[\[([^\]|#]+)/gm
  let match: RegExpExecArray | null
  while ((match = linkRe.exec(chunk))) names.push(match[1].replace(/_/g, " ").trim())
  return unique(names)
}

function relatedQuestUrls(checklist: string, pageUrl: string): string[] {
  const urls: string[] = []
  const re = /\[\[([^\]|#]*Quest[^\]|#]*)/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(checklist))) {
    const title = match[1].trim().replace(/ /g, "_")
    const url = `https://eqlwiki.com/${title}`
    if (url !== pageUrl) urls.push(url)
  }
  return unique(urls).slice(0, 8)
}

function logHints(wikitext: string, rewards: string[]): string[] {
  if (!rewards.length) return []
  const hints: string[] = []
  const re = /You receive [^\n.]{0,80}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(wikitext))) {
    const line = wikiPlain(match[0])
    const padded = /[.!?]$/.test(line) ? line : `${line}.`
    if (rewards.some((reward) => padded.toLowerCase().includes(reward.toLowerCase()))) hints.push(padded)
  }
  return unique(hints).slice(0, 6)
}

function coordinateHints(text: string): string[] {
  return unique(text.match(/[+(]?-?\d{2,5}\s*,\s*[+-]?\d{2,5}/g) || [])
}

function toEpicItem(item: FoundItem): EpicItem {
  return {
    name: item.name,
    count: item.count || 1,
    how_obtained: item.how,
    ambiguous: item.ambiguous || undefined
  }
}

function saneItem(name: string): boolean {
  const key = normalizeItemName(name)
  if (!key || key.length < 3 || ["in", "the", "and", "for", "to", "of", "on", "you"].includes(key)) return false
  if (name.length > 60) return false
  if (/[\[\]{}()"]|eql:|\bskill\b/i.test(name)) return false
  if (/^\d+\s*(?:platinum|gold)\b/i.test(name)) return false
  if (/^(?:in|and|with|the|a|an|him|her|his|to|of)$/i.test(name)) return false
  return /[A-Za-z]{2,}/.test(name)
}

function coveredBy(items: FoundItem[], name: string): boolean {
  if (!isAmbiguousName(name)) return false
  const words = normalizeItemName(name).split(" ").filter((word) => word && !FILLER.has(word))
  if (!words.length) return false
  return items.some((item) => {
    const have = normalizeItemName(item.name).split(" ")
    return words.every((word) => have.includes(word))
  })
}

function pushItem(items: FoundItem[], next: FoundItem) {
  const key = normalizeItemName(next.name)
  const found = items.find((item) => normalizeItemName(item.name) === key)
  if (!found) {
    items.push(next)
    return
  }
  found.count = Math.max(found.count, next.count)
  if (next.ambiguous) found.ambiguous = true
  if (next.note && found.note !== next.note) found.note = next.note
}

function resolveName(name: string, prior: string[]): { name: string; ambiguous: boolean; note?: string } {
  if (!isAmbiguousName(name)) return { name, ambiguous: false }
  const nouns = normalizeItemName(name).split(" ").filter((word) => GENERIC.has(word))
  const noun = nouns[nouns.length - 1]
  const note = `The checklist says "${name}" and does not give an item name.`
  if (!noun) return { name, ambiguous: true, note }
  const hits = unique(prior).filter((candidate) => {
    const words = normalizeItemName(candidate).split(" ").filter(Boolean)
    return words[words.length - 1] === noun && !isAmbiguousName(candidate)
  })
  const firstWord = unique(prior).filter((candidate) => {
    const words = normalizeItemName(candidate).split(" ").filter(Boolean)
    return words[0] === noun && !isAmbiguousName(candidate)
  })
  const ordered = prior.filter((candidate) => hits.includes(candidate) || (hits.length === 0 && firstWord.length === 1 && candidate === firstWord[0]))
  const pick = ordered[ordered.length - 1]
  if (pick) {
    return {
      name: pick,
      ambiguous: false,
      note: `The checklist says "${name}". The page names ${pick}.`
    }
  }
  return { name, ambiguous: true, note }
}

function found(name: string, count: number, how: string, linked: boolean): FoundItem {
  const books = cleanItemName(name).match(/^(\d+)\s+books?$/i)
  const clean = books ? `${books[1]}x books` : cleanItemName(name)
  const ambiguous = books ? true : linked ? isSingleGeneric(clean) : isAmbiguousName(clean)
  return {
    name: clean,
    count: count > 0 ? count : 1,
    ambiguous,
    how: how.slice(0, 220),
    note: ambiguous ? `The checklist says "${name.trim()}" and does not give an item name.` : undefined
  }
}

function cleanItemName(name: string): string {
  return name.replace(/\s+/g, " ").trim().replace(/^(?:the|a|an)\s+/i, "")
}

function isSingleGeneric(name: string): boolean {
  const words = normalizeItemName(name).split(" ").filter(Boolean)
  return words.length === 1 && (GENERIC.has(words[0]) || FILLER.has(words[0]))
}

function zoneish(name: string): boolean {
  return /^(north|south|east|west|city|plane|lake|swamp)\b/i.test(name) && name.split(/\s+/).length <= 3
}

export function isAmbiguousName(name: string): boolean {
  if (/[A-Z][\w']*\s+[A-Z]/.test(name)) return false
  const words = normalizeItemName(name).split(" ").filter((word) => word && !FILLER.has(word) && !GENERIC.has(word))
  return words.length === 0
}

function linkSpans(raw: string): LinkSpan[] {
  const spans: LinkSpan[] = []
  const re = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    const target = match[1].replace(/_/g, " ").trim()
    if (/^(file|image|category):/i.test(target)) continue
    const label = (match[2] || target).replace(/_/g, " ").replace(/\s+/g, " ").trim()
    spans.push({ name: label, target, start: match.index, end: match.index + match[0].length })
  }
  return spans
}

function keepLink(link: LinkSpan): boolean {
  if (link.target.includes("#")) return false
  if (/quests?$/i.test(link.target) || /tests?$/i.test(link.name)) return false
  if (/test of /i.test(link.name)) return false
  return true
}

function zonesIn(raw: string): string[] {
  const zones: string[] = []
  const linked = /\bin\s+((?:(?:the|of|ruins|city|bank|lake|plane|north|south|east|west)\s+){0,5}\[\[[^\]]+\]\])/gi
  let match: RegExpExecArray | null
  while ((match = linked.exec(raw))) {
    if (/\bturning\s+in\b/i.test(raw.slice(Math.max(0, match.index - 12), match.index + 4))) continue
    const phrase = cleanZone(wikiPlain(match[1]))
    if (phrase) zones.push(phrase)
  }
  const masked = raw.replace(/\[\[[^\]]+\]\]/g, (chunk) => " ".repeat(chunk.length))
  const plain = /\bin\s+(?:the\s+)?([A-Z][\w']*(?:\s+(?:of\s+the|of|the)\s+[A-Z][\w']*|\s+[A-Z][\w']*){0,4})/g
  while ((match = plain.exec(masked))) {
    if (/\bturning\s+in\b/i.test(masked.slice(Math.max(0, match.index - 12), match.index + 4))) continue
    const phrase = cleanZone(match[1])
    if (phrase) zones.push(phrase)
  }
  const found = unique(zones)
  return found.filter((zone) => !found.some((other) => other.length > zone.length && other.toLowerCase().includes(zone.toLowerCase())))
}

function cleanZone(phrase: string): string | null {
  let zone = phrase.replace(/\s+/g, " ").trim()
  zone = zone.replace(/\s+\b(?:to|for|and|with|who|which|where|after|before|receive|give|kill|loot|turn|take)\b.*$/i, "").trim()
  if (!zone || zone.length < 3 || zone.length > 50) return null
  if (/^[A-Z]{4,}\b/.test(zone)) return null
  if (/^(to|for|and|with|of)\b/i.test(zone)) return null
  if (/indifferent|status|better|items|order|return|fight|general|optional/i.test(zone)) return null
  return zone
}

function currencyNotes(raw: string): string[] {
  const notes: string[] = []
  const re = /(\d+)\s*(platinum|gold)\b/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    notes.push(`${match[1]} ${match[2].toLowerCase()} is in the checklist and is not an inventory row.`)
  }
  return notes
}

function countBefore(raw: string, start: number): number {
  const before = raw.slice(Math.max(0, start - 16), start)
  const match = before.match(/(\d+)\s+$/)
  return match ? Number(match[1]) : 1
}

function phraseAfter(raw: string, start: RegExp): { name: string; count: number } | null {
  const match = start.exec(raw)
  if (!match) return null
  const rest = raw.slice(match.index + match[0].length)
  const link = linkSpans(rest)[0]
  if (link && link.start < 4) return { name: link.name, count: countBefore(rest, link.start) }
  const loose = loosePhrase(rest)
  return loose ? { name: loose, count: 1 } : null
}

function looseLoot(part: string): string | null {
  const match = part.match(/\b(?:loot|loots|gather|collect|obtain)\s+((?:the |a |an |his |her )?\d*\s*[A-Za-z][^,.;]{0,48})/i)
  if (!match) return null
  if (match[1].includes("[[")) return null
  return match[1].replace(/\s+/g, " ").trim()
}

function loosePhrases(inputSide: string): string[] {
  const withoutLinks = inputSide.replace(/\[\[[^\]]+\]\]/g, " ")
  const list = withoutLinks.match(/(?:give|take|turn(?:\s+in)?|hand(?:\s+in)?|combine)\s+(.+)$/i)
  if (!list) return []
  const phrases: string[] = []
  for (const piece of list[1].split(/\s*,\s*|\s+and\s+|\s+with\s+/i)) {
    const phrase = piece.replace(/^(?:and|with)\s+/i, "").replace(/^(?:him|her|them|me)\s+/i, "").replace(/^(?:the|a|an)\s+/i, "").replace(/[’‘]/g, "'").trim()
    if (phrase.length < 3 || /^\d+$/.test(phrase) || /^\d+\b/.test(phrase) || /\bin$/i.test(phrase)) continue
    if (/\b(?:platinum|gold)\b/i.test(phrase) && !/bar/i.test(phrase)) continue
    if (/^(and|with|of|the|a|an)\b/i.test(phrase)) continue
    phrases.push(phrase)
  }
  return unique(phrases)
}

function titledReward(text: string): string | null {
  const plain = text.replace(/\[\[[^\]]+\]\]/g, " ").replace(/\s+/g, " ").trim()
  const match = plain.match(/^([A-Z][^,.;]{2,60})/)
  if (!match) return null
  return match[1].replace(/\s+\b(?:from|in)\b.*$/i, "").trim()
}

function loosePhrase(text: string): string | null {
  const plain = text.replace(/\[\[[^\]]+\]\]/g, " ").replace(/\s+/g, " ").trim()
  const match = plain.match(/^(?:the|a|an)\s+([A-Za-z][^,.;]{1,60})/i)
  if (!match) return null
  return match[1].replace(/\s+\bin\b.*$/i, "").trim()
}

function unique(values: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const clean = value.replace(/\s+/g, " ").trim()
    const key = clean.toLowerCase()
    if (!clean || seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}
