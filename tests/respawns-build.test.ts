import { describe, expect, it } from "vitest"
// @ts-expect-error A plain script with no types.
import { buildCatalog, parseRespawn, saidRespawn } from "../scripts/build-respawns.mjs"

interface Row { name: string; zones: string[]; seconds: number | null; variance?: number; never?: boolean; named?: boolean; wiki?: string; placeholders?: string[]; shares?: string[] }

const page = (fields: Record<string, string>, after = "") =>
  `{{Kunark Era}}\n{{Namedmobpage\n\n${Object.entries(fields).map(([key, value]) => `| ${key.padEnd(17)} = ${value}`).join("\n")}\n\n}}\n${after}`
const mob = (name: string, zone: string, description = "", more: Record<string, string> = {}, after = "") =>
  page({ name, zone: zone && `[[${zone}]]`, ...more, description }, after)
const build = (npcs: Record<string, string>, more: object = {}): { zones: { zone: string; seconds: number }[]; mobs: Row[] } => buildCatalog({ npcs, ...more })
const only = (text: string, title = "Some Page") => build({ [title]: text }).mobs[0]
const find = (rows: Row[], name: string) => rows.find((row) => row.name === name)

describe("one respawn time", () => {
  it.each([
    ["6m40s", 400], ["6m 40s", 400], ["72sec", 72], ["18m", 1080], ["22-minute", 1320], ["29.0 min", 1740], ["2:45h", 9900],
    ["6 min 40 sec}}", 400], ["21 minutes and 30 seconds", 1290], ["Triggered, 14:45", 885], ["10M;40S", 640],
    ["Triggered for quest or ~2 hours for normal version", 7200], ["In excess of 14 minutes in a instanced regular zone", 840],
    ["9 mins; orc pawn as PH.", 540], ["7 min 45 sec", 465], ["<s>9:00</s> 8:00", 480], ["8:00:00", 28800]
  ])("reads %s", (raw, seconds) => expect(parseRespawn(raw)?.seconds).toBe(seconds))

  it("stores a range as its middle, give or take half", () => {
    expect(parseRespawn("6.5 minutes - 11.9 minutes")).toEqual({ seconds: 552, variance: 162 })
    expect(parseRespawn("6 to 8 minutes")).toEqual({ seconds: 420, variance: 60 })
    expect(parseRespawn("84 - 86 hours")).toEqual({ seconds: 306000, variance: 3600 })
    expect(parseRespawn("7 days +/- 8 hours")).toEqual({ seconds: 604800, variance: 28800 })
  })

  it.each(["", "?", "Unknown", "Triggered", "N/A", "Night", "12am", "0:06 (six seconds)", "(2155, 1589, -37)", "Ultra Rare"])("has no time for %j", (raw) => expect(parseRespawn(raw)).toBeNull())
})

describe("a respawn time in the page text", () => {
  it.each([
    ["20 minute respawn timer", 1200], ["Two hour respawn time. He will cast heals.", 7200], ["6m40sec spawn time. Quads.", 400],
    ["Has a 22-minute respawn.", 1320], ["29.0 min respawn.", 1740], ["6:40 minute spawn timer.", 400], ["With a 6:40 respawn time, Mojax is easy", 400],
    ["This guard is on a 6 minute timer.", 360], ["Paths in an L on about a 20 minute timer.", 1200], ["Respawns every 3 hours.", 10800],
    ["Spawns about every 6 minutes up hill", 360], ["Spawn timer is 18 minutes and 40 seconds. Will flee.", 1120], ["Respawn: 18.5 minutes", 1110],
    ["Respawn Time: 20 min.", 1200], ["He is on a 6 minute repop, so just kill her", 360], ["6 minute 40 second respawn.", 400], ["7ish minute spawn", 420],
    ["22 Min 00 Sec Resp", 1320], ["'''Respawn time:''' 6 minutes and 40 seconds.", 400], ["Re-spawn time 16 minutes 30 seconds", 990],
    ["Respawn time seems to be ~6-8 hours.", 25200], ["She is on a 78 second spawn cycle with a lion ph.", 78]
  ])("reads %s", (text, seconds) => expect(saidRespawn(text, "Some Mob")?.seconds).toBe(seconds))

  it.each([
    "He despawns after 15 minutes.", "Despawn timer is 20 minutes.", "Spawns at 8pm, despawns at 8am.", "Placeholder is centaur foal (always) on 32 min timer.",
    "PH is a kobold on a 9 minute respawn timer.", "The placeholder is on a six minute respawn timer.", "54 minute timer on PH.", "Spawns 3 orcs. Hits for 40 min 10.",
    "The standard respawn rate does not use the 6:40 minute spawn like the others.", "It can take even longer than the 70:10 normal respawn time.", "These weaker goblins have a much faster spawn time of about 2 minutes.",
    "Respawn time unclear (multiple in 1 day confirmed).", "About a 6 minute 30 second respawn on the Emissary that spawns Rodrick.", "One in the temple is a placeholder for Modani on a 40 minute spawn timer."
  ])("leaves out %s", (text) => expect(saidRespawn(text, "Some Mob")).toBeNull())

  it("takes a placeholder sentence that names the mob too", () => {
    expect(saidRespawn("Skeletal Warlord and placeholders (Skeletal Guardian and Drolvarg Sentry) have 27min respawn timers.", "skeletal warlord")?.seconds).toBe(1620)
    expect(saidRespawn("PH is a Mistmoore guard, 22-minute respawn.", "Xicotl")?.seconds).toBe(1320)
  })

  it.each([
    ["Given the 28 minute respawn time in Lower Guk, there are 3 PH pops.", 1680], ["PH is 'a goblin' respawn time is ~12 minutes", 720], ["Her/PH spawn time is about 14 min.", 840],
    ["Found with other goo as placeholders and a 12 minute respawn time.", 720], ["The respawn is also slightly faster than the rest of the zone at exactly 5:00.", 300]
  ])("gives the mob the time in: %s", (text, seconds) => expect(saidRespawn(text, "Some Mob")?.seconds).toBe(seconds))

  it("passes over another mob's time for its own", () => {
    expect(saidRespawn("Lynuga is the other source of this faction, but at a 2 hour respawn so Bugglegupp could be faster with a 6m40s respawn.", "Bugglegupp")?.seconds).toBe(400)
  })

  it("does not take the time of the mob to look for", () => {
    expect(saidRespawn("Find the one with a 20 minute respawn time - that is your PH.", "Some Mob")).toBeNull()
    expect(saidRespawn("Placeholder respawn is an amazingly short 72 seconds.", "Some Mob")).toBeNull()
  })

  it("does not take a placeholder of the same kind for the mob", () => {
    expect(saidRespawn("His PH is a froglok vis shaman on a 8m30s respawn.", "a froglok nokta shaman")).toBeNull()
  })

  it("skips the placeholder's time and takes the mob's own", () => {
    expect(saidRespawn("Placeholder is a rat on a 5 minute timer. Respawn time is 20 minutes.", "Some Mob")?.seconds).toBe(1200)
  })
})

describe("respawn fields", () => {
  it.each(["respawn_time", "Respawn Time", "Spawn Timer", "spawn_timer", "Spawn Time", "respawn", "Respawn", "respawn timer", "respawn_timer", "Timer"])("reads the field %s", (name) => {
    expect(only(mob("Bandl McMarrin", "Everfrost Peaks", "Great exp", { [name]: "6:40" }))).toMatchObject({ seconds: 400, wiki: "6:40" })
  })

  it("strips a second field on the same line, and closing braces", () => {
    expect(only(`${mob("fire goblin bartender", "Solusek's Eye").replace(/\n\n}}\n$/, "")}\n|respawn_timer=|respawn_time=8 minutes}}\n`)).toMatchObject({ seconds: 480, wiki: "8 minutes" })
  })

  it.each(["", "?", "Triggered", "See description", "See Below", "[[Triggered]]"])("looks in the text when the field says %j", (raw) => {
    const row = only(mob("Trunt", "Mines of Nurga", "Trunt has no faction.  Respawns every 3 hours.", { respawn_time: raw }))
    expect(row.seconds).toBe(10800)
    expect(row.never).toBeUndefined()
  })

  it("reads a time under the location", () => {
    expect(only(page({ name: "Cave Bat Lord", zone: "[[The Warrens]]", location: "100% @ (-107, 801)\n'''Respawn Timer''': 48 minutes", AC: "202" }))).toMatchObject({ seconds: 2880 })
  })

  it("puts respawn_time ahead of the other names", () => {
    expect(only(mob("a tundra yeti", "Dreadlands", "", { "Respawn time": "6min", respawn_time: "16:00 minutes" }))).toMatchObject({ seconds: 960 })
  })

  it("reads text after the template", () => {
    expect(only(mob("Some Mob", "Kaesora", "", {}, "\n6 minute respawn.\n"))).toMatchObject({ seconds: 360 })
  })

  it.each(["N/A (raid boss)", "Never respawns, only appears in Raid instances", "Spawns once per raid instance", "Triggered"])("marks %s as never", (raw) => {
    expect(only(mob("Some Boss", "Kaesora", "", { respawn_time: raw }))).toMatchObject({ seconds: null, never: true, wiki: raw })
  })

  it("keeps the wiki wording of a range", () => {
    expect(only(mob("Recfek Shralok", "Highpass Hold", "", { "Respawn Time": "6.5 minutes - 11.9 minutes" }))).toMatchObject({ seconds: 552, variance: 162, wiki: "6.5 minutes - 11.9 minutes" })
  })

  it("gives each zone its own time", () => {
    const rows = build({
      "Strathbone spider": page({ name: "strathbone spider", zone: "[[Kaesora]], [[Temple of Droga]], [[Mines of Nurga]]", respawn_time: "Kaesora: 18:00, Temple of Droga: 20:30, Mines of Nurga: 20:30" }),
      "A Crystal Spider": page({ name: "a crystal spider", zone: "[[Thurgadin]], [[Skyshrine]]", respawn_time: "Skyshrine: 3hours\nThurgadin: 7mins" }),
      "A Treant": page({ name: "a treant", zone: "[[Southern Karana]], [[Western Plains of Karana]]", respawn_time: "4 min (South Karana) - 6 min 30 sec (West Karana)" })
    }).mobs
    const times = (name: string) => rows.filter((row) => row.name === name).flatMap((row) => row.zones.map((zone) => [zone, row.seconds])).sort()
    expect(times("strathbone spider")).toEqual([["Kaesora", 1080], ["Mines of Nurga", 1230], ["Temple of Droga", 1230]])
    expect(times("a crystal spider")).toEqual([["Skyshrine", 10800], ["Thurgadin", 420]])
    expect(times("a treant")).toEqual([["Southern Karana", 240], ["Western Plains of Karana", 390]])
  })
})

describe("which mobs are kept", () => {
  it("keeps lowercase and The names, and drops trash and guards that say nothing", () => {
    const rows = build({
      "Crypt Caretaker": mob("crypt caretaker", "Old Sebilis", "20 minute respawn timer"),
      "Blood of Chottal": mob("blood of chottal", "Old Sebilis"),
      "The Crypt Keeper": mob("The Crypt Keeper", "Howling Stones"),
      "A bat": mob("a bat", "Kaesora"),
      "An orc": mob("an orc", "Kaesora", "6 minute respawn."),
      "Guard Bob": mob("Guard Bob", "Kaesora"),
      "Guard Lancel": mob("Guard Lancel", "Kaesora", "Spawn timer 18m 30s.")
    }).mobs
    expect(rows.map((row) => [row.name, row.seconds, row.named])).toEqual([
      ["an orc", 360, undefined], ["blood of chottal", null, true], ["crypt caretaker", 1200, true], ["Guard Lancel", 1110, true], ["The Crypt Keeper", null, true]
    ])
  })

  it("keeps a placeholder but does not call common trash named", () => {
    const rows = build({ "Orc pawn": mob("orc pawn", "Crushbone"), "Ambassador DVinn": mob("Ambassador Dvinn", "Crushbone", "Placeholder is [[orc pawn]].") }).mobs
    expect(find(rows, "orc pawn")).toEqual({ name: "orc pawn", zones: ["Crushbone"], seconds: null })
    expect(find(rows, "Ambassador Dvinn")).toMatchObject({ named: true, placeholders: ["orc pawn"] })
  })

  it("prefers the page title when the name field belongs to another page or was never filled in", () => {
    const rows = build({
      "Deputy Alltin": mob("Deputy Alltin", "Rivervale"),
      "Deputy Tizzin": mob("Deputy Alltin", "Rivervale"),
      "Grendig (NPC)": mob("NPC_Name", "Rivervale"),
      "Arch Duke Latol": mob("Arch Duke Iatol", "Old Sebilis")
    }).mobs
    expect(rows.map((row) => row.name)).toEqual(["Arch Duke Iatol", "Deputy Alltin", "Deputy Tizzin", "Grendig"])
  })

  it("joins two pages for the same mob", () => {
    expect(build({ "Bob (1)": mob("Bob", "Kaesora"), "Bob (2)": mob("Bob", "Kaesora", "6 minute respawn.") }).mobs).toMatchObject([{ name: "Bob", seconds: 360 }])
  })
})

describe("placeholders", () => {
  it("follows a redirect and reads PHer", () => {
    const rows = build({
      "Arch Duke Latol": mob("Arch Duke Iatol", "Old Sebilis", "Spawns in the NW room."),
      "Skeletal duke": mob("skeletal duke", "Old Sebilis", "Placeholder for [[Arch Duke Iatol]]."),
      "Baron Yosig": mob("Baron Yosig", "Old Sebilis", "Spawns at (-1425, 27) with [[skeletal baron]] as PHer."),
      "Skeletal baron": mob("skeletal baron", "Old Sebilis"),
      "Lynuga": mob("Lynuga", "Old Sebilis", "No known PHer, not even [[skeletal baron]].")
    }, { redirects: { "Arch Duke Iatol": "Arch Duke Latol" } }).mobs
    expect(find(rows, "Arch Duke Iatol")?.placeholders).toEqual(["skeletal duke"])
    expect(find(rows, "Baron Yosig")?.placeholders).toEqual(["skeletal baron"])
    expect(find(rows, "Lynuga")?.placeholders).toBeUndefined()
  })

  it("matches a one-word name with no link", () => {
    const rows = build({ Xalgoz: mob("Xalgoz", "Kaesora"), "Guardian Of Xalgoz": mob("guardian of Xalgoz", "Kaesora", "The Guardian that can spawn as a placeholder for Xalgoz seems to always be max level.") }).mobs
    expect(find(rows, "Xalgoz")?.placeholders).toEqual(["guardian of Xalgoz"])
  })

  it("takes trash that shares a spawn as a placeholder, and lists named mobs that share one apart", () => {
    const rows = build({
      "A revenant": mob("a revenant", "Old Sebilis"),
      "Commander Yarik": mob("Commander Yarik", "Old Sebilis", "Can randomly spawn in place of [[a revenant]]."),
      "A Cyclops": mob("a cyclops", "Old Sebilis", "This cyclops also shares a spawn with [[Gnashmaw]]."),
      Gnashmaw: mob("Gnashmaw", "Old Sebilis"),
      Entalon: mob("Entalon", "Old Sebilis", "Shares a spawn with [[Gylton]]."),
      Gylton: mob("Gylton", "Old Sebilis", "Same spawn point as Entalon.")
    }).mobs
    expect(find(rows, "Commander Yarik")?.placeholders).toEqual(["a revenant"])
    expect(find(rows, "Gnashmaw")?.placeholders).toEqual(["a cyclops"])
    expect(find(rows, "Entalon")).toMatchObject({ shares: ["Gylton"] })
    expect(find(rows, "Gylton")).toMatchObject({ shares: ["Entalon"] })
    expect(find(rows, "Entalon")?.placeholders).toBeUndefined()
  })
})

describe("a shared spawn", () => {
  it("does not take the place it is in for a mob that shares it", () => {
    const rows = build({ "An Ogre Shamaness": mob("an ogre shamaness", "Rathe Mountains", "Shares a spawn cycle with the ogre priestess at Chief Goonda."), "Chief Goonda": mob("Chief Goonda", "Rathe Mountains") }).mobs
    expect(rows).toEqual([{ name: "Chief Goonda", zones: ["Rathe Mountains"], seconds: null, named: true }])
  })
})

describe("zones", () => {
  it("fills a blank zone from the page's categories, and a wrapper page from its template", () => {
    const rows = build({
      "Webclaw Murkwave": page({ name: "Webclaw Murkwave", description: "Spawn timer is 4 minutes and 50 seconds." }, "[[Category:Undead]]\n[[Category:Lake Rathetear]]\n"),
      "Some Goblin": mob("Some Goblin", "Lake Rathetear"),
      "Watcher Clorn": "{{Coldain Crossbow Guard\n\n| guard_name          = Watcher Clorn\n\n}}"
    }, { zones: { "Lake Rathetear": "" }, templates: { "Coldain Crossbow Guard": mob("{{{guard_name}}}", "Thurgadin") } }).mobs
    expect(find(rows, "Webclaw Murkwave")).toMatchObject({ zones: ["Lake Rathetear"], seconds: 290 })
    expect(find(rows, "Watcher Clorn")).toMatchObject({ zones: ["Thurgadin"] })
  })

  it("reads a zone timer header with or without a link, ahead of the list", () => {
    const { zones } = build({}, {
      zones: {
        Blackburrow: "{|\n!Zone Spawn Timer:\n| 3:55\n|}", "Cobalt Scar": "{|\n! ''' Zone Spawn Timer: '''\n|20:00\n|}", "Kurn's Tower": "{|\n! '''Respawn Timer:'''\n| 18:20\n|}",
        Crushbone: "{|\r\n! ''' [[Zone Spawn Timer]]: '''\r\n|<s>9:00</s> 8:00\r\n|}", "Gorge of King Xorbb": "{|\n! ''' Zone spawn timer: '''\n|6:40\n|}"
      },
      timers: "| [[Blackburrow]] || 22:00\n| [[Beholder's Maze|Beholder's Maze (Gorge of King Xorbb)]]  || 6:00\n| [[Kael Drakkal]] || 28:00"
    })
    expect(zones.map((row) => [row.zone, row.seconds])).toEqual([["Blackburrow", 235], ["Cobalt Scar", 1200], ["Crushbone", 480], ["Gorge of King Xorbb", 400], ["Kael Drakkal", 1680], ["Kurn's Tower", 1100]])
  })

  it("takes a merchant only when its page gives a respawn time", () => {
    const merchant = (name: string, time: string) => mob(name, "Old Sebilis", "A vendor.", { respawn_time: time }).replace("Namedmobpage", "MerchantPage")
    expect(build({}, { merchants: { "An Undead Bard": merchant("An Undead Bard", "18 hours (+/- 3)"), Lanadin: merchant("Lanadin", "?") } }).mobs).toMatchObject([{ name: "An Undead Bard", seconds: 64800, variance: 10800 }])
  })
})

it("builds the same rows from CRLF pages", () => {
  const npcs = { "A Crystal Spider": page({ name: "a crystal spider", zone: "[[Thurgadin]], [[Skyshrine]]", respawn_time: "Skyshrine: 3hours\nThurgadin: 7mins" }), Trunt: mob("Trunt", "Mines of Nurga", "Hits hard.\nRespawns every 3 hours.") }
  expect(build(Object.fromEntries(Object.entries(npcs).map(([title, text]) => [title, text.replace(/\n/g, "\r\n")])))).toEqual(build(npcs))
})
