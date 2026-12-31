import { UPDATE_REPO } from "./version"
import type { Snapshot } from "./view"

export const FEEDBACK_TYPES = ["Bug", "Suggestion", "Other"] as const
export type FeedbackType = (typeof FEEDBACK_TYPES)[number]

const LABELS: Record<FeedbackType, string> = { Bug: "bug", Suggestion: "feedback", Other: "feedback" }
const REPO_PATH = `/${UPDATE_REPO}/`
const NEW_ISSUE_URL = `https://github.com${REPO_PATH}issues/new`

export const TITLE_MAX = 120
/** GitHub refuses an issue body over 65,536 characters. This leaves room for the diagnostics. */
export const DESCRIPTION_MAX = 60000
/** Windows opens links of at most 2,081 characters through shell.openExternal. */
export const FEEDBACK_URL_MAX = 2000

export interface FeedbackDraft {
  type: FeedbackType
  title: string
  description: string
}

export type FeedbackErrors = Partial<Record<"title" | "description", string>>

/** What a submitter sends. The body is Markdown and already holds the diagnostics the user agreed to. */
export interface FeedbackReport {
  title: string
  body: string
  label: string
}

export type SubmitResult =
  /** GitHub is open with the issue filled in. `complete` is false when the text has to be pasted. */
  | { status: "opened"; url: string; complete: boolean }
  | { status: "failed"; url: string | null }

export type FeedbackResult = SubmitResult | { status: "invalid"; errors: FeedbackErrors }

/** The form only knows this. A backend that posts the issue itself can take the place of the GitHub link. */
export interface FeedbackSubmitter {
  submit(report: FeedbackReport): Promise<SubmitResult>
}

export interface SystemInfo {
  platform: string
  version: string
  arch: string
  electron: string
}

export type DiagnosticsInput = Pick<Snapshot, "appVersion" | "character" | "zone" | "logPath" | "fileLive" | "history" | "fightCount"> & {
  system?: SystemInfo
}

export function feedbackLabel(type: FeedbackType): string {
  return LABELS[type]
}

export function validateFeedback(draft: FeedbackDraft): FeedbackErrors {
  const errors: FeedbackErrors = {}
  const title = draft.title.trim()
  const description = draft.description.trim()
  if (!title) errors.title = "Add a short title."
  else if (title.length > TITLE_MAX) errors.title = `Keep the title to ${TITLE_MAX} characters. It has ${title.length}.`
  if (!description) errors.description = "Add a description."
  else if (description.length > DESCRIPTION_MAX) {
    errors.description = `GitHub takes about ${DESCRIPTION_MAX} characters. This has ${description.length}.`
  }
  return errors
}

/** Folder paths keep their shape but lose the Windows, macOS, or Linux user name. */
export function sanitizePaths(text: string): string {
  // A name with spaces is taken whole when the same kind of slash ends it. Otherwise it stops at the first space.
  const hide = (_all: string, root: string, name: string) => root + (/^public$/i.test(name) ? name : "[user]")
  return text
    .replace(/(\\+Users\\+)([^\\/:*?"<>|\r\n]{1,64}(?=\\)|[^\\/:*?"<>|\s]+)/gi, hide)
    .replace(/((?<![\w.])\/+(?:Users|home)\/+)([^\\/:*?"<>|\r\n]{1,64}(?=\/)|[^\\/:*?"<>|\s]+)/gi, hide)
}

/** Built from named fields only. The log path, its file name, and log lines are never read into it. */
export function diagnosticsText(input: DiagnosticsInput): string {
  const { system } = input
  // The host calls the player "You" until a log names a character.
  const character = input.character === "You" ? "" : input.character
  return [
    `App: Lorekeeper ${plain(input.appVersion)}`,
    `System: ${system ? `${osName(system.platform)} ${plain(system.version)} (${plain(system.arch)}), Electron ${plain(system.electron)}` : "unknown"}`,
    `Character: ${plain(character) || "none"}`,
    `Zone: ${plain(input.zone) || "unknown"}`,
    `Log: ${!input.logPath ? "none" : input.fileLive ? "live" : "open, not live"}`,
    `History setting: ${plain(input.history)}`,
    `Fights loaded: ${input.fightCount}`
  ].join("\n")
}

function plain(value: string): string {
  return sanitizePaths(value).replace(/`/g, "'").replace(/\s+/g, " ").trim().slice(0, 80)
}

function osName(platform: string): string {
  const names: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" }
  return names[platform] || plain(platform)
}

/** `diagnostics` is the text shown in the form, or null when the user turned it off. */
export function buildReport(draft: FeedbackDraft, diagnostics: string | null): FeedbackReport {
  const description = sanitizePaths(draft.description.replace(/\r\n?/g, "\n").trim())
  const parts = [`**Type:** ${draft.type}`, description]
  if (diagnostics) parts.push(`**Diagnostics**\n\n\`\`\`text\n${diagnostics}\n\`\`\``)
  return {
    title: sanitizePaths(draft.title.replace(/\s+/g, " ").trim()),
    body: parts.join("\n\n"),
    label: feedbackLabel(draft.type)
  }
}

/** The whole report for the clipboard. Nothing is shortened. */
export function reportText(report: FeedbackReport): string {
  return `### ${report.title}\n\n${report.body}\n`
}

/** A body that does not fit is left out whole, with a note to paste it. It is never cut short. */
export function feedbackIssueUrl(report: FeedbackReport): { url: string; complete: boolean } {
  const url = issueUrl(report, report.body)
  if (url.length <= FEEDBACK_URL_MAX) return { url, complete: true }
  const note = "This report was too long for a link. In Lorekeeper, press Copy report text, then paste it here in place of this line."
  return { url: issueUrl(report, note), complete: false }
}

function issueUrl(report: FeedbackReport, body: string): string {
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ title: report.title, body, labels: report.label })}`
}

/** Only pages of this repository open from the form, and only links Windows can take. */
export function allowedFeedbackUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > FEEDBACK_URL_MAX) return false
  try {
    const parsed = new URL(url)
    if (parsed.origin !== "https://github.com" || parsed.username || parsed.password) return false
    return parsed.pathname.startsWith(REPO_PATH) && !/%2f|%5c/i.test(parsed.pathname)
  } catch {
    return false
  }
}

/** Opens a filled-in issue page. The user signs in and sends it on GitHub, so the app holds no token. */
export function githubIssueSubmitter(open: (url: string) => Promise<boolean>): FeedbackSubmitter {
  return {
    async submit(report) {
      const { url, complete } = feedbackIssueUrl(report)
      const opened = await open(url).catch(() => false)
      return opened ? { status: "opened", url, complete } : { status: "failed", url }
    }
  }
}

export async function submitFeedback(
  draft: FeedbackDraft,
  diagnostics: string | null,
  submitter: FeedbackSubmitter
): Promise<FeedbackResult> {
  const errors = validateFeedback(draft)
  if (errors.title || errors.description) return { status: "invalid", errors }
  try {
    return await submitter.submit(buildReport(draft, diagnostics))
  } catch {
    return { status: "failed", url: null }
  }
}
