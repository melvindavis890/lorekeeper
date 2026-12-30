// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { openAlertMenu } from "../src/renderer/vlist"

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe("event-log alert menu", () => {
  it("drops the previous closer when the menu is opened again", async () => {
    vi.useFakeTimers()
    const first = vi.fn()
    const second = vi.fn()
    openAlertMenu(10, 10, first)
    openAlertMenu(20, 20, second)
    await vi.runAllTimersAsync()
    expect(document.querySelectorAll(".menu")).toHaveLength(1)
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    expect(document.querySelector(".menu")).toBeNull()
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    expect(first).not.toHaveBeenCalled()
    expect(second).not.toHaveBeenCalled()
  })
})
