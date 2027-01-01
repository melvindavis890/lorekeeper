// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { invalidateLogList, listLogFiles } from "../src/main/logList"
import { LOG_SCAN_MS } from "../src/main/publishPace"
import { decodeSnapshotWire, encodeSnapshotWire, isSnapshotWire, SnapshotFeed, type DetailNeed, type ProcNeed } from "../src/shared/snapshotWire"
import type { Command, Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const TABS = ["meter", "breakdown", "procs", "leveling", "epics", "raids", "drops", "xp", "motes", "rates", "compare", "bows", "spawns", "deaths", "tells", "settings", "patches"]
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-live-tabs-"))
let deliver: (payload: unknown) => void
let open: Host | null = null
let opened = 0
let need: DetailNeed = null
let procNeed: ProcNeed = null
const commands: unknown[] = []
let feed = new SnapshotFeed()

type Inner = {
  ingestLine: (line: string, alert: boolean) => void
  settings: { logDir: string }
  patches: { loading: boolean }
  updateStatus: string
  updateDetail: string | null
}
const inner = (host: Host) => host as unknown as Inner

/** Sends what the main process sends: a full snapshot, or a live tick that leaves out what did not change. */
function send(host: Host, force = false) {
  const payload = feed.next(host.snapshot(), host, need, force, procNeed)
  deliver(structuredClone(payload))
  return payload
}

const html = () => document.getElementById("app")?.innerHTML ?? ""
const show = (tab: string) => window.__showTab?.(tab)

async function start(lines: string[]): Promise<Host> {
  open?.close()
  feed = new SnapshotFeed()
  need = null
  procNeed = null
  const home = path.join(dir, String(++opened))
  const logs = path.join(home, "Logs")
  mkdirSync(logs, { recursive: true })
  const log = path.join(logs, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, `${lines.join("\n")}\n`)
  const host = new Host({ userData: path.join(home, "user"), dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  open = host
  inner(host).settings.logDir = logs
  await host.start()
  await host.whenIdle()
  send(host, true)
  return host
}

/** The live tick must leave the page as a redraw from a full snapshot would. */
function expectCurrent(host: Host, tab: string, where: string) {
  const live = html()
  send(host, true)
  show(tab)
  expect(live, where).toBe(html())
}

beforeAll(async () => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
  HTMLMediaElement.prototype.play = async () => undefined
  window.lorekeeper = {
    command: async (message) => {
      commands.push(message)
      return { ok: true }
    },
    onSnapshot: (cb) => {
      deliver = cb as (payload: unknown) => void
    },
    needDetail: (next) => {
      need = next
      if (open) send(open)
    },
    needProc: (next) => {
      procNeed = next
      if (open) send(open)
    }
  }
  document.body.innerHTML = '<div id="app"></div>'
  await import("../src/renderer/app")
})

afterAll(() => {
  open?.close()
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number) => `[Wed Dec 16 18:${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")} 2026]`

describe("live ticks keep the open tab current", () => {
  it("lists a new kill on Spawns when no timer is running", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("spawns")
    inner(host).ingestLine(`${at(5)} You have slain a dervish cutthroat!`, true)
    send(host)
    expect(document.getElementById("main")?.textContent).toContain("a dervish cutthroat")
    expectCurrent(host, "spawns", "spawns")
  })

  it("moves the Compare numbers during a fight", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`, `${at(1)} You slash a rat for 40 points of damage.`, `${at(5)} You slash a rat for 40 points of damage.`])
    await host.command({ type: "set-compare", a: "session", b: null } as Command)
    send(host, true)
    show("compare")
    inner(host).ingestLine(`${at(6)} You slash a rat for 900 points of damage.`, true)
    send(host)
    expectCurrent(host, "compare", "compare")
  })

  it("moves the Bows numbers and the archery card during a fight", async () => {
    const shot = (sec: number) => `${at(sec)} You shoot a rat for 40 points of damage.`
    const host = await start([`${at(0)} You have entered East Commonlands.`, shot(1), shot(5)])
    await host.command({ type: "set-bows", a: "session", b: "session" } as Command)
    send(host, true)
    show("bows")
    expect(document.querySelectorAll("#bows-a option")).toHaveLength(4)
    inner(host).ingestLine(`${at(6)} You shoot a rat for 900 points of damage. (Double Bow Shot)`, true)
    inner(host).ingestLine(`${at(6)} You hit a rat for 100 points of magic damage by Whirlwind.`, true)
    send(host)
    expect(document.getElementById("main")?.textContent).toContain("Whirlwind per minute")
    expectCurrent(host, "bows", "bows")
    const label = document.getElementById("bows-name-a") as HTMLInputElement
    label.value = "Warbow"
    label.dispatchEvent(new Event("input"))
    show("compare")
    expect((document.getElementById("compare-name-a") as HTMLInputElement).value).toBe("")
    expect((document.getElementById("compare-a") as HTMLSelectElement).value).toBe("")
    show("bows")
    expect((document.getElementById("bows-name-a") as HTMLInputElement).value).toBe("Warbow")
    show("breakdown")
    expect(document.getElementById("bow-card")?.textContent).toContain("1 of 3 (33.3%)")
    expect(document.querySelector("#bow-card dl")?.textContent).toContain("Arrows in one second (estimate)")
  })

  it("shows update progress on Settings", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("settings")
    inner(host).updateDetail = "Downloading the update…"
    send(host)
    expect(document.getElementById("main")?.textContent).toContain("Downloading the update…")
  })

  it("clears the Patches check when it ends with the same notes", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("patches")
    inner(host).patches.loading = true
    send(host)
    expect(document.getElementById("main")?.textContent).toContain("Checking…")
    inner(host).patches.loading = false
    send(host)
    expect(document.getElementById("main")?.textContent).not.toContain("Checking…")
  })

  it("adds a new character's log to the list", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("settings")
    writeFileSync(path.join(inner(host).settings.logDir, "eqlog_Zed_freeport.txt"), `${at(1)} hi\n`)
    invalidateLogList()
    send(host)
    expect(document.getElementById("main")?.textContent).toContain("Zed · freeport")
  })

  it("still paints a full snapshot that arrived while text was selected", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("alerts")
    const rule = { ...host.snapshot().alertRules[0], name: "Renamed while selected" }
    document.getSelection()?.selectAllChildren(document.querySelector("#main p") as Node)
    await host.command({ type: "save-alert", rule })
    send(host, true)
    send(host)
    expect(document.getElementById("main")?.textContent).not.toContain("Renamed while selected")
    document.getSelection()?.removeAllRanges()
    document.dispatchEvent(new Event("selectionchange"))
    expect(document.getElementById("main")?.textContent).toContain("Renamed while selected")
  })

  it("redraws the Procs sidebar when stance changes, and patches proc rows in place", async () => {
    const host = await start([
      `${at(0)} You have entered East Commonlands.`,
      `${at(1)} You slash a rat for 40 points of damage.`,
      `${at(2)} You hit a rat for 20 points of magic damage by Ember Lash.`
    ])
    show("procs")
    send(host, true)
    expect(document.querySelector("[data-proc]")).toBeTruthy()
    inner(host).ingestLine(`${at(3)} You assume a Defensive stance.`, true)
    send(host)
    expect(document.getElementById("app")?.textContent).toContain("Defensive")
    inner(host).ingestLine(`${at(3)} You hit a rat for 8 points of magic damage by Made Up Spark.`, true)
    send(host)
    const kept = document.querySelector("[data-proc='you:Ember Lash']")
    const spark = document.querySelector("[data-proc='you:Made Up Spark']")
    expect(kept).toBeTruthy()
    expect(spark).toBeTruthy()
    inner(host).ingestLine(`${at(4)} You hit a rat for 9 points of magic damage by Made Up Spark.`, true)
    send(host)
    expect(document.querySelector("[data-proc='you:Made Up Spark']")?.textContent).toContain("× 2")
    expect(document.querySelector("[data-proc='you:Ember Lash']")).toBe(kept)
    const details = document.querySelector<HTMLDetailsElement>("[data-proc='you:Made Up Spark']")
    expect(details).toBeTruthy()
    details!.open = true
    details!.dispatchEvent(new Event("toggle"))
    const edit = details!.querySelector("details")
    if (edit) edit.open = true
    inner(host).ingestLine(`${at(5)} You slash a rat for 12 points of damage.`, true)
    send(host)
    const opened = document.querySelector<HTMLDetailsElement>("[data-proc='you:Made Up Spark']")
    expect(opened).toBeTruthy()
    opened!.open = true
    opened!.dispatchEvent(new Event("toggle"))
    const editAgain = opened!.querySelector("details")
    if (editAgain) editAgain.open = true
    const save = [...document.querySelectorAll("button")].find((node) => node.textContent === "Save this proc")
    expect(save).toBeTruthy()
    commands.length = 0
    save!.click()
    expect(commands.some((message) => (message as { type?: string }).type === "set-proc")).toBe(true)
  })

  it("disables Reset on Current fight when the whole log is selected", async () => {
    const host = await start([
      `${at(0)} You have entered East Commonlands.`,
      `${at(1)} You slash a rat for 40 points of damage.`,
      `${at(2)} You hit a rat for 20 points of magic damage by Ember Lash.`
    ])
    await host.command({ type: "select-fight", id: "session" })
    send(host, true)
    show("procs")
    const reset = document.getElementById("proc-reset") as HTMLButtonElement
    expect(reset.disabled).toBe(true)
    expect(reset.getAttribute("aria-label")).toBe("Reset fight needs a selected fight")
  })

  describe("Procs in place", () => {
    const zone = `${at(0)} You have entered East Commonlands.`
    const slash = (sec: number) => `${at(sec)} You slash a rat for 40 points of damage.`
    const hit = (sec: number, name: string, damage = 20) => `${at(sec)} You hit a rat for ${damage} points of magic damage by ${name}.`
    const row = (name: string) => document.querySelector<HTMLDetailsElement>(`[data-proc='you:${name}']`)!
    const open = (node: HTMLDetailsElement) => {
      node.open = true
      node.dispatchEvent(new Event("toggle"))
    }
    const tick = (host: Host, ...lines: string[]) => {
      for (const line of lines) inner(host).ingestLine(line, true)
      send(host)
    }
    const scope = (name: string) => window.__setProcScope?.(name)

    /** Leave nothing open and the page off Procs, so the next log asks for its own scope. */
    afterEach(() => {
      for (const node of document.querySelectorAll<HTMLDetailsElement>("#proc-window details[open]")) {
        node.open = false
        node.dispatchEvent(new Event("toggle"))
      }
      scope("fight")
      show("meter")
    })

    it("leaves the loading text once an empty Session arrives", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash")])
      show("procs")
      scope("session")
      send(host)
      expect(document.getElementById("proc-window")?.textContent).toContain("No procs since app start or the last reset.")
    })

    it("says it is loading, not empty, until the picked scope arrives", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash")])
      show("procs")
      scope("fight")
      const api = window.lorekeeper!
      const tell = api.needProc
      let asked: ProcNeed = null
      api.needProc = (next) => { asked = next }
      try {
        scope("zone")
        expect(asked).toBe("zone")
        expect(document.getElementById("proc-window")?.textContent).toContain("Loading this view.")
      } finally {
        api.needProc = tell
      }
      procNeed = "zone"
      send(host)
      expect(row("Ember Lash")).toBeTruthy()
    })

    for (const name of ["fight", "zone", "session"]) {
      it(`matches a full redraw in the ${name} scope while cards, rows and order change`, async () => {
        const host = await start([zone, slash(1)])
        show("procs")
        scope(name)
        const steps = [
          [hit(2, "Ember Lash")],
          [slash(3)],
          [hit(4, "Made Up Spark", 90)],
          [`${at(5)} A rat resisted your Ember Lash!`],
          [`${at(6)} Your Bone Wand (Exaltation) feels alive with power.`],
          [hit(7, "Ember Lash", 300), slash(8)],
          [`${at(9)} You assume a Weapon Affinity stance.`, hit(9, "Ember Lash")],
          [`${at(10)} You begin casting Frost Shock.`, `${at(11)} A rat resisted your Frost Shock!`],
          [slash(12)]
        ]
        for (const lines of steps) {
          tick(host, ...lines)
          const live = document.getElementById("proc-window")!.outerHTML
          send(host, true)
          expect(live, lines.join(" / ")).toBe(document.getElementById("proc-window")!.outerHTML)
        }
      })
    }

    it("keeps the window and the other rows when a proc is new or moves up", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash", 50), hit(2, "Made Up Spark", 20)])
      show("procs")
      scope("zone")
      tick(host, slash(3))
      const page = document.getElementById("proc-window")
      const lash = row("Ember Lash")
      tick(host, hit(4, "Made Up Spark", 90))
      expect([...document.querySelectorAll<HTMLElement>("[data-proc]")].map((node) => node.dataset.proc)).toEqual(["you:Made Up Spark", "you:Ember Lash"])
      tick(host, hit(5, "Glass Needle", 1))
      expect(row("Glass Needle")).toBeTruthy()
      expect(document.getElementById("proc-window")).toBe(page)
      expect(row("Ember Lash")).toBe(lash)
    })

    it("opens a kept row with today's numbers", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash"), slash(7)])
      show("procs")
      scope("zone")
      tick(host, slash(11))
      const kept = row("Ember Lash")
      tick(host, slash(21))
      tick(host, slash(31))
      expect(row("Ember Lash")).toBe(kept)
      open(kept)
      expect(kept.textContent).toContain("1 time · 2.0 / min")
      expect(kept.textContent).toContain("1 · 2.0 / min · 30s")
    })

    it("keeps Save this proc working after every tick", async () => {
      const host = await start([zone, slash(1), hit(2, "Made Up Spark"), hit(2, "Ember Lash")])
      show("procs")
      scope("zone")
      open(row("Made Up Spark"))
      for (let sec = 3; sec < 12; sec++) {
        tick(host, sec % 3 ? slash(sec) : hit(sec, "Ember Lash"))
        const save = [...row("Made Up Spark").querySelectorAll("button")].find((node) => node.textContent === "Save this proc")
        commands.length = 0
        save!.click()
        expect(commands.map((message) => (message as Command).type), `second ${sec}`).toEqual(["set-proc"])
      }
    })

    it("sends only the picked scope, and only its section, on a combat tick", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash")])
      show("procs")
      scope("zone")
      send(host)
      inner(host).ingestLine(slash(3), true)
      const payload = send(host)
      if (!isSnapshotWire(payload)) throw new Error("expected a live tick")
      expect(payload.catalog).toBeUndefined()
      expect(payload.live.loot).toBeUndefined()
      expect(payload.live.procWindow?.zone).toHaveLength(1)
      expect(payload.live.procWindow?.session).toEqual([])
      show("meter")
      inner(host).ingestLine(slash(4), true)
      const closed = send(host)
      if (!isSnapshotWire(closed)) throw new Error("expected a live tick")
      expect(closed.live.procWindow).toBeUndefined()
    })

    it("resets a joined fight, and follows an undo of the join", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash"), slash(6), `${at(7)} You have slain a rat!`, slash(30), hit(31, "Ember Lash", 30), slash(36)])
      const ids = host.snapshot().fights.map((fight) => fight.id)
      expect(ids).toHaveLength(2)
      await host.command({ type: "merge-fights", ids })
      const joined = host.snapshot().fights[0]
      await host.command({ type: "select-fight", id: joined.id })
      show("procs")
      send(host, true)
      expect(host.snapshot().procWindow.fightAffinity).toEqual({ with: 0, without: 11000 })
      await host.command({ type: "reset-proc-window", view: "fight" })
      send(host, true)
      expect(document.getElementById("proc-window")?.textContent).toContain("No procs in this fight.")
      tick(host, hit(38, "Ember Lash", 5), slash(40))
      const window = host.snapshot().procWindow
      expect(window.fight?.map((proc) => [proc.fires, proc.damage])).toEqual([[1, 5]])
      expect([window.fightCombatMs, window.fightAffinity.without]).toEqual([4000, 4000])
      await host.command({ type: "split-fight", id: joined.id })
      expect(host.snapshot().procWindow.fight).toBeNull()
    })

    it("says the biggest hit is not known since Reset when the kept hits cannot tell", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash", 100), slash(6)])
      show("procs")
      send(host, true)
      await host.command({ type: "reset-proc-window", view: "fight" })
      send(host, true)
      for (let sec = 7; sec <= 27; sec++) tick(host, hit(sec, "Ember Lash", 10))
      open(row("Ember Lash"))
      expect(row("Ember Lash").textContent).toContain("Not known since Reset")
    })

    it("does not claim a 0% share where no share is known", async () => {
      const host = await start([zone, slash(1), hit(2, "Ember Lash")])
      show("procs")
      scope("zone")
      send(host)
      open(row("Ember Lash"))
      expect(row("Ember Lash").textContent).toContain("Landed")
      expect(row("Ember Lash").textContent).not.toContain("(0%)")
    })
  })

  it("sends a combat log only while Breakdown shows it", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`, `${at(1)} You slash a rat for 40 points of damage.`])
    let sec = 2
    const tick = () => {
      inner(host).ingestLine(`${at(sec)} You slash a rat for ${40 + sec++} points of damage.`, true)
      const payload = send(host)
      if (!isSnapshotWire(payload)) throw new Error("expected a live tick")
      expect([payload.live.meter.lines.length, payload.live.zoneDetail.lines.length]).toEqual([0, 0])
      const added = Boolean(payload.patch?.lines.add.length)
      return [added && payload.detail === "fight", added && payload.detail === "zone"]
    }
    show("meter")
    expect(tick()).toEqual([false, false])
    show("breakdown")
    expect(document.getElementById("main")?.textContent).toContain("2 lines.")
    expect(tick()).toEqual([true, false])
    window.__setBreakdown?.("zone")
    expect(tick()).toEqual([false, true])
    expectCurrent(host, "breakdown", "zone overall")
    show("settings")
    expect(tick()).toEqual([false, false])
    show("breakdown")
    expect(tick()).toEqual([false, true])
    expectCurrent(host, "breakdown", "back on zone overall")
    window.__setBreakdown?.("fight")
    expect(tick()).toEqual([true, false])
    expectCurrent(host, "breakdown", "back on this fight")
  })

  it("sends a loot line without the catalog, the logs, or the tells", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`, `${at(1)} Mira tells you, 'hello'`])
    show("drops")
    const stamp = host.catalogStamp
    inner(host).ingestLine(`${at(5)} --You have looted a Snake Fang from a moss snake's corpse.--`, true)
    const payload = send(host)
    expect(host.catalogStamp).not.toBe(stamp)
    if (!isSnapshotWire(payload)) throw new Error("expected a live tick")
    expect(payload.catalog).toBeUndefined()
    expect(payload.live.tells).toBeUndefined()
    expect(payload.live.loot?.length).toBe(1)
    expect(document.getElementById("main")?.textContent).toContain("Snake Fang")
    expectCurrent(host, "drops", "drops")
  })

  it("sends only the catalog sections that changed, there and back", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    show("patches")
    for (const loading of [true, false, true]) {
      inner(host).patches.loading = loading
      const payload = send(host)
      if (!isSnapshotWire(payload)) throw new Error("expected a live tick")
      expect(Object.keys(payload.catalog ?? {})).toEqual(["patches"])
      expect(document.getElementById("main")?.textContent?.includes("Checking…")).toBe(loading)
    }
  })

  it("scans the log folder once per interval, however many snapshots are built", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`])
    const { logDir } = inner(host).settings
    writeFileSync(path.join(logDir, "eqlog_Zed_freeport.txt"), `${at(1)} hi\n`)
    expect(listLogFiles(logDir, { now: Date.now() + LOG_SCAN_MS - 1000, maxAge: LOG_SCAN_MS })).toHaveLength(1)
    expect(listLogFiles(logDir, { now: Date.now() + LOG_SCAN_MS + 1000, maxAge: LOG_SCAN_MS })).toHaveLength(2)
  })

  it("holds a fight's lines on a live tick, but never under another fight", async () => {
    const host = await start([`${at(0)} You have entered East Commonlands.`, `${at(1)} You slash a rat for 40 points of damage.`])
    const first = host.snapshot()
    expect(first.meter.lines.length).toBe(1)
    const { hold } = decodeSnapshotWire(first)
    const tick = (snap: Snapshot) => decodeSnapshotWire(encodeSnapshotWire(snap, "s", false, { detail: null }), hold).snap
    expect(tick(first)?.meter.lines).toEqual(first.meter.lines)
    // Same mob, same zone, so the label cannot tell the two fights apart.
    const again = { ...first, meter: { ...first.meter, lines: [{ ...first.meter.lines[0], t: first.meter.lines[0].t + 60_000 }] } }
    expect(tick(again)?.meter.lines).toEqual([])
    const visit = { ...first, zoneDetail: { ...first.zoneDetail, lines: again.meter.lines } }
    expect(tick(visit)?.zoneDetail.lines).toEqual([])
  })

  for (const name of ["death-recap", "sebilis-solo", "karnors-refined", "farm-session", "loadout-compare", "spawn-camp"]) {
    it(`matches a full redraw on every tab while ${name} plays`, async () => {
      const lines = readFileSync(path.join(ROOT, "fixtures", `${name}.log`), "utf8").split(/\r?\n/).filter(Boolean)
      const cut = Math.max(1, Math.floor(lines.length / 10))
      const host = await start(lines.slice(0, cut))
      await host.command({ type: "set-compare", a: "session", b: null } as Command)
      send(host, true)
      const step = Math.max(1, Math.floor((lines.length - cut) / 48))
      for (let i = cut, n = 0; i < lines.length; i += step, n++) {
        const tab = TABS[n % TABS.length]
        show(tab)
        for (const line of lines.slice(i, i + step)) inner(host).ingestLine(line, true)
        send(host)
        expectCurrent(host, tab, `${name} line ${i} on ${tab}`)
      }
    }, 20000)
  }

  it("keeps the log on screen when rows went missing, and asks for a full snapshot", async () => {
    const hit = (sec: number) => `[Sat Jan 02 10:00:${String(sec).padStart(2, "0")} 2027] You slash a rat for ${100 + sec} points of damage.`
    const host = await start(["[Sat Jan 02 10:00:00 2027] You have entered East Commonlands.", hit(1), hit(2)])
    show("breakdown")
    send(host, true)
    expect(html()).toContain("102")
    const asked: Command[] = []
    const api = window.lorekeeper as unknown as { command: (cmd: Command) => Promise<{ ok: boolean }> }
    const before = api.command
    api.command = async (cmd) => (asked.push(cmd), { ok: true })
    try {
      inner(host).ingestLine(hit(3), false)
      feed.next(host.snapshot(), host, need) // Never delivered.
      inner(host).ingestLine(hit(4), false)
      const shown = html()
      send(host)
      expect(html()).toBe(shown)
      expect(asked).toEqual([{ type: "snapshot" }])
      feed.reset()
      send(host, true)
      expect(html()).not.toBe(shown)
    } finally {
      api.command = before
    }
  })

  it("copies an epic location, and a live hit does not redraw the steps", async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied.push(text) } } })
    const press = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("#main button")].find((node) => node.textContent === label)?.click()
    const host = await start(["[Tue Dec 08 20:00:00 2026] You have entered Neriak - Foreign Quarter.", "[Tue Dec 08 20:00:01 2026] You slash a rat for 10 points of damage."])
    show("epics")
    press("All classes")
    await host.command({ type: "set-epic-scope", scope: "all" })
    send(host, true)
    const chips = [...document.querySelectorAll<HTMLButtonElement>("#main .waypoint")]
    expect(new Set(chips.map((chip) => chip.closest(".step"))).size).toBe(29)
    expect(new Set(chips.map((chip) => chip.id)).size).toBe(chips.length)
    const chip = chips.find((node) => node.closest("li")?.textContent?.startsWith("Scout Vyrak")) as HTMLButtonElement
    chip.click()
    await Promise.resolve()
    await Promise.resolve()
    expect(copied).toEqual(["/way 248, 4204, 32"])
    expect(chip.textContent).toContain("Copied")
    inner(host).ingestLine("[Tue Dec 08 20:00:02 2026] You slash a rat for 25 points of damage.", true)
    send(host)
    expect(document.getElementById(chip.id)).toBe(chip)

    // A press must not reach the step's checkbox, and no key handler may swallow Enter or Space.
    const step = (id: string) => (document.getElementById(id) as HTMLElement).closest(".step") as HTMLElement
    const paladin = step("epic-step-paladin-7")
    const box = paladin.querySelector("input") as HTMLInputElement
    const inTitle = paladin.querySelector("h3 .waypoint") as HTMLButtonElement
    // The heading is a flex row, so the checkbox and one span must be its only children.
    expect([...(paladin.querySelector("h3") as HTMLElement).childNodes].map((node) => node.nodeName)).toEqual(["INPUT", "SPAN"])
    expect(paladin.querySelector("h3")?.textContent).toMatch(/^7\. Tell peasant woman in West Freeport at -190, -725 "I will take/)
    for (const key of ["Enter", " "]) {
      expect(inTitle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))).toBe(true)
      expect(inTitle.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }))).toBe(true)
    }
    inTitle.click()
    const inHow = step("epic-step-shadow-knight-3").querySelector(":scope > p .waypoint") as HTMLButtonElement
    inHow.click()
    await Promise.resolve()
    await Promise.resolve()
    expect(copied.slice(1)).toEqual(["/way -190, -725", "/way 565, 63"])
    expect(box.checked).toBe(false)

    // A real change to the step data does redraw, with the new location.
    const guides = (host as unknown as { guides: { class: string; steps: { n: number; bullets?: string[] }[] }[]; epicCache: unknown })
    const vyrak = guides.guides.find((guide) => guide.class === "Beastlord")?.steps.find((row) => row.n === 6)
    if (vyrak) vyrak.bullets = ["Scout Vyrak (1, 2, 3)"]
    guides.epicCache = null
    send(host, true)
    const moved = document.getElementById(chip.id) as HTMLButtonElement
    expect(moved).not.toBe(chip)
    expect(moved.getAttribute("aria-label")).toBe("Copy /way 1, 2, 3")
    press("Your classes")
  })
})
