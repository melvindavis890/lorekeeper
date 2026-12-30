import { describe, expect, it } from "vitest"
import { allowedTextUrl, getText } from "../src/main/net"

describe("text fetches", () => {
  it("allows the wiki and the official site, and nothing else", () => {
    expect(allowedTextUrl("https://eqlwiki.com/Patch_Notes")).toBe(true)
    expect(allowedTextUrl("https://www.everquestlegends.com/patch-notes")).toBe(true)
    expect(allowedTextUrl("https://everquestlegends.com/patch-notes")).toBe(true)
    expect(allowedTextUrl("https://evil.example/steal")).toBe(false)
    expect(allowedTextUrl("http://eqlwiki.com/Patch_Notes")).toBe(false)
  })

  it("refuses a text fetch whose URL is not on the allowlist", async () => {
    await expect(getText("https://evil.example/page")).rejects.toThrow(/not allowed/)
  })
})
