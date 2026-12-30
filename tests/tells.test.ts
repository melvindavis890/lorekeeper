import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseLine, parseLog } from "../src/shared/parse"
import { TELL_CAP, TellBook, filterTells, groupTellThreads } from "../src/shared/tells"

const ROOT = path.join(__dirname, "..")
const stamp = (body: string, time = "18:00:00") => `[Wed Dec 16 ${time} 2026] ${body}`
const lf = (text: string) => text.replace(/\r\n/g, "\n")
const crlf = (text: string) => lf(text).replace(/\n/g, "\r\n")

function bookFrom(lines: string[]): TellBook {
  const book = new TellBook()
  for (const line of lines) book.note(parseLine(line))
  return book
}

describe("tell parsing", () => {
  it("reads incoming tells with single or double quotes", () => {
    expect(parseLine(stamp("Mira tells you, 'omw'"))).toMatchObject({
      kind: "tell",
      direction: "in",
      from: "Mira",
      to: "You",
      message: "omw"
    })
    expect(parseLine(stamp('Mira tells you, "omw"'))).toMatchObject({
      kind: "tell",
      direction: "in",
      from: "Mira",
      message: "omw"
    })
  })

  it("reads older incoming told-you lines and AFK replies", () => {
    expect(parseLine(stamp("Soandso told you, 'I am temporarily Away From Keyboard.'"))).toMatchObject({
      kind: "tell",
      direction: "in",
      from: "Soandso",
      message: "I am temporarily Away From Keyboard."
    })
    expect(parseLine(stamp('Soandso told you, "back in 5"'))).toMatchObject({
      kind: "tell",
      direction: "in",
      message: "back in 5"
    })
  })

  it("reads outgoing tells", () => {
    expect(parseLine(stamp("You told Mira, 'meet at the bank'"))).toMatchObject({
      kind: "tell",
      direction: "out",
      from: "You",
      to: "Mira",
      message: "meet at the bank"
    })
    expect(parseLine(stamp('You told Mira, "On my way: EC tunnel."'))).toMatchObject({
      kind: "tell",
      direction: "out",
      to: "Mira",
      message: "On my way: EC tunnel."
    })
  })

  it("keeps punctuation, quotes, and colons inside the message", () => {
    expect(parseLine(stamp("Mira tells you, \"Need: bone chips, spider silk; also 'fine steel'?\""))?.kind).toBe("tell")
    expect(parseLine(stamp("Mira tells you, \"Need: bone chips, spider silk; also 'fine steel'?\""))).toMatchObject({
      message: "Need: bone chips, spider silk; also 'fine steel'?"
    })
    expect(parseLine(stamp("You told Mira, 'Wait: north bank, then EC.'"))).toMatchObject({
      direction: "out",
      message: "Wait: north bank, then EC."
    })
  })

  it("ignores pet attacks, group chat, say, and NPC says lines", () => {
    expect(parseLine(stamp("A wolf told you, 'Attacking a bear Master.'"))?.kind).toBe("pet")
    expect(parseLine(stamp("Carol tells the group, 'the secret pull spot is north'"))?.kind).toBe("player-seen")
    expect(parseLine(stamp("You say, 'ready'"))).toBeNull()
    expect(parseLine(stamp("a guard says, 'Move along.'"))).toBeNull()
    expect(parseLine(stamp("Mira auctions, 'WTS fine steel'"))).toBeNull()
    expect(parseLine(stamp("Mira shouts, 'train to zone'"))).toBeNull()
    expect(parseLine(stamp("You told"))).toBeNull()
  })

  it("does not treat a quoted tell inside group chat as a tell", () => {
    expect(parseLine(stamp("Carol tells the group, 'Bob told you, 'hi''"))).toMatchObject({
      kind: "player-seen",
      name: "Carol",
      channel: "group"
    })
    expect(parseLine(stamp("Carol tells the group, 'Bob tells you, 'hi''"))).toMatchObject({
      kind: "player-seen",
      name: "Carol",
      channel: "group"
    })
  })

  it("does not treat a quoted tell inside guild, say, or shout chat as a tell", () => {
    expect(parseLine(stamp("Carol tells the guild, 'Bob told you, 'hi''"))).toBeNull()
    expect(parseLine(stamp("Carol tells the guild, 'Bob tells you, 'hi''"))).toBeNull()
    expect(parseLine(stamp("Carol says, 'Bob told you, 'hi''"))).toBeNull()
    expect(parseLine(stamp("You say, 'Bob tells you, 'hi''"))).toBeNull()
    expect(parseLine(stamp("Carol shouts, 'Bob told you, 'hi''"))).toBeNull()
    expect(parseLine(stamp("Carol shouts, 'Bob tells you, 'hi''"))).toBeNull()
  })

  it("keeps an outgoing tell that quotes a tell as outgoing", () => {
    expect(parseLine(stamp("You told Mira, 'Bob told you, 'hi''"))).toMatchObject({
      kind: "tell",
      direction: "out",
      from: "You",
      to: "Mira",
      message: "Bob told you, 'hi'"
    })
    expect(parseLine(stamp("You told Mira, 'Bob tells you, 'hi''"))).toMatchObject({
      kind: "tell",
      direction: "out",
      to: "Mira",
      message: "Bob tells you, 'hi'"
    })
  })

  it("keeps a tell-format line even when the speaker is not a one-word player name", () => {
    expect(parseLine(stamp("a guard tells you, 'halt'"))).toMatchObject({
      kind: "tell",
      from: "a guard",
      direction: "in"
    })
  })

  it("parses the tells fixture the same with CRLF and LF", () => {
    const text = readFileSync(path.join(ROOT, "fixtures", "tells.log"), "utf8")
    const events = parseLog(crlf(text))
    expect(events).toEqual(parseLog(lf(text)))
    expect(JSON.stringify(events)).not.toContain("\\r")
    const tells = events.filter((event) => event.kind === "tell")
    expect(tells.map((event) => event.kind === "tell" && [event.direction, event.direction === "in" ? event.from : event.to, event.message])).toEqual([
      ["in", "Mira", "omw"],
      ["out", "Mira", "meet at the bank"],
      ["in", "Mira", "Need: bone chips, spider silk; also 'fine steel'?"],
      ["out", "Mira", "On my way: EC tunnel."],
      ["in", "Soandso", "I am temporarily Away From Keyboard."],
      ["in", "Guard", "halt"],
      ["out", "Guard", "sorry"],
      ["in", "Mira", "here: north bank"]
    ])
  })

  it("strips a trailing carriage return on a single tell line", () => {
    expect(parseLine(`${stamp("Mira tells you, 'omw'")}\r`)).toMatchObject({ kind: "tell", message: "omw" })
    expect(parseLine(`${stamp("You told Mira, 'ok'")}\r`)).toMatchObject({ kind: "tell", direction: "out", message: "ok" })
  })
})

describe("tell tracker", () => {
  const lines = [
    stamp("Mira tells you, 'omw'", "18:00:01"),
    stamp("You told Mira, 'meet at the bank'", "18:00:02"),
    stamp("Soandso told you, 'I am temporarily Away From Keyboard.'", "18:00:05"),
    stamp("Mira tells you, 'here: north bank'", "18:00:12"),
    stamp("You say, 'ready'", "18:00:13")
  ]

  it("keeps incoming and outgoing tells in log order", () => {
    const view = bookFrom(lines).view()
    expect(view.messages.map((row) => [row.direction, row.partner, row.message])).toEqual([
      ["in", "Mira", "omw"],
      ["out", "Mira", "meet at the bank"],
      ["in", "Soandso", "I am temporarily Away From Keyboard."],
      ["in", "Mira", "here: north bank"]
    ])
  })

  it("groups conversations by most recent activity", () => {
    const view = bookFrom(lines).view()
    expect(view.threads.map((row) => [row.name, row.count, row.preview, row.lastDirection])).toEqual([
      ["Mira", 3, "here: north bank", "in"],
      ["Soandso", 1, "I am temporarily Away From Keyboard.", "in"]
    ])
  })

  it("filters by player, direction, and text", () => {
    const { messages } = bookFrom(lines).view()
    expect(filterTells(messages, { partner: "mira" }).map((row) => row.message)).toEqual([
      "omw",
      "meet at the bank",
      "here: north bank"
    ])
    expect(filterTells(messages, { direction: "out" }).map((row) => row.message)).toEqual(["meet at the bank"])
    expect(filterTells(messages, { query: "away" }).map((row) => row.partner)).toEqual(["Soandso"])
    expect(groupTellThreads(filterTells(messages, { query: "bank" })).map((row) => row.name)).toEqual(["Mira"])
  })

  it("puts older history in front of the live tail", () => {
    const live = bookFrom([stamp("Mira tells you, 'here'", "18:00:12")])
    const older = bookFrom([stamp("Mira tells you, 'omw'", "18:00:01")])
    live.absorb(older)
    expect(live.view().messages.map((row) => row.message)).toEqual(["omw", "here"])
    expect(live.view().messages.map((row) => row.id)).toEqual([1, 2])
  })

  it("keeps live tells marked across an older-history absorb", () => {
    const live = new TellBook()
    live.note(parseLine(stamp("Joan tells you, 'rez please?'", "18:00:12")), true)
    const older = new TellBook()
    older.note(parseLine(stamp("Mira tells you, 'omw'", "18:00:01")))
    live.absorb(older)
    expect(live.view().messages.map((row) => [row.partner, row.live === true])).toEqual([
      ["Mira", false],
      ["Joan", true]
    ])
  })

  it("drops the oldest tells once the book is past its cap", () => {
    const book = new TellBook()
    for (let i = 0; i < TELL_CAP + 3; i++) {
      book.note(parseLine(stamp(`Mira tells you, 'n${i}'`, "18:00:00")))
    }
    expect(book.view().messages).toHaveLength(TELL_CAP)
    expect(book.view().messages[0].message).toBe("n3")
  })
})
