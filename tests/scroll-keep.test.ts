import { describe, expect, it } from "vitest"
import { KEPT_SCROLLERS, mainScrollAfter, rememberScroll, restoreScroll, scrollKeptFor, selectionBlocksSnapshot } from "../src/renderer/renderHold"

type Box = { scrollTop: number; scrollLeft: number }

function fakeRoot(boxes: Record<string, Box[]>) {
  return { querySelectorAll: (selector: string) => boxes[selector] ?? [] }
}

describe("scroll kept across a live redraw", () => {
  it("keeps the sidebar section list where the user scrolled it", () => {
    const before = fakeRoot({ ".side-nav": [{ scrollTop: 394, scrollLeft: 0 }] })
    const marks = rememberScroll(before)
    const rebuilt = { scrollTop: 0, scrollLeft: 0 }
    restoreScroll(fakeRoot({ ".side-nav": [rebuilt] }), marks)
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

  it("drops table offsets on a section change but keeps the sidebar", () => {
    const marks = [
      { selector: ".side-nav", index: 0, top: 200, left: 0 },
      { selector: ".table-scroll", index: 0, top: 0, left: 60 }
    ]
    expect(scrollKeptFor(marks, true)).toHaveLength(2)
    expect(scrollKeptFor(marks, false).map((m) => m.selector)).toEqual([".side-nav"])
  })

  it("watches the sidebar list", () => {
    expect(KEPT_SCROLLERS).toContain(".side-nav")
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
