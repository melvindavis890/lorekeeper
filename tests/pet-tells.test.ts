import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { evaluateAlerts, type AlertContext, type AlertRule } from "../src/shared/alerts"
import { parseLine } from "../src/shared/parse"
import {
  looksLikeGeneratedPetName,
  looksLikeAmbiguousPetReply,
  looksLikePetName,
  looksLikePetResponse,
  normalizeHiddenTellSenders,
  shouldHideTell
} from "../src/shared/petTells"
import { TellBook, visibleTellView } from "../src/shared/tells"

const ROOT = path.join(__dirname, "..")
const stamp = (body: string, time = "18:00:00") => `[Wed Dec 16 ${time} 2026] ${body}`

const GENERATED = [
  "Gobecker",
  "Geker",
  "Gabon",
  "Jonakabob",
  "Xabeker",
  "Gonekn",
  "Goban",
  "Jonartik",
  "Gabaner",
  "Jasaner",
  "Konartik",
  "Lastik",
  "Vebtik",
  "Ventik",
  "Xobartik",
  "Xonarab",
  "Zabekn",
  "Zeber",
  "Zibober",
  "Kebaner",
  "Gabektik",
  "Genann",
  "Gonanab",
  "Jabobtik",
  "Janer",
  "Jann",
  "Jantik",
  "Jibtik",
  "Jonn",
  "Labobtik",
  "Lantik",
  "Lekn",
  "Lonarn",
  "Ltik",
  "Vabab",
  "Xenanab",
  "Xober",
  "Zobn",
  "Jonarer",
  "Vaser",
  "Xeker"
]

const PLAYERS = [
  "Mira",
  "Rahh",
  "Soandso",
  "Guard",
  "Bob",
  "Alice",
  "Carol",
  "Dave",
  "Jenna",
  "Goran",
  "Xander",
  "Lara",
  "Kara",
  "Victor",
  "Zane",
  "Kevin",
  "Luna",
  "Jaina",
  "Vectron",
  "Jason",
  "Johnny",
  "Larry",
  "Xavier",
  "Zelda",
  "Gordon",
  "Jasper",
  "Janet",
  "Ganon",
  "Konan",
  "Kenan",
  "Laser",
  "Jean",
  "Joan",
  "Jonas",
  "Leon",
  "Leann",
  "Lian",
  "Zion",
  "Jian",
  "Gian",
  "Joker",
  "Laker",
  "Jenn",
  "Jenner",
  "Janek",
  "Konner",
  "Jonner",
  "Keenan",
  "Keener",
  "Koerner",
  "Jonason",
  "Jerabek",
  "Kanarek",
  "Jonarek",
  "Vanarek",
  "Janarek",
  "Jonasan",
  "Lebaron",
  "Koerber",
  "Goerner"
]

const RESPONSES = [
  "Attacking a rat Master.",
  "Following you, Master.",
  "Guarding with my life...",
  "Sorry, Master..calming down.",
  "As you wish, oh great one.",
  "At your service Master.",
  "Taunting attackers, Master.",
  "No longer taunting attackers, Master.",
  "Changing position, Master.",
  "Sitting down, Master.",
  "Standing up, Master.",
  "Not casting spells, Master.",
  "I am unable to wake froglok krup knight, Master."
]

function bookFrom(lines: string[]): TellBook {
  const book = new TellBook()
  for (const line of lines) book.note(parseLine(line))
  return book
}

function tellRule(): AlertRule {
  return {
    id: "tell",
    name: "Tell",
    enabled: true,
    trigger: { type: "tell" },
    action: "both",
    sound: "chime",
    speech: "Tell from {from}. {message}",
    voice: "",
    rate: 1,
    volume: 80,
    cooldownSec: 0
  }
}

function ctx(partial: Partial<AlertContext> & Pick<AlertContext, "body">): AlertContext {
  return {
    event: null,
    fadedBuffs: [],
    knownBuffs: new Set<string>(),
    zoneKind: null,
    now: 1_700_000_000_000,
    lastFired: new Map(),
    masterVolume: 100,
    ...partial
  }
}

describe("pet tell matching", () => {
  it("matches distinctive longer classic generated pet names from logs, wiki lists, and the reported examples", () => {
    for (const name of GENERATED.filter((row) => row.length >= 7)) expect(looksLikeGeneratedPetName(name), name).toBe(true)
    expect(looksLikeGeneratedPetName("Xabeker")).toBe(true)
    expect(looksLikeGeneratedPetName("Jonartik")).toBe(true)
    expect(looksLikeGeneratedPetName("Gobecker")).toBe(true)
    expect(looksLikeGeneratedPetName("Jonakabob")).toBe(true)
  })

  it("does not hide ordinary or short player-like names on the name alone", () => {
    const prefs = { hidePetTells: true, hiddenTellSenders: [] as string[] }
    for (const name of PLAYERS) {
      expect(looksLikeGeneratedPetName(name), name).toBe(false)
      expect(shouldHideTell({ partner: name, from: name, direction: "in", message: "rez please?" }, prefs), name).toBe(false)
    }
    // These parse as generated pet names, but a player can have them. Only a pet line hides them.
    for (const name of ["Lebanon", "Zenober", "Janeker", "Vonober"]) {
      expect(looksLikeGeneratedPetName(name), name).toBe(true)
      expect(shouldHideTell({ partner: name, from: name, direction: "in", message: "rez please?" }, prefs), name).toBe(false)
      expect(shouldHideTell({ partner: name, from: "You", direction: "out", message: "omw" }, prefs), name).toBe(false)
      expect(shouldHideTell({ partner: name, from: name, direction: "in", message: "Following you, Master." }, prefs), name).toBe(true)
    }
    expect(looksLikePetName("Mira")).toBe(false)
    expect(looksLikePetName("a guard")).toBe(false)
    expect(shouldHideTell({ partner: "Joan", from: "Joan", direction: "in", message: "rez please?" }, prefs)).toBe(false)
  })

  it("matches possessive pets and default summoned-pet labels", () => {
    expect(looksLikePetName("Rahh's warder")).toBe(true)
    expect(looksLikePetName("Rahh`s warder")).toBe(true)
    expect(looksLikePetName("Water Elemental")).toBe(true)
    expect(looksLikePetName("Pendril's Animation")).toBe(true)
  })

  it("matches standard pet response lines and leaves player chat alone", () => {
    for (const line of RESPONSES) expect(looksLikePetResponse(line), line).toBe(true)
    expect(looksLikePetResponse("omw")).toBe(false)
    expect(looksLikePetResponse("I am temporarily Away From Keyboard.")).toBe(false)
    expect(looksLikePetResponse("meet me at the bank, Master.")).toBe(false)
    expect(looksLikePetResponse("Following you")).toBe(false)
    expect(looksLikePetResponse("I am unable to wake froglok jin shaman, Master.")).toBe(true)
    expect(looksLikePetResponse("That is not a legal target.")).toBe(false)
    expect(looksLikePetResponse("I beg forgiveness, Master. That is not a legal target.")).toBe(true)
    expect(looksLikeAmbiguousPetReply("That is not a legal target.")).toBe(true)
    expect(looksLikeAmbiguousPetReply("I beg forgiveness, Master.")).toBe(true)
    expect(looksLikeAmbiguousPetReply("I beg forgiveness, Master. That is not a legal target.")).toBe(false)
  })

  it("does not hide ambiguous pet-like lines from ordinary players", () => {
    const prefs = { hidePetTells: true, hiddenTellSenders: [] as string[] }
    expect(shouldHideTell({ partner: "Mira", from: "Mira", direction: "in", message: "That is not a legal target." }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Joan", from: "Joan", direction: "in", message: "I beg forgiveness, Master." }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Mira", from: "Mira", direction: "in", message: "I beg forgiveness, Master. That is not a legal target." }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Labn", from: "Labn", direction: "in", message: "That is not a legal target." }, { ...prefs, knownPets: ["Labn"] })).toBe(true)
    expect(shouldHideTell({ partner: "Xabeker", from: "Xabeker", direction: "in", message: "That is not a legal target." }, prefs)).toBe(true)
  })

  it("hides short confirmed pets and their replies without hiding real players", () => {
    const prefs = { hidePetTells: true, hiddenTellSenders: [] as string[], knownPets: ["Labn", "Lobekn", "Vonober"] }
    expect(looksLikeGeneratedPetName("Labn")).toBe(false)
    expect(looksLikeGeneratedPetName("Lobekn")).toBe(false)
    expect(looksLikeGeneratedPetName("Vonober")).toBe(true)
    expect(shouldHideTell({ partner: "Labn", from: "Labn", direction: "in", message: "I am unable to wake froglok krup knight, Master." }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Lobekn", from: "Lobekn", direction: "in", message: "I am unable to wake a rat, Master." }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Labn", from: "Labn", direction: "in", message: "hello" }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Joan", from: "Joan", direction: "in", message: "rez please?" }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Vectron", from: "Vectron", direction: "in", message: "inc" }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Rahh", from: "Rahh", direction: "in", message: "ready" }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Labn", from: "Labn", direction: "in", message: "hello" }, { ...prefs, hidePetTells: false })).toBe(false)
  })

  it("hides a tell when the sender is a pet or the line is a pet reply", () => {
    const prefs = { hidePetTells: true, hiddenTellSenders: [] as string[] }
    expect(shouldHideTell({ partner: "Xabeker", from: "Xabeker", direction: "in", message: "Following you, Master." }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Fang", from: "Fang", direction: "in", message: "Guarding with my life..." }, prefs)).toBe(true)
    expect(shouldHideTell({ partner: "Mira", from: "Mira", direction: "in", message: "omw" }, prefs)).toBe(false)
    expect(shouldHideTell({ partner: "Xabeker", from: "Xabeker", direction: "in", message: "Following you, Master." }, { ...prefs, hidePetTells: false })).toBe(false)
  })
})

describe("tell hide prefs", () => {
  const lines = [
    stamp("Mira tells you, 'omw'", "18:00:01"),
    stamp("Xabeker tells you, 'Following you, Master.'", "18:00:02"),
    stamp("Fang tells you, 'Guarding with my life...'", "18:00:03"),
    stamp("You told Mira, 'meet at the bank'", "18:00:04"),
    stamp("Soandso told you, 'I am temporarily Away From Keyboard.'", "18:00:05")
  ]

  it("filters pet tells from the visible view and restores them when the toggle is off", () => {
    const view = bookFrom(lines).view()
    expect(view.messages).toHaveLength(5)
    const hidden = visibleTellView(view, { hidePetTells: true, hiddenTellSenders: [] })
    expect(hidden.messages.map((row) => row.partner)).toEqual(["Mira", "Mira", "Soandso"])
    expect(hidden.threads.map((row) => row.name)).toEqual(["Soandso", "Mira"])
    const shown = visibleTellView(view, { hidePetTells: false, hiddenTellSenders: [] })
    expect(shown.messages).toHaveLength(5)
    expect(shown.messages.map((row) => row.message)).toEqual(view.messages.map((row) => row.message))
  })

  it("hides a custom sender case-insensitively without dropping the stored tells", () => {
    const view = bookFrom(lines).view()
    const hidden = visibleTellView(view, { hidePetTells: false, hiddenTellSenders: ["mira"] })
    expect(hidden.messages.map((row) => row.partner)).toEqual(["Xabeker", "Fang", "Soandso"])
    expect(view.messages).toHaveLength(5)
    expect(normalizeHiddenTellSenders([" Mira ", "mira", "", 3, "Fang"])).toEqual(["Mira", "Fang"])
  })
})

describe("pet tell alerts", () => {
  it("suppresses tell alerts for pet replies and hidden senders", () => {
    const rule = tellRule()
    const pet = parseLine(stamp("Xabeker tells you, 'Following you, Master.'"))
    expect(pet).toMatchObject({ kind: "tell", from: "Xabeker" })
    expect(evaluateAlerts([rule], ctx({ body: pet!.raw, event: pet, suppressTell: true }))).toEqual([])
    const player = parseLine(stamp("Mira tells you, 'omw'"))
    expect(evaluateAlerts([rule], ctx({ body: player!.raw, event: player }))[0].speech).toBe("Tell from Mira. omw")
    expect(evaluateAlerts([rule], ctx({ body: "Fang tells you, 'Sitting down, Master.'", suppressTell: true }))).toEqual([])
    const joan = parseLine(stamp("Joan tells you, 'rez please?'"))
    expect(joan).toMatchObject({ kind: "tell", from: "Joan", message: "rez please?" })
    expect(shouldHideTell({ partner: "Joan", from: "Joan", direction: "in", message: "rez please?" }, { hidePetTells: true, hiddenTellSenders: [] })).toBe(false)
    expect(evaluateAlerts([rule], ctx({ body: joan!.raw, event: joan }))[0].speech).toBe("Tell from Joan. rez please?")
  })
})

describe("tell hide settings", () => {
  it("defaults hide pet tells on, persists the toggle and hidden senders, and keeps the log book intact", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-pet-tells-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const userData = path.join(dir, "user")
    mkdirSync(userData)
    writeFileSync(log, [
      stamp("You have entered East Commonlands.", "18:00:00"),
      stamp("Mira tells you, 'omw'", "18:00:01"),
      stamp("Xabeker tells you, 'Following you, Master.'", "18:00:02"),
      stamp("Fang tells you, 'Sitting down, Master.'", "18:00:03"),
      stamp("Guard tells you, 'halt'", "18:00:04")
    ].join("\n") + "\n")
    const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().hidePetTells).toBe(true)
    expect(host.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Mira", "Guard"])

    await host.command({ type: "set-hide-pet-tells", on: false })
    expect(host.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Mira", "Xabeker", "Fang", "Guard"])

    await host.command({ type: "hide-tell-sender", name: "Guard" })
    await host.command({ type: "hide-tell-sender", name: "guard" })
    expect(host.snapshot().hiddenTellSenders).toEqual(["Guard"])
    expect(host.snapshot().tells.threads.map((row) => row.name)).toEqual(["Fang", "Xabeker", "Mira"])

    host.flushSettings()
    const saved = JSON.parse(readFileSync(path.join(userData, "settings.json"), "utf8")) as {
      hidePetTells: boolean
      hiddenTellSenders: string[]
    }
    expect(saved.hidePetTells).toBe(false)
    expect(saved.hiddenTellSenders).toEqual(["Guard"])
    host.close()

    const again = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
    await again.start()
    await again.whenIdle()
    expect(again.snapshot().hidePetTells).toBe(false)
    expect(again.snapshot().hiddenTellSenders).toEqual(["Guard"])
    expect(again.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Mira", "Xabeker", "Fang"])

    await again.command({ type: "unhide-tell-sender", name: "GUARD" })
    await again.command({ type: "set-hide-pet-tells", on: true })
    expect(again.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Mira", "Guard"])
    again.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("does not fire a tell alert for a hidden pet reply while the toggle is on", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-pet-alert-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const userData = path.join(dir, "user")
    mkdirSync(userData)
    writeFileSync(log, stamp("You have entered East Commonlands.") + "\n")
    writeFileSync(path.join(userData, "settings.json"), JSON.stringify({
      alertRules: [tellRule()],
      hidePetTells: true
    }))
    const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const inner = host as unknown as { ingestLine: (line: string, alert: boolean) => void }
    inner.ingestLine(stamp("Xabeker tells you, 'Following you, Master.'", "18:00:01"), true)
    expect(host.snapshot().alertTick.plays).toEqual([])
    inner.ingestLine(stamp("Mira tells you, 'omw'", "18:00:02"), true)
    expect(host.snapshot().alertTick.plays[0]?.speech).toBe("Tell from Mira. omw")
    await host.command({ type: "hide-tell-sender", name: "Mira" })
    inner.ingestLine(stamp("Mira tells you, 'here'", "18:00:03"), true)
    expect(host.snapshot().alertTick.plays[0]?.speech).toBe("Tell from Mira. omw")
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("hides short confirmed pet tells after /pet leader without hiding player chat", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-short-pets-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const userData = path.join(dir, "user")
    mkdirSync(userData)
    const lines = [
      stamp("You have entered The Ruins of Sebilis.", "18:00:00"),
      stamp("Labn says, 'My leader is Rahh.'", "18:00:01"),
      stamp("Lobekn says, 'My leader is Rahh.'", "18:00:02"),
      stamp("Vonober says, 'My leader is Rahh.'", "18:00:03"),
      stamp("Labn tells you, 'I am unable to wake froglok krup knight, Master.'", "18:00:04"),
      stamp("Lobekn tells you, 'I am unable to wake froglok jin shaman, Master.'", "18:00:05"),
      stamp("Vonober tells you, 'Attacking froglok krup knight Master.'", "18:00:06"),
      stamp("Joan tells you, 'rez please?'", "18:00:07"),
      stamp("Vectron tells you, 'inc'", "18:00:08")
    ]
    writeFileSync(log, `${lines.join("\n")}\n`)
    const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
    const crlfDir = mkdtempSync(path.join(os.tmpdir(), "chron-short-pets-crlf-"))
    const crlfLog = path.join(crlfDir, "eqlog_Rahh_freeport.txt")
    const crlfUser = path.join(crlfDir, "user")
    mkdirSync(crlfUser)
    writeFileSync(crlfLog, `${lines.join("\r\n")}\r\n`)
    const crlfHost = new Host({ userData: crlfUser, dataDir: path.join(ROOT, "data"), logPath: crlfLog, network: false })
    try {
      await host.start()
      await host.whenIdle()
      expect(host.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Joan", "Vectron"])
      await crlfHost.start()
      await crlfHost.whenIdle()
      expect(crlfHost.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Joan", "Vectron"])
    } finally {
      host.close()
      crlfHost.close()
      rmSync(dir, { recursive: true, force: true })
      rmSync(crlfDir, { recursive: true, force: true })
    }
  })
})
