import { spellKey } from "./text"

/** Spells whose landing line is exactly "You go berserk." */
const LANDS_ON_BERSERK = new Set(["frenzy", "fury", "mcvaxius berserker crescendo"])

const MELEE = new Set(["berserker", "warrior"])
const CASTER = new Set(["shaman", "bard", "beastlord"])

export type BerserkCall = "innate" | "skip" | { spell: string }

const NAMES: Record<string, string> = {
  frenzy: "Frenzy",
  fury: "Fury",
  "mcvaxius berserker crescendo": "McVaxius' Berserker Crescendo"
}

/**
 * "You go berserk." is both a Shaman, Bard, and Beastlord land line and the
 * Warrior/Berserker frenzy. An open cast of one of those spells wins.
 * If several are open, or the classes could be either, skip the line.
 */
export function classifyBerserk(classes: string[], recentCasts: string[]): BerserkCall {
  const hits = [...new Set(recentCasts.map((name) => spellKey(name)).filter((key) => LANDS_ON_BERSERK.has(key)))]
  if (hits.length === 1) return { spell: NAMES[hits[0]] || hits[0] }
  if (hits.length > 1) return "skip"
  const melee = classes.some((name) => MELEE.has(name.toLowerCase()))
  const caster = classes.some((name) => CASTER.has(name.toLowerCase()))
  if (melee && !caster) return "innate"
  return "skip"
}
