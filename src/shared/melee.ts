import type { SpellFile } from "./loadout"

export interface MeleeSkill {
  name: string
  level: number
  group: string
}

export interface MeleeDisc {
  name: string
  level: number
  duration: string
  detail: string
}

export interface MeleePoison {
  name: string
  level: number
  strikes: string
  detail: string
}

export interface MeleeClassView {
  className: string
  note: string
  discsUnverified: boolean
  stances: string[]
  skills: MeleeSkill[]
  disciplines: MeleeDisc[]
  poisons: MeleePoison[]
}

const UNVERIFIED = new Set(["Berserker", "Monk", "Warrior"])

/** Skills, disciplines, and poisons for a class that has no spell list. */
export function meleeSummary(
  file: SpellFile,
  className: string,
  level: number,
  strikes: Map<string, string[]>
): MeleeClassView | null {
  const data = file.classes[className] as (SpellFile["classes"][string] & { abilities?: AbilityBag; no_spell_list_note?: string }) | undefined
  if (!data || data.has_spell_list) return null
  const raw = data.abilities as AbilityBag | unknown[] | undefined
  const bag: AbilityBag = raw && !Array.isArray(raw) ? raw : {}
  const skills = (bag.skills || [])
    .map((row) => ({
      name: text(row.Skill) || text(row["Skill Name"]) || "Skill",
      level: number(row.level),
      group: text(row.group) || "Skill"
    }))
    .filter((row) => row.level <= level)
  const disciplines = (bag.disciplines || [])
    .filter((row) => number(row.level) <= level && !row.above_current_cap)
    .map((row) => ({
      name: text(row.name) || "Discipline",
      level: number(row.level),
      duration: text(row.duration) || "",
      detail: [text(row.description), text(row.reuse_time) || text(row.reuse_time_starting)].filter(Boolean).join(" ")
    }))
  const poisons = (bag.poisons || [])
    .filter((row) => number(row.level) <= level && !row.above_current_cap)
    .map((row) => ({
      name: text(row.name) || "Poison",
      level: number(row.level),
      strikes: (strikes.get(text(row.name).toLowerCase()) || []).join(", "),
      detail: text(row.description)
    }))
  const stances = (bag.stances_and_invocations || []).map(stanceName).filter(Boolean)
  return {
    className,
    note: text(data.no_spell_list_note) || text(bag.disciplines_availability),
    discsUnverified: UNVERIFIED.has(className),
    stances,
    skills,
    disciplines,
    poisons
  }
}

interface AbilityBag {
  skills?: Record<string, unknown>[]
  disciplines?: Record<string, unknown>[]
  poisons?: Record<string, unknown>[]
  stances_and_invocations?: unknown[]
  disciplines_availability?: string
}

function stanceName(row: unknown): string {
  if (typeof row === "string") return row.trim()
  if (row && typeof row === "object") return text((row as Record<string, unknown>).name)
  return ""
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}
