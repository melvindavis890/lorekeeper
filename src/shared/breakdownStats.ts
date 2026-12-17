import { formatNumber } from "./text"

function trimPct(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** Misses divided by hits plus misses. A dash means the ability was never swung. */
export function missPct(hits: number, misses: number): string {
  const attempts = hits + misses
  if (attempts <= 0) return "—"
  return `${trimPct((misses / attempts) * 100)}%`
}

/** Resists divided by hits plus resists. A dash means the spell never left a hit or a resist. */
export function resistPct(hits: number, resists: number): string {
  const attempts = hits + resists
  if (attempts <= 0) return "—"
  return `${trimPct((resists / attempts) * 100)}%`
}

export function hitRange(min: number, max: number, hits: number): string {
  if (hits <= 0) return "—"
  return `${formatNumber(min)}–${formatNumber(max)}`
}
