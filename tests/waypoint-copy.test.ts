// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { waypointText } from "../src/renderer/clipboard"

let written: string[] = []
const clipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
// The last copied id outlives a test, so each test draws its own.
let key = 0
const draw = () => {
  const line = document.createElement("li")
  line.append(waypointText("Give Sionae (-2300, -930 in East Karana) and Vyrak (248,4204,32) it", `step-${key}`))
  document.body.replaceChildren(line)
  return line
}
const chips = () => [...document.querySelectorAll<HTMLButtonElement>("button.waypoint")]
const said = () => chips().map((chip) => chip.querySelector(".waypoint-said")?.textContent)
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  key++
  written = []
  clipboard(async (text) => { written.push(text) })
})

afterEach(async () => {
  await vi.advanceTimersByTimeAsync(5000)
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe("clickable waypoints", () => {
  it("draws each location as a button and keeps the sentence around it", () => {
    const line = draw()
    expect(chips().map((chip) => chip.querySelector(".waypoint-value")?.textContent)).toEqual(["-2300, -930", "(248,4204,32)"])
    expect(chips()[0].getAttribute("aria-label")).toBe("Copy /way -2300, -930")
    expect(line.textContent).toBe("Give Sionae (-2300, -930 in East Karana) and Vyrak (248,4204,32) it")
  })

  it("copies the wiki's command on one click and confirms it only there", async () => {
    draw()
    chips()[1].click()
    await settle()
    expect(written).toEqual(["/way 248, 4204, 32"])
    expect(said()).toEqual(["", "Copied"])
    await vi.advanceTimersByTimeAsync(2000)
    expect(said()).toEqual(["", ""])
  })

  it("keeps the confirmation through a redraw, then clears it", async () => {
    draw()
    chips()[0].click()
    await settle()
    draw()
    expect(said()).toEqual(["Copied", ""])
    await vi.advanceTimersByTimeAsync(2000)
    expect(said()).toEqual(["", ""])
    expect(chips()[0].querySelector(".waypoint-value")?.textContent).toBe("-2300, -930")
  })

  it("clears the first confirmation when a second location is copied right after it", async () => {
    draw()
    chips()[0].click()
    await vi.advanceTimersByTimeAsync(500)
    chips()[1].click()
    await vi.advanceTimersByTimeAsync(5000)
    expect(said()).toEqual(["", ""])
  })

  it("says so and leaves no textarea when both clipboard paths refuse", async () => {
    clipboard(async () => { throw new Error("denied") })
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => { throw new Error("blocked") } })
    draw()
    chips()[0].click()
    await settle()
    expect(said()).toEqual(["Copy failed", ""])
    expect(document.querySelector("textarea")).toBeNull()
  })
})
