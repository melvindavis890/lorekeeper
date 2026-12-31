import { splitWaypoints } from "../shared/waypoints"

interface Copied {
  id: string
  ok: boolean
  until: number
  repaint: () => void
}

/** The button that was just used, so a live redraw does not wipe "Copied". */
let copied: Copied | null = null
const SHOWN_MS = 1800
/** A failure stays longer, so there is time to copy the text by hand. */
const FAILED_MS = 20_000

export function copyButton(id: string, label: string, text: () => string): HTMLButtonElement {
  const node = document.createElement("button")
  node.className = "ghost"
  wireCopy(node, id, text, (button, said) => {
    button.textContent = said || label
  })
  return node
}

/** Text with each in-game location as a button that copies the wiki's `/way` command. */
export function waypointText(text: string, key: string): DocumentFragment {
  const out = document.createDocumentFragment()
  splitWaypoints(text).forEach((part, index) => {
    out.append(part.command ? waypointButton(`${key}-way-${index}`, part.text, part.command) : part.text)
  })
  return out
}

function waypointButton(id: string, shown: string, command: string): HTMLElement {
  const spot = document.createElement("span")
  const node = document.createElement("button")
  node.className = "waypoint"
  node.title = `Copy ${command}`
  node.setAttribute("aria-label", `Copy ${command}`)
  const value = document.createElement("span")
  value.className = "waypoint-value"
  value.textContent = shown
  const said = document.createElement("span")
  said.className = "waypoint-said"
  node.append(value, said)
  spot.append(node)
  wireCopy(node, id, () => command, (button, result, failed) => {
    const label = button.querySelector(".waypoint-said")
    if (label) label.textContent = result
    const note = button.parentElement?.querySelector(".waypoint-manual")
    if (!failed) note?.remove()
    else if (!note) {
      const manual = document.createElement("code")
      manual.className = "waypoint-manual"
      manual.textContent = command
      button.after(manual)
    }
  }, command)
  return spot
}

/**
 * Copy on click, and show the result on whichever button has this id, since a redraw replaces the node.
 * `spoken` is added to what a screen reader hears.
 */
function wireCopy(node: HTMLButtonElement, id: string, text: () => string, show: (button: HTMLButtonElement, said: string, failed: boolean) => void, spoken = "") {
  node.type = "button"
  node.id = id
  // A live region has to be on the page before its text changes.
  liveRegion()
  const paint = (button: HTMLButtonElement) => {
    const mine = copied?.id === id ? copied : null
    show(button, mine ? (mine.ok ? "Copied" : "Copy failed") : "", mine?.ok === false)
  }
  const repaint = () => {
    const now = document.getElementById(id)
    if (now instanceof HTMLButtonElement) paint(now)
  }
  paint(node)
  node.addEventListener("click", () => {
    void copyText(text).then((ok) => {
      const before = copied
      const mine: Copied = { id, ok, until: Date.now() + (ok ? SHOWN_MS : FAILED_MS), repaint }
      copied = mine
      if (before && before.id !== id) before.repaint()
      repaint()
      announce(ok ? `Copied ${spoken}` : spoken ? `Copy failed. Copy this by hand: ${spoken}` : "Copy failed")
      expire(mine)
    })
  })
}

function expire(mine: Copied) {
  setTimeout(() => {
    if (copied !== mine) return
    if (!mine.ok && manualIsHighlighted()) {
      mine.until = Date.now() + FAILED_MS
      expire(mine)
      return
    }
    copied = null
    mine.repaint()
    announce("")
  }, mine.until - Date.now())
}

/** The player is copying the command by hand, so it must not disappear. */
function manualIsHighlighted(): boolean {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed) return false
  return [...document.querySelectorAll(".waypoint-manual")].some((node) => node.contains(selection.anchorNode) || selection.containsNode(node, true))
}

/** One polite region for every copy button. It is outside `#app`, so a redraw never replaces it. */
function liveRegion(): HTMLElement {
  const held = document.getElementById("copy-status")
  if (held) return held
  const region = document.createElement("div")
  region.id = "copy-status"
  region.className = "sr-only"
  region.setAttribute("role", "status")
  region.setAttribute("aria-live", "polite")
  document.body.append(region)
  return region
}

function announce(message: string) {
  liveRegion().textContent = message.trim()
}

/** Never rejects. False means nothing reached the clipboard. */
async function copyText(make: () => string): Promise<boolean> {
  let text: string
  try {
    text = make()
  } catch {
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // The clipboard API refuses when the window is not focused. The old command still works then.
    return oldCopy(text)
  }
}

function oldCopy(text: string): boolean {
  const active = document.activeElement
  const selection = window.getSelection()
  const range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null
  const box = document.createElement("textarea")
  try {
    box.value = text
    box.style.position = "fixed"
    box.style.opacity = "0"
    document.body.append(box)
    box.select()
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    box.remove()
    if (active instanceof HTMLElement && active !== document.body) active.focus({ preventScroll: true })
    if (selection && range) {
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }
}
