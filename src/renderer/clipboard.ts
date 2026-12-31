import { splitWaypoints } from "../shared/waypoints"

/** The button that was just used, so a live redraw does not wipe "Copied". */
let copied: { id: string; ok: boolean; until: number } | null = null
const SHOWN_MS = 1800

export function copyButton(id: string, label: string, text: () => string): HTMLButtonElement {
  const node = document.createElement("button")
  node.className = "ghost"
  return wireCopy(node, id, text, (button, said) => {
    button.textContent = said || label
  })
}

/** Text with each in-game location as a button that copies the wiki's `/way` command. */
export function waypointText(text: string, key: string): DocumentFragment {
  const out = document.createDocumentFragment()
  splitWaypoints(text).forEach((part, index) => {
    out.append(part.command ? waypointButton(`${key}-way-${index}`, part.text, part.command) : part.text)
  })
  return out
}

function waypointButton(id: string, shown: string, command: string): HTMLButtonElement {
  const node = document.createElement("button")
  node.className = "waypoint"
  node.title = `Copy ${command}`
  node.setAttribute("aria-label", `Copy ${command}`)
  const value = document.createElement("span")
  value.className = "waypoint-value"
  value.textContent = shown
  const said = document.createElement("span")
  said.className = "waypoint-said"
  said.setAttribute("role", "status")
  node.append(value, said)
  return wireCopy(node, id, () => command, (button, result) => {
    const label = button.querySelector(".waypoint-said")
    if (label) label.textContent = result
  })
}

/** Copy on click, and show the result on whichever button has this id, since a redraw replaces the node. */
function wireCopy(node: HTMLButtonElement, id: string, text: () => string, show: (button: HTMLButtonElement, said: string) => void): HTMLButtonElement {
  node.type = "button"
  node.id = id
  const mine = () => (copied && copied.id === id && Date.now() < copied.until ? copied : null)
  const paint = (button: HTMLButtonElement) => {
    const result = mine()
    show(button, result ? (result.ok ? "Copied" : "Copy failed") : "")
  }
  const repaint = () => {
    const now = document.getElementById(id)
    if (now instanceof HTMLButtonElement) paint(now)
  }
  paint(node)
  node.addEventListener("click", () => {
    void copyText(text()).then((ok) => {
      copied = { id, ok, until: Date.now() + SHOWN_MS }
      repaint()
      setTimeout(repaint, SHOWN_MS + 20)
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
