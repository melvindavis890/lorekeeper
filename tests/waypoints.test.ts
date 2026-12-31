import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import type { EpicGuide } from "../src/shared/epics"
import { splitWaypoints, waypointCommand } from "../src/shared/waypoints"

const guides = JSON.parse(readFileSync(path.join(__dirname, "..", "data", "epics.json"), "utf8")) as EpicGuide[]
const commands = (text: string) => splitWaypoints(text).flatMap((part) => part.command ?? [])

describe("waypoint command", () => {
  // These match commandFor() in eqlwiki.com's skins.EQLImmersive.waypoints module.
  it.each([
    ["(3303, 2057, -155)", "/way 3303, 2057, -155"],
    ["(-1153,-1946)", "/way -1153, -1946"],
    ["( +967.70 , -665.27 )", "/way +967.70, -665.27"],
    ["\u2212304, \u22121083", "/way -304, -1083"]
  ])("writes %s as the wiki does", (shown, command) => {
    expect(waypointCommand(shown)).toBe(command)
  })
})

describe("waypoint parser", () => {
  it("keeps the words around a location unchanged", () => {
    expect(splitWaypoints("Scout Vyrak (248, 4204, 32) is up")).toEqual([
      { text: "Scout Vyrak ", command: null },
      { text: "(248, 4204, 32)", command: "/way 248, 4204, 32" },
      { text: " is up", command: null }
    ])
  })

  it.each([
    ["Kaiaren (lake hut, Loc 305, 2470) hands it back", ["/way 305, 2470"]],
    ["Give Sionae (-2300, -930 in East Karana) the amulet", ["/way -2300, -930"]],
    ["Joshua in West Freeport at -245, -710 in the bakery", ["/way -245, -710"]],
    ["ground spawn at -60, +325, 56).", ["/way -60, +325, 56"]],
    ["Give Treanik Ireblade ((-1600, 200) the note", ["/way -1600, 200"]],
    ["-3654, 2324, 40", ["/way -3654, 2324, 40"]],
    ["Rykas (+967.70, -665.27).", ["/way +967.70, -665.27"]],
    ["He is at \u2212304, \u22121083.", ["/way -304, -1083"]],
    ["from (1, 2) to (3, 4)", ["/way 1, 2", "/way 3, 4"]]
  ])("finds the location in %j", (text, found) => {
    expect(commands(text)).toEqual(found)
  })

  it.each([
    "",
    "Give 1,000 platinum",
    "a bounty (1,234)",
    "Obtain 3, 4 or 5 pelts",
    "up at 9, 10 and 11",
    "Tell the woman at -245,…",
    "(p305, p2470 in an empty hut)",
    "at -1, -2, -3, -4",
    "(-3654,\n2324)",
    "(-3654,\r\n2324)",
    "Loc -3654\r\n, 2324",
    "Kill [51]Nezekezena or [47]Phurzikon"
  ])("leaves %j as plain text", (text) => {
    expect(commands(text)).toEqual([])
    expect(splitWaypoints(text).map((part) => part.text).join("")).toBe(text)
  })

  it("reads LF and CRLF text the same way", () => {
    const lf = "Go here:\n-3654, 2324, 40\nLoc 305, 2470\nbags: 5,\n6"
    const crlf = lf.replace(/\n/g, "\r\n")
    expect(commands(lf)).toEqual(["/way -3654, 2324, 40", "/way 305, 2470"])
    expect(commands(crlf)).toEqual(commands(lf))
    expect(splitWaypoints(crlf).map((part) => part.text).join("")).toBe(crlf)
  })

  it.each([
    ["Beastlord", 6, ["/way 248, 4204, 32", "/way -568, 4053, -53"]],
    ["Beastlord", 18, ["/way -1153, -1946"]],
    ["Berserker", 9, ["/way -1600, 200", "/way -550, -1500"]],
    ["Druid", 1, ["/way -2300, -930", "/way -3650, 300", "/way -3800, -2860", "/way -700, -1450"]],
    ["Paladin", 7, ["/way -190, -725"]],
    ["Rogue", 1, ["/way +380, -210"]],
    ["Rogue", 3, ["/way -60, +325, 56"]]
  ])("copies the exact commands for %s step %i", (name, n, expected) => {
    const step = guides.find((guide) => guide.class === name)?.steps.find((row) => row.n === n)
    expect((step?.bullets || []).flatMap(commands)).toEqual(expected)
  })

  it("covers every bundled epic step that has coordinates", () => {
    let steps = 0
    let buttons = 0
    for (const guide of guides) {
      for (const step of guide.steps) {
        const texts = [step.title, step.instructions, ...(step.bullets || [])]
        const found = texts.flatMap(commands)
        // The scraper listed these separately, so it is an independent check on the parser.
        const hinted = Boolean(step.location_hint)
        expect(found.length > 0, `${guide.class} ${step.n}`).toBe(hinted)
        if (found.length) steps++
        buttons += found.length
        for (const command of found) expect(command).toMatch(/^\/way [+-]?\d+(\.\d+)?(, [+-]?\d+(\.\d+)?){1,2}$/)
      }
    }
    expect([steps, buttons]).toEqual([29, 42])
  })
})
