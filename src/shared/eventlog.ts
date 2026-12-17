import type { FightLine } from "./fold"

export type LineFilter = "all" | "you" | "pet" | "incoming"

export function filterFightLines(lines: FightLine[], who: LineFilter): FightLine[] {
  if (who === "all") return lines
  return lines.filter((line) => line.who === who)
}
