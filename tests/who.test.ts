import { describe, expect, it } from "vitest"
import { detectClasses, resolveClasses } from "../src/shared/classes"
import { Session } from "../src/shared/fold"
import { parseLine, parseWhoBody } from "../src/shared/parse"

function line(body: string, stamp = "Mon Dec 14 22:01:17 2026"): string {
  return `[${stamp}] ${body}`
}

describe("/who rows", () => {
  it("reads a three-class self row, including the zone", () => {
    const who = parseWhoBody("[55 SHD/MNK/SHM] Kodopodo (Iksar)  ZONE: Cabilis (cabeast)")
    expect(who).toMatchObject({
      level: 55,
      classes: ["SHD", "MNK", "SHM"],
      name: "Kodopodo",
      race: "Iksar",
      zone: "Cabilis",
      shortName: "cabeast",
      anonymous: false
    })
  })

  it("reads one class and two classes", () => {
    expect(parseWhoBody("[44 SHM] Rahh (Barbarian)")).toMatchObject({ level: 44, classes: ["SHM"], name: "Rahh" })
    expect(parseWhoBody("[44 SHM/NEC] Rahh (Barbarian) ZONE: Freeport (freportw)")).toMatchObject({
      classes: ["SHM", "NEC"],
      zone: "Freeport",
      shortName: "freportw"
    })
  })

  it("tolerates AFK, RIP, and a role tag", () => {
    const who = parseWhoBody("AFK * RIP * [44 SHM] Rahh (Iksar) <Leader> ZONE: Cabilis (cabeast)")
    expect(who).toMatchObject({ name: "Rahh", classes: ["SHM"], level: 44, zone: "Cabilis" })
  })

  it("ignores other players and keeps the latest self row", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      parseLine(line("[55 SHD/MNK/SHM] Kodopodo (Iksar) ZONE: Cabilis (cabeast)"))!,
      parseLine(line("[40 SHM] Rahh (Barbarian) ZONE: North Ro (nro)"))!,
      parseLine(line("[44 SHM/NEC/RNG] Rahh (Barbarian) ZONE: Freeport (freportw)", "Mon Dec 14 22:05:00 2026"))!
    ])
    expect(session.whoClasses).toEqual(["SHM", "NEC", "RNG"])
    expect(session.level).toBe(44)
    expect(session.race).toBe("Barbarian")
    expect(session.zone?.raw).toMatch(/Freeport/)
  })

  it("does not let an anonymous row wipe a known /who", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      parseLine(line("[44 SHM/NEC] Rahh (Barbarian)"))!,
      parseLine(line("[ANONYMOUS] Rahh (Unknown)"))!
    ])
    expect(session.whoClasses).toEqual(["SHM", "NEC"])
    expect(session.level).toBe(44)
  })

  it("keeps an unknown class code and lets a manual choice win", () => {
    expect(detectClasses(new Map(), [], ["XYZ"])).toEqual(["XYZ"])
    expect(resolveClasses({
      source: "manual",
      manual: ["Warrior", "Cleric", "Paladin"],
      who: ["SHM", "NEC", "RNG"],
      owners: new Map(),
      evidence: []
    })).toEqual(["Warrior", "Cleric", "Paladin"])
  })
})
