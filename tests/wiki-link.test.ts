// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import type { Command } from "../src/shared/view"
import { allowedWikiUrl, wikiLink } from "../src/renderer/wikiLink"

describe("wiki links", () => {
  it("opens an eqlwiki page through the app instead of a blocked new window", () => {
    const sent: Command[] = []
    const node = wikiLink("Blue Orc Helm", "https://eqlwiki.com/Blue_Orc_Helm", (cmd) => sent.push(cmd))
    expect(node.tagName).toBe("A")
    expect(node.getAttribute("target")).toBeNull()
    node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    expect(sent).toEqual([{ type: "open-external", url: "https://eqlwiki.com/Blue_Orc_Helm" }])
  })

  it("does not turn a javascript or foreign URL into a link", () => {
    expect(allowedWikiUrl("javascript:alert(1)")).toBe(false)
    expect(allowedWikiUrl("https://example.com/Blue_Orc_Helm")).toBe(false)
    const sent: Command[] = []
    const node = wikiLink("Blue Orc Helm", "javascript:alert(1)", (cmd) => sent.push(cmd))
    expect(node.tagName).toBe("B")
    node.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    expect(sent).toEqual([])
  })
})
