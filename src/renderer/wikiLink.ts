import type { Command } from "../shared/view"

/** Wiki pages open in the system browser. A `target=_blank` link is denied by the window. */
export function allowedWikiUrl(href: string | null | undefined): href is string {
  return typeof href === "string" && /^https:\/\/eqlwiki\.com\//.test(href)
}

export function wikiLink(
  text: string,
  href: string | null | undefined,
  send: (cmd: Command) => void,
  className?: string
): HTMLElement {
  if (!allowedWikiUrl(href)) {
    const plain = document.createElement(className ? "span" : "b")
    if (className) plain.className = className
    plain.textContent = text
    return plain
  }
  const node = document.createElement("a")
  if (className) node.className = className
  node.href = href
  node.rel = "noreferrer"
  node.textContent = text
  node.addEventListener("click", (event) => {
    event.preventDefault()
    send({ type: "open-external", url: href })
  })
  return node
}
