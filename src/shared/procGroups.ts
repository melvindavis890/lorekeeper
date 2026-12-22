import type { ProcRow } from "./fold"

export interface ProcGroup {
  /** Stable across redraws, for remembering which rows are open. */
  key: string
  owner: string
  ownerKind: "you" | "pet"
  rows: ProcRow[]
  count: number
  damage: number
  healing: number
  resists: number
}

/** Your procs first, then each pet's, the pet with the most proc output first. */
export function groupProcsByOwner(rows: readonly ProcRow[]): ProcGroup[] {
  const groups = new Map<string, ProcGroup>()
  for (const row of rows) {
    const key = row.ownerKind === "you" ? "you" : `pet:${row.owner.toLowerCase()}`
    let group = groups.get(key)
    if (!group) {
      group = { key, owner: row.owner, ownerKind: row.ownerKind, rows: [], count: 0, damage: 0, healing: 0, resists: 0 }
      groups.set(key, group)
    }
    group.rows.push(row)
    // Lines with no number never count as fires, so those rows keep their line count.
    group.count += row.fires || row.count
    group.damage += row.damage
    group.healing += row.healing
    group.resists += row.resists
  }
  const list = [...groups.values()]
  for (const group of list) group.rows.sort(byOutput)
  return list.sort((a, b) => {
    if (a.ownerKind !== b.ownerKind) return a.ownerKind === "you" ? -1 : 1
    return b.damage + b.healing - (a.damage + a.healing) || b.count - a.count || a.owner.localeCompare(b.owner)
  })
}

function byOutput(a: ProcRow, b: ProcRow): number {
  return b.damage + b.healing - (a.damage + a.healing) || b.count - a.count || a.name.localeCompare(b.name)
}

/** Average of the hits that landed. Resists and lines with no number are left out. */
export function procAverage(row: Pick<ProcRow, "damage" | "healing" | "hits">): number {
  return row.hits > 0 ? (row.damage + row.healing) / row.hits : 0
}

export function timesText(count: number): string {
  return count === 1 ? "1 time" : `${count.toLocaleString("en-US")} times`
}
