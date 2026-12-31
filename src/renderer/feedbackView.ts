import {
  FEEDBACK_TYPES,
  buildReport,
  diagnosticsText,
  feedbackIssueUrl,
  githubIssueSubmitter,
  reportText,
  submitFeedback,
  validateFeedback,
  type FeedbackDraft,
  type FeedbackErrors,
  type FeedbackResult,
  type FeedbackSubmitter,
  type FeedbackType
} from "../shared/feedback"
import type { Snapshot } from "../shared/view"
import { copyButton } from "./clipboard"

const emptyDraft = (): FeedbackDraft => ({ type: "Bug", title: "", description: "" })

/** Kept across redraws. */
let draft = emptyDraft()
let includeDiagnostics = true
let showErrors = false
let busy = false
let result: FeedbackResult | null = null

const openLink = async (url: string) => (await window.lorekeeper?.openFeedback?.(url)) === true
/** Swap this for a submitter that posts to a backend. The form does not change. */
const submitter: FeedbackSubmitter = githubIssueSubmitter(openLink)

export function feedbackView(s: Snapshot, redraw: () => void): HTMLElement {
  const wrap = el("div", "stack feedback")
  // Submitting uses this same text, so what is sent is what was on screen.
  const shown = diagnosticsText({ ...s, system: window.lorekeeper?.system })
  const diagnostics = () => (includeDiagnostics ? shown : null)
  const report = () => buildReport(draft, diagnostics())

  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Feedback"), el("h2", "", "Report a bug or suggest something"))
  card.append(el("p", "muted", "Lorekeeper opens a filled-in issue on GitHub in your browser. You read it over and send it there with your GitHub account. Issues are public, and nothing is sent from this window."))

  const type = document.createElement("select")
  type.id = "feedback-type"
  for (const name of FEEDBACK_TYPES) {
    const option = document.createElement("option")
    option.value = name
    option.textContent = name
    option.selected = name === draft.type
    type.append(option)
  }
  const title = document.createElement("input")
  title.id = "feedback-title"
  title.type = "text"
  title.placeholder = "What is it about?"
  title.value = draft.title
  const description = document.createElement("textarea")
  description.id = "feedback-description"
  description.className = "feedback-text"
  description.rows = 9
  description.placeholder = "What happened, what you expected, and how to see it again."
  description.value = draft.description
  const titleError = errorLine("feedback-title-error", title)
  const descriptionError = errorLine("feedback-description-error", description)
  card.append(
    field("Type", type),
    field("Short title (required)", title), titleError,
    field("Description (required)", description), descriptionError
  )
  card.append(el("p", "faint", "User names in folder paths, such as C:\\Users\\name, are replaced with [user]."))

  const toggle = el("label", "row")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = "feedback-diagnostics"
  box.checked = includeDiagnostics
  toggle.append(box, document.createTextNode(" Include diagnostics"))
  card.append(toggle)
  if (includeDiagnostics) {
    card.append(el("p", "faint", "Exactly this is added to the report:"))
    card.append(el("pre", "feedback-diagnostics", shown))
  } else {
    card.append(el("p", "faint", "No diagnostics are added."))
  }

  const long = el("p", "banner warn", "This report is too long for a link. GitHub will open with the title filled in. Press Copy report text and paste it into the issue.")
  const actions = el("div", "row")
  const submit = button("Open on GitHub", () => void send(), "btn primary")
  submit.id = "feedback-submit"
  const copy = copyButton("feedback-copy", "Copy report text", () => reportText(report()))
  actions.append(submit, copy)
  card.append(long, actions)
  const outcome = el("div", "")
  outcome.setAttribute("role", "status")
  wrap.append(card, outcome)

  const paint = () => {
    const errors = validateFeedback(draft)
    const valid = !errors.title && !errors.description
    paintError(title, titleError, errors.title)
    paintError(description, descriptionError, errors.description)
    long.hidden = !valid || feedbackIssueUrl(report()).complete
    copy.disabled = !valid
    submit.disabled = busy
    outcome.replaceChildren(...(result && result.status !== "invalid" ? [resultCard(result, redraw)] : []))
  }
  /** An edit makes the last link out of date, so it goes away. */
  const edited = () => {
    result = null
    paint()
  }
  title.addEventListener("input", () => {
    draft.title = title.value
    edited()
  })
  description.addEventListener("input", () => {
    draft.description = description.value
    edited()
  })
  type.addEventListener("change", () => {
    draft.type = type.value as FeedbackType
    edited()
  })
  box.addEventListener("change", () => {
    includeDiagnostics = box.checked
    result = null
    redraw()
  })
  const send = async () => {
    if (busy) return
    busy = true
    result = null
    paint()
    result = await submitFeedback(draft, diagnostics(), submitter)
    busy = false
    showErrors = result.status === "invalid"
    redraw()
    if (result.status === "invalid") focusError(result.errors)
    else document.getElementById("feedback-result")?.scrollIntoView({ block: "nearest" })
  }
  paint()
  return wrap
}

function resultCard(done: Exclude<FeedbackResult, { status: "invalid" }>, redraw: () => void): HTMLElement {
  const opened = done.status === "opened"
  const card = el("section", `banner stack${opened ? "" : " bad"}`)
  card.id = "feedback-result"
  if (opened) {
    card.append(el("strong", "", "GitHub is open in your browser"))
    card.append(el("p", "", done.complete
      ? "Your report is filled in. Read it over, then create the issue there to send it."
      : "Your report was too long for the link, so only the title is filled in. Press Copy report text, paste it into the issue, then create the issue to send it."))
  } else {
    card.append(el("strong", "", "The browser did not open"))
    card.append(el("p", "", "Nothing was sent. Try the link again, or press Copy report text and paste it into a new issue on GitHub."))
  }
  if (done.url) card.append(issueLink(done.url))
  if (opened) {
    const again = el("div", "row")
    again.append(button("Start a new report", () => {
      draft = emptyDraft()
      result = null
      showErrors = false
      redraw()
    }, "ghost"))
    card.append(again)
  }
  return card
}

function issueLink(url: string): HTMLElement {
  const link = document.createElement("a")
  link.id = "feedback-link"
  link.href = url
  link.textContent = "Open the filled-in issue on GitHub"
  link.addEventListener("click", (event) => {
    event.preventDefault()
    void openLink(url).catch(() => false).then((ok) => {
      link.textContent = ok ? "Opened. Open it again" : "The browser did not open. Try again"
    })
  })
  return link
}

function focusError(errors: FeedbackErrors) {
  document.getElementById(errors.title ? "feedback-title" : "feedback-description")?.focus()
}

function errorLine(id: string, input: HTMLElement): HTMLElement {
  const line = el("p", "feedback-error")
  line.id = id
  input.setAttribute("aria-describedby", id)
  return line
}

function paintError(input: HTMLElement, line: HTMLElement, error: string | undefined) {
  const shown = showErrors && error ? error : ""
  line.textContent = shown
  line.hidden = !shown
  input.setAttribute("aria-invalid", String(Boolean(shown)))
}

function field(label: string, input: HTMLElement): HTMLElement {
  const wrap = el("label", "feedback-field")
  wrap.append(el("span", "muted", label), input)
  return wrap
}

function button(text: string, onClick: () => void, className: string): HTMLButtonElement {
  const node = el("button", className, text) as HTMLButtonElement
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
