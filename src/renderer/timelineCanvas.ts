import type { TimelineMark } from "../shared/fold"
import { fitWindow, formatTimelineClock, groupLanes, hitRadius, panWindow, zoomWindow } from "../shared/timeline"

let dragging = false

export function timelineDragActive(): boolean {
  return dragging
}

let saved: { start: number; end: number } | null = null
let savedKey = ""

export function syncTimelineKey(next: string) {
  if (savedKey === next) return
  savedKey = next
  saved = null
}

export function mountFightTimeline(marks: TimelineMark[], empty: string): HTMLElement {
  const card = el("section", "card timeline-card")
  card.id = "fight-timeline"
  const head = el("div", "spread")
  head.append(el("p", "kicker", "Fight timeline"))
  card.append(head)
  if (!marks.length) {
    card.append(el("p", "muted", empty))
    return card
  }
  const lanes = groupLanes(marks)
  const fit = el("button", "ghost", "Fit") as HTMLButtonElement
  fit.type = "button"
  head.append(fit)
  const wrap = el("div", "timeline-wrap")
  const canvas = document.createElement("canvas")
  canvas.className = "timeline"
  canvas.setAttribute("role", "img")
  canvas.setAttribute("aria-label", "Fight timeline. Scroll to zoom, drag to pan.")
  const tip = el("div", "timeline-tip")
  tip.hidden = true
  wrap.append(canvas, tip)
  card.append(wrap)
  card.append(el("p", "faint", "Scroll to zoom. Drag to pan. A filled mark is a hit, sized by damage. A hollow red mark is a miss or a resist."))

  const gutter = 128
  const rowH = 32
  const padTop = 10
  const padBottom = 22
  const height = padTop + lanes.length * rowH + padBottom
  const maxAmount = Math.max(1, ...marks.map((mark) => mark.amount))

  const windowOf = () => saved ?? fitWindow(marks)

  const draw = () => {
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const css = getComputedStyle(document.documentElement)
    const muted = cssVar(css, "--muted", "#b3a394")
    const copper = cssVar(css, "--copper", "#e09455")
    const bad = cssVar(css, "--bad", "#e07a62")
    const line = cssVar(css, "--line", "#3b322a")
    const dpr = window.devicePixelRatio || 1
    const width = canvas.width / dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const view = windowOf()
    const span = Math.max(1, view.end - view.start)
    const plotW = Math.max(1, width - gutter - 12)
    const xOf = (t: number) => gutter + ((t - view.start) / span) * plotW
    ctx.font = "12px Segoe UI, sans-serif"
    ctx.textBaseline = "middle"
    lanes.forEach((lane, i) => {
      const y = padTop + i * rowH + rowH / 2
      ctx.strokeStyle = line
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(gutter, y)
      ctx.lineTo(width - 8, y)
      ctx.stroke()
      ctx.fillStyle = lane.pet ? copper : muted
      ctx.textAlign = "right"
      ctx.fillText(short(lane.name), gutter - 8, y)
      for (const mark of lane.marks) {
        const x = xOf(mark.t)
        if (x < gutter - 8 || x > width + 8) continue
        const hollow = mark.kind !== "hit"
        const radius = hollow ? 4.5 : hitRadius(mark.amount, maxAmount)
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        if (hollow) {
          ctx.strokeStyle = bad
          ctx.lineWidth = 1.6
          ctx.stroke()
        } else {
          ctx.fillStyle = copper
          ctx.fill()
        }
      }
    })
    ctx.fillStyle = muted
    ctx.font = "11px Segoe UI, sans-serif"
    ctx.textBaseline = "alphabetic"
    ctx.textAlign = "left"
    ctx.fillText(clock(view.start), gutter, height - 4)
    ctx.textAlign = "right"
    ctx.fillText(clock(view.end), width - 8, height - 4)
  }

  const resize = () => {
    const width = Math.max(320, wrap.clientWidth || 640)
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    draw()
  }

  fit.addEventListener("click", () => {
    saved = null
    tip.hidden = true
    draw()
  })

  canvas.addEventListener("wheel", (ev) => {
    ev.preventDefault()
    const rect = canvas.getBoundingClientRect()
    const x = ev.clientX - rect.left
    const view = windowOf()
    const span = Math.max(1, view.end - view.start)
    const plotW = Math.max(1, rect.width - gutter - 12)
    const cursor = view.start + ((x - gutter) / plotW) * span
    const factor = ev.deltaY > 0 ? 1.18 : 0.84
    saved = zoomWindow(view.start, view.end, cursor, factor)
    draw()
  }, { passive: false })

  let drag: { x: number; start: number; end: number } | null = null
  canvas.addEventListener("pointerdown", (ev) => {
    const view = windowOf()
    drag = { x: ev.clientX, start: view.start, end: view.end }
    dragging = true
    canvas.setPointerCapture(ev.pointerId)
  })
  canvas.addEventListener("pointermove", (ev) => {
    const rect = canvas.getBoundingClientRect()
    if (drag) {
      const plotW = Math.max(1, rect.width - gutter - 12)
      const span = drag.end - drag.start
      const delta = -((ev.clientX - drag.x) / plotW) * span
      saved = panWindow(drag.start, drag.end, delta)
      draw()
      return
    }
    const x = ev.clientX - rect.left
    const y = ev.clientY - rect.top
    const view = windowOf()
    const span = Math.max(1, view.end - view.start)
    const plotW = Math.max(1, rect.width - gutter - 12)
    let best = null as TimelineMark | null
    let bestD = 14
    lanes.forEach((lane, i) => {
      const ly = padTop + i * rowH + rowH / 2
      if (Math.abs(y - ly) > 16) return
      for (const mark of lane.marks) {
        const mx = gutter + ((mark.t - view.start) / span) * plotW
        const d = Math.hypot(mx - x, ly - y)
        if (d < bestD) {
          best = mark
          bestD = d
        }
      }
    })
    if (!best) {
      tip.hidden = true
      return
    }
    tip.hidden = false
    tip.textContent = best.raw
    const left = Math.min(Math.max(8, x + 12), Math.max(8, rect.width - 280))
    tip.style.left = `${left}px`
    tip.style.top = `${Math.max(8, y - 28)}px`
  })
  canvas.addEventListener("pointerup", () => {
    drag = null
    dragging = false
  })
  canvas.addEventListener("pointercancel", () => {
    drag = null
    dragging = false
  })
  canvas.addEventListener("pointerleave", () => {
    if (!drag) tip.hidden = true
  })

  requestAnimationFrame(resize)
  return card
}

function clock(t: number): string {
  return formatTimelineClock(t)
}

function short(name: string): string {
  return name.length > 18 ? `${name.slice(0, 17)}…` : name
}

function cssVar(css: CSSStyleDeclaration, name: string, fallback: string): string {
  return css.getPropertyValue(name).trim() || fallback
}

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
