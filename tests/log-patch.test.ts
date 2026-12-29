import { describe, expect, it } from "vitest"
import { Session, type Detail } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"
import { decodeSnapshotWire, isSnapshotWire, SnapshotFeed, type DetailNeed, type WireHold } from "../src/shared/snapshotWire"
import type { Snapshot } from "../src/shared/view"

const t0 = new Date(2027, 0, 2, 10).getTime()
const months = ["Jan"]
const stamp = (sec: number) => {
  const at = new Date(t0 + sec * 1000)
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Sat ${months[at.getMonth()]} ${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())} 2027]`
}

/** A main process and a window joined by structured clone, as IPC does. */
class Rig {
  session = new Session("Mira", [])
  feed = new SnapshotFeed()
  hold: Partial<WireHold> = {}
  need: DetailNeed = "zone"
  lost = 0
  shown: Snapshot | null = null
  private sec = 0
  source = { catalogStamp: "a", tellsRevision: "t", lootRevision: "l", takeFullMain: () => false }

  play(...bodies: string[]) {
    for (const body of bodies) {
      const ev = parseLine(`${stamp(this.sec++)} ${body}`)
      if (ev) this.session.apply(ev)
    }
  }

  snap(): Snapshot {
    const lines = (detail: Detail) => detail
    return { logs: [], tells: { messages: [] }, loot: [], zoneDetail: lines(this.session.detail("zone")), meter: lines(this.session.detail(this.session.openFightId() ?? "session")) } as unknown as Snapshot
  }

  tick(force = false) {
    const snap = this.snap()
    const sent = structuredClone(this.feed.next(snap, this.source, this.need, force))
    const got = decodeSnapshotWire(sent, this.hold)
    this.hold = got.hold
    this.shown = got.snap
    if (got.lost) this.lost++
    return { snap, sent, patch: isSnapshotWire(sent) ? sent.patch : undefined }
  }

  same(snap: Snapshot) {
    const which = this.need === "zone" ? "zoneDetail" : "meter"
    expect(this.shown?.[which].lines).toEqual(snap[which].lines)
    expect(this.shown?.[which].marks).toEqual(snap[which].marks)
  }
}

const hit = (n: number) => `You slash a rat for ${n} points of damage.`

describe("the combat log on Breakdown", () => {
  it("sends each row once and keeps the window exact while the log is trimmed", () => {
    const rig = new Rig()
    rig.play("You have entered East Commonlands.", ...Array.from({ length: 19_990 }, (_, i) => hit(i + 1)))
    rig.same(rig.tick().snap)
    let trimmed = 0
    for (let round = 0; round < 60; round++) {
      const size = round % 9
      rig.play(...Array.from({ length: size }, (_, i) => hit(i + 1)))
      const { snap, patch } = rig.tick()
      expect(patch?.lines.add).toHaveLength(size)
      trimmed += patch?.lines.drop ?? 0
      rig.same(snap)
    }
    rig.play(...Array.from({ length: 100 }, (_, i) => hit(i + 1)))
    const { snap, patch } = rig.tick()
    trimmed += patch?.lines.drop ?? 0
    rig.same(snap)
    expect(trimmed).toBeGreaterThan(200)
    expect(rig.lost).toBe(0)
  })

  it("stays exact across fights, zones, commands, and tab changes", () => {
    const rig = new Rig()
    rig.play("You have entered East Commonlands.")
    rig.tick()
    const needs: DetailNeed[] = ["zone", "fight", null, "zone", null, "fight"]
    for (let round = 0; round < 60; round++) {
      rig.need = needs[(round * 7 + Math.floor(round / 5)) % needs.length]
      if (round % 11 === 4) rig.play("You have slain a rat!")
      if (round % 17 === 9) rig.play("You have entered West Karana.")
      if (round % 3) rig.play(hit(round + 1), "a rat bites YOU for 3 points of damage.")
      const { snap } = rig.tick(round % 13 === 6)
      if (rig.need) rig.same(snap)
    }
    expect(rig.lost).toBe(0)
  })

  it("sends a command's snapshot without the log it already sent", () => {
    const rig = new Rig()
    rig.play("You have entered East Commonlands.", ...Array.from({ length: 5000 }, (_, i) => hit(i + 1)))
    rig.tick()
    const { snap, sent } = rig.tick(true)
    if (!isSnapshotWire(sent)) throw new Error("expected a wire")
    expect(sent.commanded).toBe(true)
    expect(JSON.stringify(sent).length).toBeLessThan(20_000)
    rig.same(snap)
  })

  it("asks again when the window missed a message, and starts over after a reload", () => {
    const rig = new Rig()
    rig.play("You have entered East Commonlands.", hit(1), hit(2))
    rig.tick()
    rig.play(hit(3))
    rig.feed.next(rig.snap(), rig.source, rig.need)
    rig.play(hit(4))
    rig.tick()
    expect(rig.lost).toBe(1)
    rig.feed.reset()
    rig.hold = {}
    const { snap, sent } = rig.tick(true)
    expect(isSnapshotWire(sent)).toBe(false)
    rig.same(snap)
  })
})
