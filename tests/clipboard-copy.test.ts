// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { copyButton } from "../src/renderer/clipboard"

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe("copy button", () => {
  it("reports failure when both clipboard paths refuse", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("denied") } }
    })
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: () => {
        throw new Error("copy blocked")
      }
    })
    const button = copyButton("copy-test", "Copy", () => "Mira looted a rat ear")
    document.body.append(button)
    button.click()
    await Promise.resolve()
    await Promise.resolve()
    expect(button.textContent).toBe("Copy failed")
    expect(document.querySelector("textarea")).toBeNull()
  })
})
