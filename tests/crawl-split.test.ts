import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseLine, parseLog } from "../src/shared/parse"
import { emptySpawnBook, respawnCatalog, SpawnTracker } from "../src/shared/spawns"
import { type ZoneHit } from "../src/shared/zones"

const DATA = path.join(__dirname, "..", "data")
const CATALOG = respawnCatalog(JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8")))

const stamp = (clock: string) => `[Thu Dec 24 ${clock} 2026]`
const line = (clock: string, body: string) => `${stamp(clock)} ${body}`
const at = (clock: string) => parseLine(`${stamp(clock)} You have entered Crushbone.`)!.t

function tracker(saved?: ReturnType<SpawnTracker["saved"]>) {
  return new SpawnTracker(CATALOG, emptySpawnBook(), saved)
}

function feed(spawn: SpawnTracker, rows: string[], live = true) {
  let zone: ZoneHit | null = spawn.zone
  for (const raw of rows) {
    const ev = parseLog(raw)[0]
    if (!ev) continue
    if (ev.kind === "zone") zone = ev.zone
    spawn.note(ev, { zone, credited: ev.kind === "death", character: "Tessa", live })
  }
  return spawn
}

function snap(spawn: SpawnTracker, clock: string) {
  const view = spawn.view(at(clock))
  return {
    on: view.crawl.on,
    muted: view.crawl.muted,
    pending: view.crawl.pending,
    raidMuted: view.crawl.raidMuted,
    raidInstance: view.crawl.raidInstance,
    records: view.crawl.records.map((row) => ({
      zone: row.zone,
      start: row.start,
      end: row.end,
      durationMs: row.durationMs,
      outcome: row.outcome,
      motes: row.motes,
      auto: row.auto,
      tier: row.tier,
      difficulty: row.difficulty
    })),
    timers: view.timers.map((row) => row.mob).sort()
  }
}

const sequences: { name: string; rows: string[]; clock: string }[] = [
  {
    name: "numbered create and no-suffix zone-in starts a crawl",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:01:00", "You have entered Kaesora 4 (Refined)."),
      line("18:01:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "Solo zone-in is Normal",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:01:00", "You have entered Kaesora - Solo 4 (Refined)."),
      line("18:01:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "raid create, add, and Solo zone-in mutes",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:02", "Tessa has been added to Veeshan's Peak."),
      line("18:01:00", "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
      line("18:01:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "bare raid zone-in binds only after the raid message",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:01:00", "You have entered Veeshan's Peak."),
      line("18:01:05", "You cannot leave this Raid instance while in combat."),
      line("18:01:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "Solo removal does not end a no-suffix crawl",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:01:00", "You have entered Kaesora 4 (Refined)."),
      line("18:01:20", "Tessa has been removed from Kaesora - Solo."),
      line("18:01:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "a later Group zone-in clears a stale raid hold",
    clock: "18:06:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:01:00", "You have entered Kaesora - Solo."),
      line("18:02:00", "You have entered Cabilis."),
      line("18:03:00", "Tessa has been added to Kaesora - Group."),
      line("18:04:00", "You have entered Kaesora - Group 2 (Adaptive)."),
      line("18:05:00", "You have slain Xalgoz!")
    ]
  },
  {
    name: "raid that ends without a removal",
    clock: "18:22:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:01:00", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:02:00", "You have slain Xalgoz!"),
      line("18:10:00", "You have entered Cabilis."),
      line("18:20:00", "Player Tessa creating instance Kaesora 44."),
      line("18:21:00", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:21:30", "You have slain Xalgoz!")
    ]
  },
  {
    name: "crawl finished across a history boundary",
    clock: "17:26:00",
    rows: [
      line("17:00:00", "Player Tessa creating instance Kaesora 11."),
      line("17:00:10", "You have entered Kaesora 4 (Refined)."),
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:25:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:26:00", "Tessa has been removed from Kaesora.")
    ]
  },
  {
    name: "a zone line after the crawl finishes",
    clock: "17:27:00",
    rows: [
      line("17:00:00", "Player Tessa creating instance Kaesora 11."),
      line("17:00:10", "You have entered Kaesora 4 (Refined)."),
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:25:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:26:00", "You have entered Cabilis.")
    ]
  },
  {
    name: "a crawl kill, a Solo removal, and the finish",
    clock: "18:12:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:01:00", "You have slain Xalgoz!"),
      line("18:02:00", "Tessa has been removed from Kaesora - Solo."),
      line("18:10:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:11:00", "You have entered Cabilis.")
    ]
  },
  {
    name: "two crawls in a row in the same zone",
    clock: "18:50:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:20:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:20:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("18:21:00", "You have entered Cabilis."),
      line("18:30:00", "Player Tessa creating instance Kaesora 22."),
      line("18:30:10", "You have entered Kaesora 4 (Refined)."),
      line("18:45:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:45:00", "You looted 3 Mote of Major Potential from Reward Chest and stored it in your currency")
    ]
  },
  {
    name: "a create from inside another tiered instance",
    clock: "18:02:00",
    rows: [
      line("18:00:00", "You have entered Karnor's Castle - Solo 2 (Adaptive)."),
      line("18:00:10", "Player Tessa creating instance Kaesora 12."),
      line("18:01:00", "You have entered Kaesora 4 (Refined)."),
      line("18:01:30", "You have completed the Dungeon Crawl and earned reward loot!")
    ]
  },
  {
    name: "an unfinished crawl, then a join and finish in the same zone",
    clock: "18:55:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:10:00", "You have entered Cabilis."),
      line("18:40:00", "Tessa has been added to Kaesora."),
      line("18:40:10", "You have entered Kaesora 4 (Refined)."),
      line("18:50:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ]
  },
  {
    name: "a crawl finished more than three hours after the zone-in",
    clock: "21:32:00",
    rows: [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("21:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("21:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("21:31:00", "Tessa has been removed from Kaesora.")
    ]
  }
]

describe("history and restart splits", () => {
  it.each(sequences)("$name matches a single read at every split", ({ rows, clock }) => {
    const once = snap(feed(tracker(), rows), clock)
    for (let cut = 0; cut <= rows.length; cut++) {
      const older = feed(tracker(), rows.slice(0, cut), false)
      const live = feed(tracker(), rows.slice(cut))
      live.absorb(older)
      expect(snap(live, clock), `absorb split ${cut}`).toEqual(once)

      const saved = feed(tracker(), rows.slice(0, cut)).saved()
      const again = tracker(saved)
      feed(again, rows)
      expect(snap(again, clock), `restart split ${cut}`).toEqual(once)
    }
  })
})
