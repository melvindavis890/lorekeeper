import { normalizeItemName } from "./text"

export const FACTION_MIN = -2000
export const FACTION_MAX = 2000

export interface FactionStanding {
  name: string
  min: number
  max: number
}

/** Personal faction bands from Alanna's Race Unlock Guide. Consider text also adds race, class, and spells. */
export const FACTION_STANDINGS: FactionStanding[] = [
  { name: "Ally", min: 1100, max: 2000 },
  { name: "Warmly", min: 750, max: 1099 },
  { name: "Kindly", min: 500, max: 749 },
  { name: "Amiable", min: 100, max: 499 },
  { name: "Indifferent", min: 0, max: 99 },
  { name: "Apprehensive", min: -100, max: -1 },
  { name: "Dubious", min: -500, max: -101 },
  { name: "Threatening", min: -750, max: -501 },
  { name: "Ready to attack", min: -2000, max: -751 }
]

export interface RaceFaction {
  name: string
  url: string
  optional?: boolean
}

export interface RaceHandIn {
  quest: string
  npc: string
  zone: string
  item: string
  hits: string
  url: string
}

export interface RaceMob {
  name: string
  zone: string
  hits: string
  url: string
}

export interface RaceStep {
  id: string
  text: string
}

export interface RaceUnlock {
  id: string
  name: string
  url: string
  guideUrl: string
  summary: string
  factions: RaceFaction[]
  handIns: RaceHandIn[]
  mobs: RaceMob[]
  steps: RaceStep[]
}

export interface FactionValue {
  value: number
  manual: boolean
}

export interface RaceProgress {
  unlocked: boolean
  /** When true, log lines do not change the unlock flag. */
  unlockManual: boolean
  factions: Record<string, FactionValue>
  steps: Record<string, boolean>
}

export type RaceBook = Record<string, RaceProgress>

export interface FactionEvent {
  faction?: string
  delta?: number
  cap?: "max" | "min"
  raceId?: string
}

export function clampFaction(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(FACTION_MIN, Math.min(FACTION_MAX, Math.round(value)))
}

export function factionStanding(value: number): string {
  const n = clampFaction(value)
  return FACTION_STANDINGS.find((row) => n >= row.min && n <= row.max)?.name || "Indifferent"
}

/** 0 at -2000 and 100 at +2000. */
export function factionPercent(value: number): number {
  return Math.round(((clampFaction(value) - FACTION_MIN) / (FACTION_MAX - FACTION_MIN)) * 100)
}

export function emptyRaceProgress(): RaceProgress {
  return { unlocked: false, unlockManual: false, factions: {}, steps: {} }
}

export function emptyRaceBook(): RaceBook {
  return {}
}

export function racesFromJson(json: unknown): { races: RaceUnlock[]; credit: string } {
  const file = json as { meta?: { license?: string }; races?: RaceUnlock[] }
  const races = Array.isArray(file.races) ? file.races.filter((race) => race && race.id && race.name) : []
  return { races, credit: file.meta?.license || "" }
}

function factionKey(name: string): string {
  return normalizeItemName(name)
}

export function progressFor(book: RaceBook, raceId: string): RaceProgress {
  return book[raceId] || emptyRaceProgress()
}

export function factionValue(progress: RaceProgress, name: string): FactionValue {
  const key = factionKey(name)
  const found = Object.entries(progress.factions).find(([label]) => factionKey(label) === key)
  return found ? found[1] : { value: 0, manual: false }
}

export interface RaceFactionView {
  name: string
  url: string
  optional: boolean
  value: number
  manual: boolean
  standing: string
  percent: number
}

export interface RaceView {
  id: string
  name: string
  url: string
  guideUrl: string
  summary: string
  complete: boolean
  unlocked: boolean
  unlockManual: boolean
  factions: RaceFactionView[]
  handIns: RaceHandIn[]
  mobs: RaceMob[]
  steps: { id: string; text: string; done: boolean }[]
}

export function raceViews(races: RaceUnlock[], book: RaceBook): RaceView[] {
  return races.map((race) => {
    const progress = progressFor(book, race.id)
    const factions = race.factions.map((faction) => {
      const cell = factionValue(progress, faction.name)
      return {
        name: faction.name,
        url: faction.url,
        optional: Boolean(faction.optional),
        value: cell.value,
        manual: cell.manual,
        standing: factionStanding(cell.value),
        percent: factionPercent(cell.value)
      }
    })
    return {
      id: race.id,
      name: race.name,
      url: race.url,
      guideUrl: race.guideUrl,
      summary: race.summary,
      complete: raceComplete(race, progress),
      unlocked: progress.unlocked,
      unlockManual: progress.unlockManual,
      factions,
      handIns: race.handIns,
      mobs: race.mobs,
      steps: race.steps.map((step) => ({ id: step.id, text: step.text, done: Boolean(progress.steps[step.id]) }))
    }
  })
}

export function raceComplete(race: RaceUnlock, progress: RaceProgress): boolean {
  if (progress.unlocked) return true
  const required = race.factions.filter((row) => !row.optional)
  if (required.length && required.every((row) => factionValue(progress, row.name).value >= FACTION_MAX)) return true
  if (!required.length && race.steps.length && race.steps.every((step) => progress.steps[step.id])) return true
  return false
}

export function setFaction(book: RaceBook, raceId: string, name: string, value: number, manual = true): RaceBook {
  const progress = { ...progressFor(book, raceId), factions: { ...progressFor(book, raceId).factions } }
  progress.factions[name] = { value: clampFaction(value), manual }
  return { ...book, [raceId]: progress }
}

export function clearFactionOverride(book: RaceBook, raceId: string, name: string): RaceBook {
  const current = progressFor(book, raceId)
  const factions = { ...current.factions }
  const existing = factionValue(current, name)
  factions[name] = { value: existing.value, manual: false }
  return { ...book, [raceId]: { ...current, factions } }
}

export function setRaceUnlocked(book: RaceBook, raceId: string, unlocked: boolean): RaceBook {
  const current = progressFor(book, raceId)
  return { ...book, [raceId]: { ...current, unlocked, unlockManual: true } }
}

export function followRaceLog(book: RaceBook, raceId: string): RaceBook {
  const current = progressFor(book, raceId)
  return { ...book, [raceId]: { ...current, unlockManual: false } }
}

export function setRaceStep(book: RaceBook, raceId: string, stepId: string, done: boolean): RaceBook {
  const current = progressFor(book, raceId)
  return { ...book, [raceId]: { ...current, steps: { ...current.steps, [stepId]: done } } }
}

/**
 * Faction lines Lorekeeper has seen in EQL logs:
 * "Your faction standing with X has been adjusted by -1."
 * "Your faction standing with X could not possibly get any worse."
 * Achievement lines are accepted when they name a bundled race.
 */
export function parseFactionLine(line: string, races: RaceUnlock[]): FactionEvent | null {
  const body = line.replace(/^\[[^\]]+\]\s*/, "").trim()
  const adjusted = body.match(/^Your faction standing with (.+?) has been adjusted by ([+-]?\d+)\.?$/i)
  if (adjusted) return { faction: adjusted[1].trim(), delta: Number(adjusted[2]) }
  const worded = body.match(/^Your faction standing with (.+?) has (increased|decreased) by (\d+)\.?$/i)
  if (worded) {
    const amount = Number(worded[3])
    return { faction: worded[1].trim(), delta: /decreas/i.test(worded[2]) ? -amount : amount }
  }
  const capped = body.match(/^Your faction standing with (.+?) could not possibly get any (better|worse)\.?$/i)
  if (capped) return { faction: capped[1].trim(), cap: /better/i.test(capped[2]) ? "max" : "min" }
  if (!/^You\b/i.test(body) || !/achievement/i.test(body)) return null
  if (/\b(?:says,|say,|auctions,|shouts,|tells |You told )/i.test(body)) return null
  const race = races.find((row) => body.toLowerCase().includes(row.name.toLowerCase()))
  return race ? { raceId: race.id } : null
}

export function applyFactionEvent(book: RaceBook, races: RaceUnlock[], event: FactionEvent): RaceBook {
  let next = book
  if (event.raceId) {
    const current = progressFor(next, event.raceId)
    if (!current.unlockManual) next = { ...next, [event.raceId]: { ...current, unlocked: true, unlockManual: false } }
  }
  if (!event.faction) return next
  const key = factionKey(event.faction)
  for (const race of races) {
    const faction = race.factions.find((row) => factionKey(row.name) === key)
    if (!faction) continue
    const current = progressFor(next, race.id)
    const existing = factionValue(current, faction.name)
    if (existing.manual) continue
    let value = existing.value
    if (event.cap === "max") value = FACTION_MAX
    else if (event.cap === "min") value = FACTION_MIN
    else if (typeof event.delta === "number" && Number.isFinite(event.delta)) value = clampFaction(value + event.delta)
    const factions = { ...current.factions, [faction.name]: { value, manual: false } }
    next = { ...next, [race.id]: { ...current, factions } }
  }
  return next
}

export function applyFactionLines(book: RaceBook, races: RaceUnlock[], lines: string[]): RaceBook {
  let next = book
  for (const line of lines) {
    const event = parseFactionLine(line, races)
    if (event) next = applyFactionEvent(next, races, event)
  }
  return next
}

export function readRaceBook(value: unknown): RaceBook {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const out: RaceBook = {}
  for (const [id, row] of Object.entries(value as Record<string, unknown>)) {
    if (!row || typeof row !== "object") continue
    const record = row as Partial<RaceProgress>
    const factions: Record<string, FactionValue> = {}
    if (record.factions && typeof record.factions === "object") {
      for (const [name, cell] of Object.entries(record.factions as Record<string, unknown>)) {
        if (!cell || typeof cell !== "object") continue
        const item = cell as Partial<FactionValue>
        factions[name] = { value: clampFaction(typeof item.value === "number" ? item.value : 0), manual: item.manual === true }
      }
    }
    const steps: Record<string, boolean> = {}
    if (record.steps && typeof record.steps === "object") {
      for (const [step, done] of Object.entries(record.steps as Record<string, unknown>)) steps[step] = done === true
    }
    out[id] = {
      unlocked: record.unlocked === true,
      unlockManual: record.unlockManual === true,
      factions,
      steps
    }
  }
  return out
}

export function cloneRaceBook(book: RaceBook | undefined): RaceBook {
  const next: RaceBook = {}
  for (const [id, row] of Object.entries(book || {})) {
    next[id] = {
      unlocked: row.unlocked === true,
      unlockManual: row.unlockManual === true,
      factions: Object.fromEntries(Object.entries(row.factions || {}).map(([name, cell]) => [name, { ...cell }])),
      steps: { ...(row.steps || {}) }
    }
  }
  return next
}
