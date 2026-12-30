/** Text of the button that was just used, so a live redraw does not wipe "Copied". */
let copied: { id: string; ok: boolean; until: number } | null = null
const SHOWN_MS = 1800

export function copyButton(id: string, label: string, text: () => string): HTMLButtonElement {
  const node = document.createElement("button")
  node.type = "button"
  node.className = "ghost"
  node.id = id
  const paint = () => {
    const mine = copied && copied.id === id && Date.now() < copied.until ? copied : null
    node.textContent = mine ? (mine.ok ? "Copied" : "Copy failed") : label
  }
  paint()
  if (copied?.id === id && Date.now() < copied.until) setTimeout(paint, copied.until - Date.now() + 20)
  node.addEventListener("click", () => {
    void copyText(text()).then((ok) => {
      copied = { id, ok, until: Date.now() + SHOWN_MS }
      const now = document.getElementById(id)
      if (now) now.textContent = ok ? "Copied" : "Copy failed"
      setTimeout(() => {
        const later = document.getElementById(id)
        if (later && copied && Date.now() >= copied.until) later.textContent = label
      }, SHOWN_MS + 20)
    })
  })
  return node
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // The clipboard API refuses when the window is not focused. The old command still works then.
    const box = document.createElement("textarea")
    box.value = text
    box.style.position = "fixed"
    box.style.opacity = "0"
    document.body.append(box)
    box.select()
    try {
      return document.execCommand("copy")
    } catch {
      return false
    } finally {
      box.remove()
    }
  }
}
