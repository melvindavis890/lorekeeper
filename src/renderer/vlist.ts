export interface LogRow {
  text: string
  tag: string
}

const ROW = 28
let menu: HTMLElement | null = null

function closeMenu() {
  menu?.remove()
  menu = null
}

/** Right-click (and the row button) offer this exact action for lane B to hook. */
export function openAlertMenu(x: number, y: number, onPick: () => void) {
  closeMenu()
  const box = document.createElement("div")
  box.className = "menu"
  box.style.left = `${x}px`
  box.style.top = `${y}px`
  const item = document.createElement("button")
  item.type = "button"
  item.className = "menu-item"
  item.textContent = "Create alert from this line"
  item.addEventListener("click", () => {
    onPick()
    closeMenu()
  })
  box.append(item)
  document.body.append(box)
  menu = box
  const closer = (ev: MouseEvent) => {
    if (menu && ev.target instanceof Node && menu.contains(ev.target)) return
    closeMenu()
    document.removeEventListener("mousedown", closer)
  }
  setTimeout(() => document.addEventListener("mousedown", closer), 0)
}

export function mountVirtualList(
  rows: LogRow[],
  onAlert: (text: string) => void,
  height = 320,
  initialScroll = 0,
  onScroll?: (top: number) => void
): HTMLElement {
  const scroller = document.createElement("div")
  scroller.className = "vlog"
  scroller.style.height = `${height}px`
  scroller.tabIndex = 0
  const spacer = document.createElement("div")
  const windowEl = document.createElement("div")
  windowEl.className = "vlog-window"
  scroller.append(spacer, windowEl)

  const paint = () => {
    spacer.style.height = `${rows.length * ROW}px`
    const view = scroller.clientHeight || height
    const start = Math.max(0, Math.floor(scroller.scrollTop / ROW) - 6)
    const end = Math.min(rows.length, Math.ceil((scroller.scrollTop + view) / ROW) + 6)
    windowEl.style.transform = `translateY(${start * ROW}px)`
    windowEl.replaceChildren()
    for (let i = start; i < end; i++) windowEl.append(rowView(rows[i], onAlert))
  }
  scroller.addEventListener("scroll", () => {
    onScroll?.(scroller.scrollTop)
    paint()
  })
  requestAnimationFrame(() => {
    if (initialScroll > 0) scroller.scrollTop = initialScroll
    paint()
  })
  return scroller
}

function rowView(row: LogRow, onAlert: (text: string) => void): HTMLElement {
  const line = document.createElement("div")
  line.className = "vlog-row"
  const tag = document.createElement("span")
  tag.className = "who-tag"
  tag.textContent = row.tag
  const text = document.createElement("span")
  text.className = "vlog-text"
  text.textContent = row.text
  text.title = row.text
  const alert = document.createElement("button")
  alert.type = "button"
  alert.className = "texty"
  alert.textContent = "Alert"
  alert.title = "Create alert from this line"
  alert.setAttribute("aria-label", "Create alert from this line")
  alert.addEventListener("click", () => onAlert(row.text))
  line.addEventListener("contextmenu", (ev) => {
    ev.preventDefault()
    openAlertMenu(ev.clientX, ev.clientY, () => onAlert(row.text))
  })
  line.append(tag, text, alert)
  return line
}
