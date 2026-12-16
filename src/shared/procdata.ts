import type { BuffProcLink } from "./buffprocs"
import type { ProcRule } from "./fold"
import type { RankIndex } from "./ranks"
import { spellKey } from "./text"

/**
 * procs.json. Wiki text is CC BY-SA 4.0, credit EverQuest Legends Wiki.
 * The log never marks a line as a proc. A hit with no cast is an inferred proc.
 */
export interface ProcCatalog {
  rules: ProcRule[]
  /** Spell names that are skills or shared lines, not procs. */
  notProcs: string[]
  links: BuffProcLink[]
}

export function procCatalogFromJson(data: unknown): ProcCatalog {
  const root = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  const catalog: ProcCatalog = { rules: [], notProcs: [], links: [] }
  const discrepancies = Array.isArray(root.source_discrepancies)
    ? root.source_discrepancies.filter((row): row is string => typeof row === "string")
    : []

  const weapons = Array.isArray(root.weapon_procs) ? root.weapon_procs : []
  for (const row of weapons) {
    if (!row || typeof row !== "object") continue
    const name = stringOf(row, "proc_name")
    if (!name) continue
    const sources = Array.isArray((row as Record<string, unknown>).sources)
      ? ((row as Record<string, unknown>).sources as unknown[])
      : []
    const items = sources
      .map((source) => (source && typeof source === "object" ? stringOf(source, "item") : ""))
      .filter(Boolean)
    const verified = (row as Record<string, unknown>).verified === true
    const extra = discrepancies.filter((line) => line.toLowerCase().includes(name.toLowerCase()))
    const listed = items.slice(0, 8).join(", ")
    const more = items.length > 8 ? `, and ${items.length - 8} more` : ""
    const note = [
      "Inferred proc. The log never marks a line as a proc.",
      verified ? "" : "Unverified on the wiki.",
      listed ? `Candidates: ${listed}${more}.` : "No source item is listed.",
      extra.join(" ")
    ].filter(Boolean).join(" ")
    catalog.rules.push({
      name,
      sourceType: "weapon",
      trigger: listed || null,
      note: clip(note),
      inferred: true
    })
  }

  const invocations = Array.isArray(root.invocations) ? root.invocations : []
  for (const row of invocations) {
    if (!row || typeof row !== "object") continue
    const name = stringOf(row, "invocation")
    if (!name) continue
    const verified = (row as Record<string, unknown>).verified === true
    const notes = Array.isArray((row as Record<string, unknown>).notes)
      ? ((row as Record<string, unknown>).notes as unknown[]).filter((n): n is string => typeof n === "string")
      : []
    const spellblade = /spellblade/i.test(name)
    catalog.rules.push({
      name,
      sourceType: "invocation",
      trigger: null,
      note: clip([
        spellblade
          ? "Spellblade fires the spell in gem slot 1. The log shows that spell's own lines, not a Spellblade hit."
          : "Invocation. The log records the recitation.",
        verified ? "" : "Unverified on the wiki.",
        notes.join(" ")
      ].filter(Boolean).join(" ")),
      inferred: false
    })
  }

  const grants = Array.isArray(root.buff_grants_proc) ? root.buff_grants_proc : []
  for (const row of grants) {
    if (!row || typeof row !== "object") continue
    const buff = stringOf(row, "buff")
    const raw = stringOf(row, "grants_proc")
    if (!buff || !raw) continue
    const strikeHeal = /strike heal/i.test(raw)
    const sameName = strikeHeal || spellKey(raw) === spellKey(buff) || /\(same name\)/i.test(raw)
    const proc = sameName ? buff : raw.replace(/\s*\(.*$/, "").trim()
    const notes = Array.isArray((row as Record<string, unknown>).notes)
      ? ((row as Record<string, unknown>).notes as unknown[]).filter((n): n is string => typeof n === "string")
      : []
    const verified = (row as Record<string, unknown>).verified === true
    catalog.links.push({
      buff,
      proc,
      castIsProcFire: !sameName,
      sameName: sameName && !strikeHeal,
      strikeHeal,
      inferred: notes.some((note) => /inferred/i.test(note)) || !verified,
      source: verified ? "manual" : "wiki",
      fade: stringOf(row, "buff_fade_on_you_wiki") || null,
      note: clip(notes.join(" ") || (strikeHeal
        ? "The heal uses the buff's name. Cleric sources disagree: the class list says reflect, the spell page says a strike heal."
        : "Granted by the buff. Begins-casting lines of this proc are the proc firing."))
    })
  }

  const skipped = Array.isArray(root.observed_but_not_attributed_to_procs) ? root.observed_but_not_attributed_to_procs : []
  for (const row of skipped) {
    if (!row || typeof row !== "object") continue
    const line = stringOf(row, "line")
    const reason = stringOf(row, "reason")
    const named = line.match(/by ([A-Za-z][^.]*)\.?$/)
    if (!named) continue
    if (/blessing of the lord commander/i.test(named[1])) continue
    catalog.notProcs.push(named[1].replace(/<[^>]+>/g, "").trim())
    void reason
  }

  if (!catalog.rules.length && Array.isArray(root.rules)) {
    for (const row of root.rules) {
      if (!row || typeof row !== "object") continue
      const name = stringOf(row, "name")
      if (!name) continue
      catalog.rules.push({
        name,
        sourceType: (stringOf(row, "sourceType") || "unclassified") as ProcRule["sourceType"],
        trigger: stringOf(row, "trigger") || null,
        note: stringOf(row, "note")
      })
    }
  }

  return catalog
}

/** Poison coatings grant strike spells. A begins-casting line of the strike is the proc. */
export function roguePoisonLinks(ranks: RankIndex): BuffProcLink[] {
  const links: BuffProcLink[] = []
  for (const row of ranks.roguePoisons) {
    for (const strike of row.strikes) {
      links.push({
        buff: row.poison,
        proc: strike,
        castIsProcFire: true,
        inferred: true,
        source: "wiki",
        fade: null,
        note: "Rogue poison strike. The coating duration is not observable in the log."
      })
    }
  }
  return links
}

function stringOf(row: object, key: string): string {
  const value = (row as Record<string, unknown>)[key]
  return typeof value === "string" ? value.trim() : ""
}

function clip(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim()
  return clean.length > 320 ? `${clean.slice(0, 317)}...` : clean
}
