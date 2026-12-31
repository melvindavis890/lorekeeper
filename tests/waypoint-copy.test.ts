// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { copyButton, waypointText } from "../src/renderer/clipboard"

let written: string[] = []
const clipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
// The last copied id outlives a test, so each test draws its own.
let key = 0
const page = () => document.getElementById("app") as HTMLElement
const draw = () => {
  const line = document.createElement("li")
  line.append(waypointText("Give Sionae (-2300, -930 in East Karana) and Vyrak (248,4204,32) it", `step-${key}`))
  page().replaceChildren(line)
  return line
}
const chips = () => [...document.querySelectorAll<HTMLButtonElement>("button.waypoint")]
const said = () => chips().map((chip) => chip.querySelector(".waypoint-said")?.textContent)
const announced = () => document.getElementById("copy-status")?.textContent
const manual = () => [...document.querySelectorAll(".waypoint-manual")].map((node) => node.textContent)
const refuse = () => clipboard(async () => { throw new Error("denied") })
const oldCopy = (run: () => boolean) => Object.defineProperty(document, "execCommand", { configurable: true, value: run })
/** Chromium's select() moves focus and the selection into the box. jsdom's does not. */
const takeFocus = () => {
  const box = document.querySelector("textarea") as HTMLTextAreaElement
  box.focus()
  getSelection()?.removeAllRanges()
  return box.value
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  key++
  document.body.innerHTML = '<div id="app"></div>'
  written = []
  clipboard(async (text) => { written.push(text) })
})

afterEach(async () => {
  await vi.advanceTimersByTimeAsync(60_000)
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

  it("moves the confirmation at once when a second location is copied", async () => {
    draw()
    chips()[0].click()
    await vi.advanceTimersByTimeAsync(500)
    chips()[1].click()
    await settle()
    expect(said()).toEqual(["", "Copied"])
    await vi.advanceTimersByTimeAsync(1500)
    expect(said()).toEqual(["", "Copied"])
    await vi.advanceTimersByTimeAsync(500)
    expect(said()).toEqual(["", ""])
  })

  it("announces the result in one live region outside the buttons", async () => {
    draw()
    const region = document.getElementById("copy-status") as HTMLElement
    expect(region.getAttribute("aria-live")).toBe("polite")
    expect(region.closest("button, #app")).toBeNull()
    expect(document.querySelectorAll("[aria-live], [role=status]")).toHaveLength(1)
    chips()[1].click()
    await settle()
    expect(announced()).toBe("Copied /way 248, 4204, 32")
    await vi.advanceTimersByTimeAsync(2000)
    expect(announced()).toBe("")
  })

  it.each([
    ["is missing", () => Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined })],
    ["refuses", refuse]
  ])("uses the old copy command when the clipboard API %s, and gives focus back", async (_why, block) => {
    block()
    let text = ""
    oldCopy(() => {
      text = takeFocus()
      return true
    })
    draw()
    chips()[1].focus()
    chips()[1].click()
    await settle()
    expect(text).toBe("/way 248, 4204, 32")
    expect(said()).toEqual(["", "Copied"])
    expect(document.querySelector("textarea")).toBeNull()
    expect(document.activeElement).toBe(chips()[1])
  })

  it("gives highlighted text back after the old copy command", async () => {
    refuse()
    oldCopy(() => Boolean(takeFocus()))
    const line = draw()
    const range = document.createRange()
    range.setStart(line.firstChild as Node, 0)
    range.setEnd(line.firstChild as Node, 4)
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
    chips()[0].click()
    await settle()
    expect(getSelection()?.toString()).toBe("Give")
  })

  it.each([
    ["returns false", () => false],
    ["throws", () => { throw new Error("blocked") }]
  ])("shows the command to copy by hand when the old copy command %s", async (_how, run) => {
    refuse()
    oldCopy(run)
    draw()
    chips()[0].click()
    await settle()
    expect(said()).toEqual(["Copy failed", ""])
    expect(manual()).toEqual(["/way -2300, -930"])
    expect(document.querySelector("button .waypoint-manual")).toBeNull()
    expect(announced()).toBe("Copy failed. Copy this by hand: /way -2300, -930")
    expect(document.querySelector("textarea")).toBeNull()
    await vi.advanceTimersByTimeAsync(10_000)
    draw()
    expect(manual()).toEqual(["/way -2300, -930"])
    await vi.advanceTimersByTimeAsync(11_000)
    expect([said(), manual()]).toEqual([["", ""], []])
  })

  it("keeps the command on screen while it is highlighted", async () => {
    refuse()
    oldCopy(() => false)
    draw()
    chips()[0].click()
    await settle()
    getSelection()?.selectAllChildren(document.querySelector(".waypoint-manual") as Node)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(manual()).toEqual(["/way -2300, -930"])
    getSelection()?.removeAllRanges()
    await vi.advanceTimersByTimeAsync(21_000)
    expect(manual()).toEqual([])
  })

  it("reports a failure instead of rejecting when the text cannot be made", async () => {
    const button = copyButton(`broken-${key}`, "Copy for Discord", () => { throw new Error("no parse") })
    page().replaceChildren(button)
    button.click()
    await settle()
    expect(button.textContent).toBe("Copy failed")
  })

  it("still copies and resets the plain copy button", async () => {
    const button = copyButton(`plain-${key}`, "Copy for Discord", () => "Mira: 40 dps")
    page().replaceChildren(button)
    button.click()
    await settle()
    expect([written, button.textContent]).toEqual([["Mira: 40 dps"], "Copied"])
    await vi.advanceTimersByTimeAsync(2000)
    expect(button.textContent).toBe("Copy for Discord")
  })
})
