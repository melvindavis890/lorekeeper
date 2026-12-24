import { describe, expect, it } from "vitest"
import { KEPT_SCROLLERS, mainScrollAfter, refocus, rememberScroll, restoreScroll, revealTop, scrollKeptFor, selectionBlocksSnapshot } from "../src/renderer/renderHold"

type Box = { scrollTop: number; scrollLeft: number }

function fakeRoot(boxes: Record<string, Box[]>) {
  return { querySelectorAll: (selector: string) => boxes[selector] ?? [] }
}

describe("scroll kept across a live redraw", () => {
  it("keeps the open character list where the user scrolled it", () => {
    const before = fakeRoot({ ".switcher-menu": [{ scrollTop: 394, scrollLeft: 0 }] })
    const marks = rememberScroll(before)
    const rebuilt = { scrollTop: 0, scrollLeft: 0 }
    restoreScroll(fakeRoot({ ".switcher-menu": [rebuilt] }), marks)
    expect(rebuilt.scrollTop).toBe(394)
  })

  it("keeps each wide table's sideways scroll by position", () => {
    const marks = rememberScroll(
      fakeRoot({ ".table-scroll": [{ scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 120 }] })
    )
    const tables = [{ scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 0 }]
    restoreScroll(fakeRoot({ ".table-scroll": tables }), marks)
    expect(tables.map((t) => t.scrollLeft)).toEqual([0, 120])
  })

  it("skips boxes that are gone after the redraw", () => {
    const marks = rememberScroll(fakeRoot({ ".table-scroll": [{ scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 80 }] }))
    expect(() => restoreScroll(fakeRoot({ ".table-scroll": [{ scrollTop: 0, scrollLeft: 0 }] }), marks)).not.toThrow()
  })

  it("drops offsets on a section change", () => {
    const marks = [{ selector: ".table-scroll", index: 0, top: 0, left: 60 }]
    expect(scrollKeptFor(marks, true)).toEqual(marks)
    expect(scrollKeptFor(marks, false)).toEqual([])
  })

  it("leaves the sidebar list to the page, which never rebuilds it (see sidebar-scroll.test.ts)", () => {
    expect(KEPT_SCROLLERS).not.toContain(".side-nav")
  })

  it("gives focus back without scrolling to the control", () => {
    const calls: unknown[] = []
    refocus({ focus: (options) => calls.push(options) })
    expect(calls).toEqual([{ preventScroll: true }])
  })

  it("reveals an item with the smallest scroll", () => {
    const box = { top: 100, bottom: 300 }
    expect(revealTop(50, box, { top: 120, bottom: 160 })).toBe(50)
    expect(revealTop(50, box, { top: 80, bottom: 120 })).toBe(30)
    expect(revealTop(50, box, { top: 290, bottom: 330 })).toBe(80)
  })
})

describe("main pane and selection across redraws", () => {
  it("keeps the main pane offset while the same section stays open", () => {
    expect(mainScrollAfter(563, true)).toBe(563)
  })

  it("opens a different section at the top", () => {
    expect(mainScrollAfter(8950, false)).toBe(0)
  })

  it("holds a live redraw while app text is highlighted", () => {
    expect(selectionBlocksSnapshot({ collapsed: false, inApp: true })).toBe(true)
  })

  it("does not hold for a bare caret, an empty selection, or a highlight outside the app", () => {
    expect(selectionBlocksSnapshot(null)).toBe(false)
    expect(selectionBlocksSnapshot({ collapsed: true, inApp: true })).toBe(false)
    expect(selectionBlocksSnapshot({ collapsed: false, inApp: false })).toBe(false)
  })
})
