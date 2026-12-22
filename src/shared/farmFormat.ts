/** "1h 05m", "12m", "45s". */
export function formatActive(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`
}

/** A per-hour rate. A dash until there is enough active time to say. */
export function formatRate(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value >= 100) return Math.round(value).toLocaleString("en-US")
  return value.toFixed(digits)
}

export function formatPerKill(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value >= 10 ? value.toFixed(1) : value.toFixed(2)
}

/** Copper as platinum with two places: 1550 → "1.55". */
export function formatPlatinum(copper: number): string {
  return (copper / 1000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
