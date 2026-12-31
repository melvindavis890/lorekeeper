import { describe, expect, it } from "vitest"
import { openExternalLink } from "../src/main/windowLife"
import {
  DESCRIPTION_MAX,
  FEEDBACK_TYPES,
  FEEDBACK_URL_MAX,
  TITLE_MAX,
  allowedFeedbackUrl,
  buildReport,
  diagnosticsText,
  feedbackIssueUrl,
  feedbackLabel,
  githubIssueSubmitter,
  reportText,
  sanitizePaths,
  submitFeedback,
  validateFeedback,
  type DiagnosticsInput,
  type FeedbackDraft,
  type FeedbackSubmitter
} from "../src/shared/feedback"

const draft = (over: Partial<FeedbackDraft> = {}): FeedbackDraft => ({
  type: "Bug",
  title: "Meter stops",
  description: "It stops after zoning.",
  ...over
})

const facts = (over: Partial<DiagnosticsInput> = {}): DiagnosticsInput => ({
  appVersion: "1.1.0",
  character: "Rahh",
  zone: "Field of Bone",
  logPath: "C:\\Users\\melissa\\EQ\\Logs\\eqlog_Rahh_freeport.txt",
  fileLive: true,
  history: "all",
  fightCount: 12,
  system: { platform: "win32", version: "10.0.22631", arch: "x64", electron: "33.2.1" },
  ...over
})

const params = (url: string) => new URL(url).searchParams

describe("feedback validation", () => {
  it("accepts a filled form", () => {
    expect(validateFeedback(draft())).toEqual({})
  })

  it("requires a title and a description that are more than spaces", () => {
    const errors = validateFeedback(draft({ title: "  ", description: " \r\n " }))
    expect(errors.title).toMatch(/title/i)
    expect(errors.description).toMatch(/description/i)
  })

  it("takes text at the limits and refuses text past them", () => {
    expect(validateFeedback(draft({ title: "a".repeat(TITLE_MAX), description: "b".repeat(DESCRIPTION_MAX) }))).toEqual({})
    const errors = validateFeedback(draft({ title: "a".repeat(TITLE_MAX + 1), description: "b".repeat(DESCRIPTION_MAX + 1) }))
    expect(errors.title).toContain(String(TITLE_MAX))
    expect(errors.description).toBeTruthy()
  })
})

describe("feedback labels", () => {
  it("maps each type to its GitHub label", () => {
    expect(FEEDBACK_TYPES.map((type) => [type, feedbackLabel(type)])).toEqual([
      ["Bug", "bug"],
      ["Suggestion", "feedback"],
      ["Other", "feedback"]
    ])
  })
})

describe("path sanitizing", () => {
  it.each([
    ["C:\\Users\\melissa\\EQ\\log.txt", "C:\\Users\\[user]\\EQ\\log.txt"],
    ["c:\\users\\John Smith\\AppData", "c:\\users\\[user]\\AppData"],
    ["C:\\\\Users\\\\melissa\\\\EQ", "C:\\\\Users\\\\[user]\\\\EQ"],
    ["C:/Users/melissa/EQ", "C:/Users/[user]/EQ"],
    ["file:///C:/Users/melissa/EQ", "file:///C:/Users/[user]/EQ"],
    ["at C:\\Users\\melissa", "at C:\\Users\\[user]"],
    ["C:\\Users\\bob crashed and/or froze", "C:\\Users\\[user] crashed and/or froze"],
    ["C:\\Users\\al\\a or D:\\Users\\bo\\b", "C:\\Users\\[user]\\a or D:\\Users\\[user]\\b"],
    ["/home/melissa/eq", "/home/[user]/eq"],
    ["/Users/melissa/eq", "/Users/[user]/eq"]
  ])("hides the user name in %s", (input, output) => {
    expect(sanitizePaths(input)).toBe(output)
  })

  it.each([
    "C:\\Users\\Public\\Daybreak Game Company\\Logs",
    "https://eqlwiki.com/users/list",
    "Users/players see this"
  ])("leaves %s alone", (text) => {
    expect(sanitizePaths(text)).toBe(text)
  })
})

describe("diagnostics", () => {
  it("lists the version, system, character, and session, one per line", () => {
    expect(diagnosticsText(facts()).split(/\r?\n/)).toEqual([
      "App: Lorekeeper 1.1.0",
      "System: Windows 10.0.22631 (x64), Electron 33.2.1",
      "Character: Rahh",
      "Zone: Field of Bone",
      "Log: live",
      "History setting: all",
      "Fights loaded: 12"
    ])
  })

  it("never carries the log path, its file name, or the server", () => {
    const text = diagnosticsText(facts())
    expect(text).not.toMatch(/melissa|eqlog|freeport|\\/)
  })

  it("says none when no log or character is active", () => {
    const text = diagnosticsText(facts({ character: "You", zone: "", logPath: null, fileLive: false, system: undefined }))
    expect(text).toContain("Character: none")
    expect(text).toContain("Zone: unknown")
    expect(text).toContain("Log: none")
    expect(text).toContain("System: unknown")
    expect(diagnosticsText(facts({ fileLive: false }))).toContain("Log: open, not live")
  })

  it("keeps a hostile value on one short line, without paths or fences", () => {
    const text = diagnosticsText(facts({ zone: `C:\\Users\\melissa\\x\r\n\`\`\`${"z".repeat(500)}` }))
    expect(text.split(/\r?\n/)).toHaveLength(7)
    expect(text).not.toMatch(/melissa|`/)
    expect(text.length).toBeLessThan(400)
  })
})

describe("report", () => {
  it("adds the diagnostics exactly as shown, only when they are given", () => {
    const shown = diagnosticsText(facts())
    expect(buildReport(draft(), shown).body).toContain(shown)
    const off = buildReport(draft(), null).body
    expect(off).not.toMatch(/Diagnostics|Rahh|1\.1\.0/)
    expect(off).toContain("It stops after zoning.")
  })

  it("trims text, joins the title to one line, and drops carriage returns", () => {
    const report = buildReport(draft({ title: " a\r\n b ", description: "\r\none\r\ntwo\r\n" }), null)
    expect(report.title).toBe("a b")
    expect(report.body).toContain("one\ntwo")
    expect(report.body).not.toContain("\r")
  })

  it("hides user names in what was typed", () => {
    const text = reportText(buildReport(draft({ title: "C:\\Users\\melissa\\a", description: "/home/melissa/b" }), null))
    expect(text).not.toContain("melissa")
  })

  it("copies the title and the full body", () => {
    const report = buildReport(draft({ description: "x".repeat(20000) }), "App: test")
    expect(reportText(report)).toContain(report.title)
    expect(reportText(report)).toContain(report.body)
  })
})

describe("issue link", () => {
  it("fills in the title, body, and label", () => {
    const report = buildReport(draft({ title: "50% & #1 + ünïcode?", description: "a=b&c\nd" }), null)
    const { url, complete } = feedbackIssueUrl(report)
    expect(complete).toBe(true)
    expect(url.startsWith("https://github.com/melvindavis890/lorekeeper/issues/new?title=")).toBe(true)
    expect(params(url).get("title")).toBe("50% & #1 + ünïcode?")
    expect(params(url).get("body")).toBe(report.body)
    expect(params(url).get("labels")).toBe("bug")
    expect(params(feedbackIssueUrl(buildReport(draft({ type: "Other" }), null)).url).get("labels")).toBe("feedback")
  })

  it("leaves a long description out whole and says so, instead of cutting it", () => {
    const report = buildReport(draft({ description: "word ".repeat(2000) }), "App: test")
    const { url, complete } = feedbackIssueUrl(report)
    expect(complete).toBe(false)
    expect(url.length).toBeLessThanOrEqual(FEEDBACK_URL_MAX)
    expect(params(url).get("title")).toBe(report.title)
    expect(params(url).get("labels")).toBe("bug")
    expect(params(url).get("body")).toMatch(/Copy report text/)
    expect(params(url).get("body")).not.toContain("word word")
  })

  it("changes over exactly at the limit", () => {
    const base = feedbackIssueUrl(buildReport(draft({ description: "x" }), null)).url.length - 1
    const at = (n: number) => feedbackIssueUrl(buildReport(draft({ description: "x".repeat(n) }), null))
    const room = FEEDBACK_URL_MAX - base
    expect(at(room).url).toHaveLength(FEEDBACK_URL_MAX)
    expect(at(room).complete).toBe(true)
    expect(at(room + 1).complete).toBe(false)
  })

  it("stays under the Windows link limit with the longest wide title", () => {
    expect(FEEDBACK_URL_MAX).toBeLessThanOrEqual(2081)
    for (const wide of ["漢", "\ud800"]) {
      const { url } = feedbackIssueUrl(buildReport(draft({ title: wide.repeat(TITLE_MAX), description: wide.repeat(9000) }), null))
      expect(url.length).toBeLessThanOrEqual(FEEDBACK_URL_MAX)
      expect(allowedFeedbackUrl(url)).toBe(true)
    }
  })
})

describe("allowed feedback links", () => {
  it.each([
    "https://github.com/melvindavis890/lorekeeper/issues/new?title=a",
    "https://github.com/melvindavis890/lorekeeper/issues/12"
  ])("opens %s", (url) => expect(allowedFeedbackUrl(url)).toBe(true))

  it.each([
    "http://github.com/melvindavis890/lorekeeper/issues/new",
    "https://github.com/melvindavis890/lorekeeper-evil/issues/new",
    "https://github.com/someone/else/issues/new",
    "https://github.com/melvindavis890/lorekeeper/../../someone/else",
    "https://github.com/melvindavis890/lorekeeper/%2e%2e/%2e%2e/someone/else",
    "https://github.com/melvindavis890/lorekeeper/..%2f..%2fsomeone",
    "https://github.com.evil.test/melvindavis890/lorekeeper/issues/new",
    "https://github.com@evil.test/melvindavis890/lorekeeper/issues/new",
    "https://user:pass@github.com/melvindavis890/lorekeeper/issues/new",
    "https://github.com:8443/melvindavis890/lorekeeper/issues/new",
    "file:///C:/Windows/System32/calc.exe",
    "javascript:alert(1)",
    `https://github.com/melvindavis890/lorekeeper/issues/new?body=${"a".repeat(3000)}`,
    "not a link",
    "",
    null,
    { href: "https://github.com/melvindavis890/lorekeeper/" }
  ])("refuses %s", (url) => expect(allowedFeedbackUrl(url)).toBe(false))
})

describe("opening a link from the main process", () => {
  const good = "https://github.com/melvindavis890/lorekeeper/issues/new?title=a"

  it("opens an allowed link and reports it", async () => {
    const opened: string[] = []
    expect(await openExternalLink(good, allowedFeedbackUrl, async (url) => void opened.push(url))).toBe(true)
    expect(opened).toEqual([good])
  })

  it("never opens a refused link", async () => {
    const opened: string[] = []
    const open = async (url: string) => void opened.push(url)
    expect(await openExternalLink("https://evil.test/", allowedFeedbackUrl, open)).toBe(false)
    expect(await openExternalLink(undefined, allowedFeedbackUrl, open)).toBe(false)
    expect(opened).toEqual([])
  })

  it("reports a browser that did not open", async () => {
    expect(await openExternalLink(good, allowedFeedbackUrl, async () => { throw new Error("no browser") })).toBe(false)
  })
})

describe("submitting", () => {
  it("opens the pre-filled issue and hands back its link", async () => {
    const opened: string[] = []
    const submitter = githubIssueSubmitter(async (url) => opened.push(url) > 0)
    const result = await submitFeedback(draft(), "App: test", submitter)
    expect(result).toEqual({ status: "opened", url: opened[0], complete: true })
    expect(params(opened[0]).get("body")).toContain("App: test")
  })

  it("marks a report that was too long for the link", async () => {
    const result = await submitFeedback(draft({ description: "x".repeat(9000) }), null, githubIssueSubmitter(async () => true))
    expect(result).toMatchObject({ status: "opened", complete: false })
  })

  it("does not call the submitter when the form is not valid", async () => {
    let calls = 0
    const submitter: FeedbackSubmitter = { submit: async () => { calls++; return { status: "failed", url: null } } }
    const result = await submitFeedback(draft({ title: "" }), null, submitter)
    expect(result.status).toBe("invalid")
    if (result.status === "invalid") expect(result.errors.title).toBeTruthy()
    expect(calls).toBe(0)
  })

  it.each([
    ["is refused", async () => false],
    ["throws", async () => { throw new Error("ipc gone") }]
  ])("keeps the link when opening %s", async (_name, open) => {
    const result = await submitFeedback(draft(), null, githubIssueSubmitter(open))
    expect(result.status).toBe("failed")
    if (result.status === "failed") expect(allowedFeedbackUrl(result.url)).toBe(true)
  })

  it("takes another submitter, and turns its crash into a failure", async () => {
    const seen: string[] = []
    const proxy: FeedbackSubmitter = {
      submit: async (report) => {
        seen.push(report.label)
        throw new Error("proxy down")
      }
    }
    expect(await submitFeedback(draft({ type: "Suggestion" }), null, proxy)).toEqual({ status: "failed", url: null })
    expect(seen).toEqual(["feedback"])
  })
})
