import { classByCode } from "./spells"
import { spellKey } from "./text"

export interface ClassEvidence {
  name: string
  weight: number
}

/**
 * Pick up to three classes. A /who row for this character wins.
 * Otherwise the classes are the ones that uniquely explain the spells cast
 * or scribed, highest exclusive count first. A class is added for shared
 * spells only when those spells are not already explained.
 */
/** A hand-picked trio wins. Otherwise the newest /who of this character wins over spells. */
export function resolveClasses(input: {
  source: "auto" | "manual"
  manual: string[]
  who: string[] | null
  owners: Map<string, string[]>
  evidence: ClassEvidence[]
}): string[] {
  if (input.source === "manual") return input.manual.filter((name) => name.length > 0).slice(0, 3)
  return detectClasses(input.owners, input.evidence, input.who)
}

export function detectClasses(
  owners: Map<string, string[]>,
  evidence: ClassEvidence[],
  who: string[] | null
): string[] {
  const fromWho: string[] = []
  for (const code of who || []) {
    const known = classByCode(code)?.name
    const name = known || (/^[A-Za-z]{2,4}$/.test(code) ? code.toUpperCase() : "")
    if (name && !fromWho.includes(name)) fromWho.push(name)
  }
  if (fromWho.length) return fromWho.slice(0, 3)

  const spells: { owners: string[]; weight: number }[] = []
  const exclusive = new Map<string, number>()
  for (const row of evidence) {
    const list = owners.get(spellKey(row.name))
    if (!list?.length || row.weight <= 0) continue
    spells.push({ owners: list, weight: row.weight })
    if (list.length === 1) exclusive.set(list[0], (exclusive.get(list[0]) || 0) + row.weight)
  }
  const chosen = [...exclusive.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 3)
    .map(([name]) => name)

  const pool = new Set<string>()
  for (const spell of spells) for (const name of spell.owners) pool.add(name)
  while (chosen.length < 3) {
    let best: string | null = null
    let bestScore = 0
    for (const name of pool) {
      if (chosen.includes(name)) continue
      let score = 0
      for (const spell of spells) {
        if (!spell.owners.includes(name)) continue
        if (spell.owners.some((owner) => chosen.includes(owner))) continue
        score += spell.weight
      }
      if (score > bestScore) {
        bestScore = score
        best = name
      }
    }
    if (!best || bestScore < 5) break
    chosen.push(best)
  }
  return chosen
}
