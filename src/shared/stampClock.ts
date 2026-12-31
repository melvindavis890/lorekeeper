/**
 * Saves with no `stampClock` hold log times worked out with the clock offset of the day the log was read,
 * not the day the line was written. After a daylight-saving change every older line moved by an hour,
 * so a saved fight key stopped matching its fight. Log times now use the offset of their own day, and
 * this moves the saved ones to match, once.
 */
export const STAMP_CLOCK = 1

type Row = Record<string, unknown>
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []

/** Read `t` back as the wall clock it came from, then place that wall clock by its own day. */
export function restamp(t: number, savedOffset: number): number {
  const wall = new Date(t - savedOffset * 60_000)
  return new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds(), wall.getUTCMilliseconds()).getTime()
}

/** `savedOffset` is Date.getTimezoneOffset() on the day the file was last written. Edits `raw` in place. */
export function migrateStamps(raw: Row, savedOffset: number) {
  if (raw.stampClock === STAMP_CLOCK) return
  raw.stampClock = STAMP_CLOCK
  const time = (value: unknown) => typeof value === "number" && value > 0 && Number.isFinite(value) ? restamp(value, savedOffset) : value
  /** `1797760000000|a rat` */
  const key = (value: unknown) => typeof value === "string" ? value.replace(/^\d+(?=\|)/, (t) => String(time(Number(t)))) : value
  /** `started:faded:target` */
  const sample = (value: unknown) => typeof value === "string" ? value.replace(/^(\d+):(\d+)(?=:)/, (_all, a: string, b: string) => `${time(Number(a))}:${time(Number(b))}`) : value
  const fix = (target: Row, field: string, change: (value: unknown) => unknown) => {
    if (field in target) target[field] = change(target[field])
  }
  for (const owner of [raw, ...Object.values(row(raw.characters)).map(row)]) {
    const edits = row(owner.fightEdits)
    if (Array.isArray(edits.hidden)) edits.hidden = edits.hidden.map(key)
    if (Array.isArray(edits.old)) edits.old = edits.old.map(key)
    for (const group of list(edits.merged).map(row)) if (Array.isArray(group.keys)) group.keys = group.keys.map(key)
    for (const learned of list(owner.observed).map(row)) if (Array.isArray(learned.ids)) learned.ids = learned.ids.map(sample)
    const spawns = row(owner.spawnTimers)
    if (Array.isArray(spawns.cleared)) spawns.cleared = spawns.cleared.map(key)
    for (const timer of list(spawns.timers).map(row)) {
      fix(timer, "id", key)
      fix(timer, "diedAt", time)
    }
    const crawl = row(spawns.crawl)
    fix(row(crawl.hold), "startT", time)
    fix(crawl, "countedThrough", time)
    fix(crawl, "suppressAt", time)
    if (crawl.raid) {
      fix(row(crawl.raid), "startT", time)
      fix(row(crawl.raid), "activatedAt", time)
    }
    if (crawl.pending) fix(row(crawl.pending), "t", time)
    if (crawl.invite) fix(row(crawl.invite), "t", time)
    for (const window of list(crawl.windows).map(row)) {
      fix(window, "start", time)
      fix(window, "end", time)
    }
    for (const window of list(crawl.raidWindows).map(row)) {
      fix(window, "start", time)
      fix(window, "end", time)
    }
    for (const record of list(crawl.records).map(row)) {
      fix(record, "start", time)
      fix(record, "end", time)
      if (typeof record.id === "string") record.id = key(record.id)
    }
  }
  for (const mob of Object.values(row(row(raw.spawnBook).gaps)).map(row)) for (const gap of list(mob.gaps).map(row)) fix(gap, "t", time)
}
