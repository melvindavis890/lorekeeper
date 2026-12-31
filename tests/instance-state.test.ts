import { describe, expect, it } from "vitest"
import { emptyMachineState, nextInstanceState, raidMuted, type InstanceEvent, type MachineState } from "../src/shared/instanceState"
import { describeZone } from "../src/shared/zones"

function run(events: InstanceEvent[], start: MachineState = emptyMachineState()) {
  let state = start
  for (const event of events) state = nextInstanceState(state, event).state
  return state
}

const zone = (t: number, name: string): InstanceEvent => ({ kind: "zone", t, zone: describeZone(name) })

describe("instance state machine", () => {
  it.each([
    {
      name: "numbered create and no-suffix zone-in starts a crawl",
      events: [
        { kind: "create", t: 1, zone: "Kaesora", id: 12 },
        zone(2, "Kaesora 4 (Refined)")
      ] as InstanceEvent[],
      crawl: true,
      raid: false
    },
    {
      name: "Solo zone-in is Normal",
      events: [
        { kind: "create", t: 1, zone: "Kaesora", id: 12 },
        zone(2, "Kaesora - Solo 4 (Refined)")
      ] as InstanceEvent[],
      crawl: false,
      raid: false
    },
    {
      name: "raid create, add, and Solo zone-in mutes",
      events: [
        { kind: "create", t: 1, zone: "Veeshan's Peak", id: null },
        { kind: "add", t: 2, zone: "Veeshan's Peak", suffix: null },
        zone(3, "Veeshan's Peak - Solo 2 (Adaptive)")
      ] as InstanceEvent[],
      crawl: false,
      raid: true
    },
    {
      name: "bare raid zone-in binds only after the raid message",
      events: [
        { kind: "create", t: 1, zone: "Veeshan's Peak", id: null },
        zone(2, "Veeshan's Peak"),
        { kind: "raid-message", t: 3 }
      ] as InstanceEvent[],
      crawl: false,
      raid: true
    },
    {
      name: "Solo removal does not end a no-suffix crawl",
      events: [
        { kind: "create", t: 1, zone: "Kaesora", id: 12 },
        zone(2, "Kaesora 4 (Refined)"),
        { kind: "remove", t: 3, zone: "Kaesora", suffix: "solo" }
      ] as InstanceEvent[],
      crawl: true,
      raid: false
    },
    {
      name: "a later Group zone-in clears a stale raid hold",
      events: [
        { kind: "create", t: 1, zone: "Kaesora", id: null },
        zone(2, "Kaesora - Solo"),
        zone(3, "Cabilis"),
        { kind: "add", t: 4, zone: "Kaesora", suffix: "group" },
        zone(5, "Kaesora - Group 2 (Adaptive)")
      ] as InstanceEvent[],
      crawl: false,
      raid: false
    }
  ])("$name", ({ events, crawl, raid }) => {
    const state = run(events)
    expect(state.crawlOn).toBe(crawl)
    expect(raidMuted(state)).toBe(raid)
  })

  it("keeps a manual armed crawl when a no-suffix removal arrives before the bind", () => {
    let state = nextInstanceState(emptyMachineState(), { kind: "manual", t: 1, on: true, now: 1 }).state
    state = { ...state, crawlZone: "Kaesora" }
    state = nextInstanceState(state, { kind: "remove", t: 2, zone: "Kaesora", suffix: null }).state
    expect(state.crawlOn).toBe(true)
    expect(state.crawlArmed).toBe(true)
  })
})
