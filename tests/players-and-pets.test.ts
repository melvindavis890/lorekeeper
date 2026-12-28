import { describe, expect, it } from "vitest"
import { Session, type ActorRow } from "../src/shared/fold"
import { looksLikePlayerName, parseLine, parseLog, possessivePetOwner } from "../src/shared/parse"

const stamp = (body: string, clock: string) => `[Wed Dec 16 ${clock} 2026] ${body}`

function play(lines: string[], character = "Rahh") {
  const session = new Session(character, [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

function actor(detail: { actors: ActorRow[] }, name: string) {
  return detail.actors.find((row) => row.name === name)
}

describe("pet owner lines", () => {
  it("keeps the tell and leader owners on the pet event", () => {
    expect(parseLine(stamp("Xabeker told you, 'Attacking a rat Master.'", "12:00:01"))).toMatchObject({
      kind: "pet",
      name: "Xabeker",
      target: "a rat",
      via: "tell",
      owner: "You"
    })
    expect(parseLine(stamp("Fang says, 'My leader is Bob.'", "12:00:02"))).toMatchObject({
      kind: "pet",
      name: "Fang",
      via: "leader",
      owner: "Bob"
    })
    expect(parseLine(stamp("Fang says, 'My leader is Rahh.'", "12:00:03"))).toMatchObject({
      kind: "pet",
      name: "Fang",
      owner: "Rahh"
    })
  })

  it("reads possessive pet names and skips mob phrasing", () => {
    expect(possessivePetOwner("Bob's warder")).toEqual({ owner: "Bob", pet: "Bob's warder" })
    expect(possessivePetOwner("Alice's pet")).toEqual({ owner: "Alice", pet: "Alice's pet" })
    expect(possessivePetOwner("Nyra's Familiar")).toEqual({ owner: "Nyra", pet: "Nyra's Familiar" })
    expect(possessivePetOwner("Bob's PET")).toEqual({ owner: "Bob", pet: "Bob's PET" })
    expect(possessivePetOwner("Cara's companion")).toEqual({ owner: "Cara", pet: "Cara's companion" })
    expect(possessivePetOwner("Cara's servant")).toEqual({ owner: "Cara", pet: "Cara's servant" })
    expect(possessivePetOwner("Cara's minion")).toEqual({ owner: "Cara", pet: "Cara's minion" })
    expect(possessivePetOwner("Cara's skeleton")).toEqual({ owner: "Cara", pet: "Cara's skeleton" })
    expect(possessivePetOwner("Cara's elemental")).toEqual({ owner: "Cara", pet: "Cara's elemental" })
    expect(possessivePetOwner("Cara's spectre")).toEqual({ owner: "Cara", pet: "Cara's spectre" })
    expect(possessivePetOwner("Bob`s swarm")).toEqual({ owner: "Bob", pet: "Bob`s swarm" })
    expect(possessivePetOwner("a goblin's pet")).toBeNull()
    expect(possessivePetOwner("A goblin's pet")).toBeNull()
    expect(possessivePetOwner("an elemental's pet")).toBeNull()
    expect(possessivePetOwner("the dragon's swarm")).toBeNull()
    expect(possessivePetOwner("The's pet")).toBeNull()
    expect(possessivePetOwner("An's pet")).toBeNull()
    expect(possessivePetOwner("bob's pet")).toBeNull()
    expect(possessivePetOwner("Lord Nagafen")).toBeNull()
    expect(possessivePetOwner("Bob's dragon")).toBeNull()
    expect(looksLikePlayerName("Bob")).toBe(true)
    expect(looksLikePlayerName("a goblin")).toBe(false)
    expect(looksLikePlayerName("Lord")).toBe(true)
    expect(looksLikePlayerName("Lord Nagafen")).toBe(false)
  })

  it("records group and raid presence without keeping the chat", () => {
    const joined = parseLine(stamp("Alice has joined the group.", "12:00:01"))
    const raid = parseLine(stamp("Bob has joined the raid.", "12:00:02"))
    const chat = parseLine(stamp("Carol tells the group, 'the secret pull spot is north'", "12:00:03"))
    const raidChat = parseLine(stamp("Dave tells the raid, 'inc at the door'", "12:00:04"))
    expect(joined).toMatchObject({ kind: "player-seen", name: "Alice", channel: "group" })
    expect(raid).toMatchObject({ kind: "player-seen", name: "Bob", channel: "raid" })
    expect(chat).toMatchObject({ kind: "player-seen", name: "Carol", channel: "group" })
    expect(raidChat).toMatchObject({ kind: "player-seen", name: "Dave", channel: "raid" })
    expect(chat && "message" in chat).toBe(false)
    expect(parseLine(stamp("a goblin has joined the group.", "12:00:05"))).toBeNull()
    expect(parseLine(stamp("Bob says, 'hello there'", "12:00:06"))).toBeNull()
  })
})

describe("every player's pets", () => {
  it("folds another player's pet in from a leader line, including hits from before it", () => {
    const session = play([
      stamp("You slash a rat for 100 points of damage.", "12:00:01"),
      stamp("Xabeker told you, 'Attacking a rat Master.'", "12:00:02"),
      stamp("Xabeker slashes a rat for 50 points of damage.", "12:00:03"),
      stamp("Xabeker hits a rat for 7 points of magic damage by Claw.", "12:00:04"),
      stamp("Xabeker healed You for 4 hit points.", "12:00:05"),
      stamp("Fang slashes a rat for 25 points of damage.", "12:00:06"),
      stamp("Fang says, 'My leader is Bob.'", "12:00:07"),
      stamp("Fang hits a rat for 22 points of fire damage by Fireball.", "12:00:08"),
      stamp("Fang slashes a rat for 15 points of damage.", "12:00:09"),
      stamp("Bob slashes a rat for 5 points of damage.", "12:00:10"),
      stamp("Bob's warder slashes a rat for 9 points of damage.", "12:00:11"),
      stamp("Bob's warder tries to slash a rat, but a rat dodges!", "12:00:12"),
      stamp("Bob's warder healed Bob for 16 hit points.", "12:00:13"),
      stamp("Alice's pet slashes a rat for 20 points of damage.", "12:00:14"),
      stamp("Alice healed You for 30 hit points by Light Healing.", "12:00:15")
    ])
    const detail = session.detail(1)
    const you = detail.actors.find((row) => row.you)
    const bob = actor(detail, "Bob")
    const alice = actor(detail, "Alice")
    const fang = bob?.pets.find((pet) => pet.name === "Fang")
    const warder = bob?.pets.find((pet) => pet.name === "Bob's warder")

    expect(detail.damage).toBe(157)
    expect(detail.healing).toBe(4)
    expect(you).toMatchObject({ role: "player", you: true, pet: false, damage: 157, healing: 4, hits: 3 })
    expect(you?.pets.map((pet) => pet.name)).toEqual(["Xabeker"])
    expect(you?.pets[0]).toMatchObject({ damage: 57, healing: 4, hits: 2 })
    expect(you?.abilities.map((row) => row.name)).toEqual(["Slash"])
    expect(you?.pets[0]?.abilities.map((row) => row.name).sort()).toEqual(["Claw", "Heal", "Slash"])

    expect(bob).toMatchObject({ role: "player", you: false, pet: false, damage: 76, healing: 16, hits: 5, misses: 1 })
    expect(bob?.pets.map((pet) => pet.name)).toEqual(["Fang", "Bob's warder"])
    expect(fang).toMatchObject({ damage: 62, hits: 3 })
    expect(fang?.abilities.map((row) => row.name).sort()).toEqual(["Fireball", "Slash"])
    expect(warder).toMatchObject({ damage: 9, healing: 16, hits: 1 })
    expect(warder?.abilities.find((row) => row.name === "Slash")).toMatchObject({ hits: 1, misses: 1, damage: 9 })
    expect(bob?.abilities.map((row) => row.name)).toEqual(["Slash"])

    expect(alice).toMatchObject({ role: "player", damage: 20, healing: 30 })
    expect(alice?.pets.map((pet) => pet.name)).toEqual(["Alice's pet"])
    expect(alice?.pets[0]?.damage).toBe(20)

    const names = detail.actors.map((row) => row.name)
    expect(names).not.toContain("Xabeker")
    expect(names).not.toContain("Fang")
    expect(names).not.toContain("Bob's warder")
    expect(names).not.toContain("Alice's pet")
    expect(detail.lines.filter((line) => line.who === "pet").every((line) => line.raw.includes("Xabeker"))).toBe(true)
    expect(detail.lines.some((line) => line.raw.includes("Fang slashes"))).toBe(true)
    expect(session.detail("session").actors.find((row) => row.name === "Bob")?.damage).toBe(76)
    expect(session.fightSummaries()[0]?.damage).toBe(157)
  })

  it("attributes a pet to you when the leader is your character, even after it has already hit", () => {
    const session = play([
      stamp("Poe slashes a rat for 12 points of damage.", "12:00:01"),
      stamp("Poe says, 'My leader is Rahh.'", "12:00:02"),
      stamp("You slash a rat for 1 points of damage.", "12:00:03")
    ])
    const detail = session.detail("session")
    const you = detail.actors.find((row) => row.you)
    expect(detail.damage).toBe(13)
    expect(you).toMatchObject({ role: "player", damage: 13 })
    expect(you?.pets.map((pet) => pet.name)).toEqual(["Poe"])
    expect(detail.actors.some((row) => !row.you && row.name === "Rahh")).toBe(false)
    expect(session.detail(1).damage).toBe(13)
  })

  it("attributes Labn from the live crush, leader, and attack-tell sequence", () => {
    const session = play([
      stamp("Labn crushes froglok krup knight for 22 points of damage.", "12:00:01"),
      stamp("Labn says, 'My leader is Rahh.'", "12:00:02"),
      stamp("Labn told you, 'Attacking froglok krup knight Master.'", "12:00:03"),
      stamp("You slash froglok krup knight for 40 points of damage.", "12:00:04"),
      stamp("Labn crushes froglok krup knight for 18 points of damage.", "12:00:05")
    ])
    const fight = session.detail(1)
    const you = fight.actors.find((row) => row.you)
    expect(fight.damage).toBe(80)
    expect(you).toMatchObject({ role: "player", damage: 80 })
    expect(you?.pets.map((pet) => pet.name)).toEqual(["Labn"])
    expect(you?.pets[0]).toMatchObject({ damage: 40, hits: 2 })
    expect(fight.actors.some((row) => row.name === "Labn")).toBe(false)
    expect(session.detail("session").actors.find((row) => row.you)?.pets.map((pet) => pet.name)).toEqual(["Labn"])
  })

  it("rolls the SK/Necro/Shaman trio into your damage and Show pets without stale charms or other players", () => {
    const session = play([
      stamp("froglok jin shaman has been charmed.", "11:00:00"),
      stamp("froglok jin shaman slashes a rat for 12 points of damage.", "11:00:01"),
      stamp("You have entered East Commonlands.", "11:10:00"),
      stamp("Welcome to EverQuest Legends!", "12:00:00"),
      stamp("Labn says, 'My leader is Rahh.'", "12:00:01"),
      stamp("Lobekn says, 'My leader is Rahh.'", "12:00:02"),
      stamp("Vonober says, 'My leader is Rahh.'", "12:00:03"),
      stamp("Labn told you, 'Attacking froglok krup knight Master.'", "12:00:04"),
      stamp("You slash froglok krup knight for 100 points of damage.", "12:00:05"),
      stamp("Labn slashes froglok krup knight for 40 points of damage.", "12:00:06"),
      stamp("Lobekn slashes froglok krup knight for 30 points of damage.", "12:00:07"),
      stamp("Vonober slashes froglok krup knight for 20 points of damage.", "12:00:08"),
      stamp("Vectron slashes froglok krup knight for 500 points of damage.", "12:00:09"),
      stamp("froglok jin shaman slashes YOU for 9 points of damage.", "12:00:10")
    ])
    const detail = session.detail("session")
    const fight = session.detail(session.fightSummaries().at(-1)!.id)
    const you = detail.actors.find((row) => row.you)
    expect(detail.damage).toBe(12 + 100 + 40 + 30 + 20)
    expect(you).toMatchObject({ role: "player", damage: 202 })
    expect(you?.pets.map((pet) => pet.name).sort()).toEqual(["Labn", "Lobekn", "Vonober"])
    expect(you?.pets.find((pet) => pet.name === "Labn")?.damage).toBe(40)
    expect(you?.pets.find((pet) => pet.name === "Lobekn")?.damage).toBe(30)
    expect(you?.pets.find((pet) => pet.name === "Vonober")?.damage).toBe(20)
    expect(you?.pets.some((pet) => /froglok/i.test(pet.name))).toBe(false)
    expect(detail.actors.find((row) => row.name === "Vectron")).toMatchObject({ role: "player", damage: 500 })
    expect(fight.damage).toBe(190)
    expect(fight.actors.find((row) => row.you)?.pets.map((pet) => pet.name).sort()).toEqual(["Labn", "Lobekn", "Vonober"])
    expect(fight.targets.map((target) => target.name)).toEqual(["froglok krup knight"])
    expect(session.fightSummaries().at(-1)?.dps).toBeGreaterThan(0)
  })

  it("folds your warder whether the log uses an apostrophe or a backtick", () => {
    const session = play([
      stamp("You slash a rat for 4 points of damage.", "12:00:01"),
      stamp("Rahh's warder slashes a rat for 6 points of damage.", "12:00:02"),
      stamp("Rahh`s warder slashes a rat for 8 points of damage.", "12:00:03")
    ])
    const detail = session.detail("session")
    const you = detail.actors.find((row) => row.you)
    expect(detail.damage).toBe(18)
    expect(you?.damage).toBe(18)
    expect(you?.pets.map((pet) => pet.name).sort()).toEqual(["Rahh's warder", "Rahh`s warder"])
    expect(detail.actors.some((row) => row.pet)).toBe(false)
  })
})

describe("players and npcs", () => {
  it("marks group, raid, tell, and /who names as players and leaves mobs alone", () => {
    const session = play([
      stamp("Alice has joined the group.", "12:00:01"),
      stamp("Bob has joined the raid.", "12:00:02"),
      stamp("Carol tells the group, 'the secret pull spot is north'", "12:00:03"),
      stamp("Dave tells the raid, 'inc at the door'", "12:00:04"),
      stamp("[44 WAR] Eve (Barbarian) ZONE: West Karana (qey2hh1)", "12:00:05"),
      stamp("Mira tells you, 'omw'", "12:00:06"),
      stamp("a guard tells you, 'halt'", "12:00:07"),
      stamp("Alice slashes YOU for 12 points of damage.", "12:00:08"),
      stamp("Bob slashes YOU for 8 points of damage.", "12:00:09"),
      stamp("Carol slashes YOU for 9 points of damage.", "12:00:10"),
      stamp("Dave slashes a rat for 6 points of damage.", "12:00:11"),
      stamp("Eve slashes YOU for 7 points of damage.", "12:00:12"),
      stamp("Mira slashes YOU for 5 points of damage.", "12:00:13"),
      stamp("Zara slashes YOU for 4 points of damage.", "12:00:14"),
      stamp("a guard slashes YOU for 3 points of damage.", "12:00:15"),
      stamp("a goblin warrior slashes a rat for 11 points of damage.", "12:00:16"),
      stamp("Lord Nagafen slashes YOU for 50 points of damage.", "12:00:17"),
      stamp("Trakanon slashes a rat for 40 points of damage.", "12:00:18"),
      stamp("a goblin's pet slashes a rat for 33 points of damage.", "12:00:19"),
      stamp("You slash a rat for 3 points of damage.", "12:00:20")
    ])
    const detail = session.detail("session")
    const role = (name: string) => actor(detail, name)?.role
    expect(detail.actors.find((row) => row.you)?.role).toBe("player")
    expect(role("Alice")).toBe("player")
    expect(role("Bob")).toBe("player")
    expect(role("Carol")).toBe("player")
    expect(role("Dave")).toBe("player")
    expect(role("Eve")).toBe("player")
    expect(role("Mira")).toBe("player")
    expect(role("Zara")).toBe("npc")
    expect(role("a guard")).toBe("npc")
    expect(role("a goblin warrior")).toBe("npc")
    expect(role("Lord Nagafen")).toBe("npc")
    expect(role("Trakanon")).toBe("npc")
    expect(role("a goblin's pet")).toBe("npc")
    expect(actor(detail, "a goblin's pet")).toMatchObject({ damage: 33, pets: [] })
    expect(detail.actors.some((row) => row.pets.some((pet) => /goblin/i.test(pet.name)))).toBe(false)
    expect(detail.damage).toBe(3)
    expect(detail.lines.some((line) => line.raw.includes("secret pull spot"))).toBe(false)
    expect(detail.lines.some((line) => line.raw.includes("inc at the door"))).toBe(false)
    expect(session.whoClasses).toEqual([])
  })

  it("keeps a tell-confirmed pet on you when the character name is unknown", () => {
    const session = play([
      stamp("Xabeker told you, 'Attacking a rat Master.'", "12:00:01"),
      stamp("Xabeker slashes a rat for 40 points of damage.", "12:00:02"),
      stamp("Xabeker says, 'My leader is Rahh.'", "12:00:03"),
      stamp("You slash a rat for 10 points of damage.", "12:00:04")
    ], "You")
    const detail = session.detail("session")
    const fight = session.detail(1)
    const you = detail.actors.find((row) => row.you)
    expect(detail.damage).toBe(50)
    expect(fight.damage).toBe(50)
    expect(you).toMatchObject({ role: "player", damage: 50 })
    expect(you?.pets.map((pet) => pet.name)).toEqual(["Xabeker"])
    expect(detail.actors.some((row) => row.name === "Rahh")).toBe(false)
    expect(fight.actors.some((row) => row.name === "Rahh")).toBe(false)
  })

  it("treats My leader is as yours when your name is unknown and nobody else matches", () => {
    const session = play([
      stamp("Poe says, 'My leader is Rahh.'", "12:00:01"),
      stamp("Poe slashes a rat for 12 points of damage.", "12:00:02"),
      stamp("You slash a rat for 1 point of damage.", "12:00:03")
    ], "You")
    const detail = session.detail("session")
    expect(detail.damage).toBe(13)
    expect(detail.actors.find((row) => row.you)?.pets.map((pet) => pet.name)).toEqual(["Poe"])
    expect(detail.actors.some((row) => row.name === "Rahh")).toBe(false)
  })

  it("still gives a leader pet to a player who already joined when your name is unknown", () => {
    const session = play([
      stamp("Bob has joined the group.", "12:00:01"),
      stamp("Fang says, 'My leader is Bob.'", "12:00:02"),
      stamp("You slash a rat for 5 points of damage.", "12:00:03"),
      stamp("Fang slashes a rat for 20 points of damage.", "12:00:04")
    ], "You")
    const detail = session.detail("session")
    expect(detail.damage).toBe(5)
    expect(actor(detail, "Bob")).toMatchObject({ role: "player", damage: 20 })
    expect(actor(detail, "Bob")?.pets.map((pet) => pet.name)).toEqual(["Fang"])
  })

  it("does not tag a named boss as the player who owns a possessive minion", () => {
    const session = play([
      stamp("You slash a rat for 5 points of damage.", "12:00:01"),
      stamp("Trakanon's minion slashes a rat for 20 points of damage.", "12:00:02"),
      stamp("Trakanon slashes YOU for 30 points of damage.", "12:00:03")
    ])
    const detail = session.detail("session")
    expect(actor(detail, "Trakanon")?.role).toBe("npc")
    expect(detail.actors.some((row) => row.role === "player" && row.name === "Trakanon")).toBe(false)
    expect(detail.actors.some((row) => row.pets.some((pet) => pet.name === "Trakanon's minion"))).toBe(false)
    expect(actor(detail, "Trakanon's minion")?.role).not.toBe("player")
    expect(detail.damage).toBe(5)
  })

  it("tags a one-word boss as an NPC after you fight it, even if it told you first", () => {
    const session = play([
      stamp("Vulak tells you, 'You will regret this.'", "12:00:01"),
      stamp("You slash Vulak for 30 points of damage.", "12:00:02"),
      stamp("Vulak slashes YOU for 18 points of damage.", "12:00:03")
    ])
    const detail = session.detail("session")
    expect(actor(detail, "Vulak")?.role).toBe("npc")
    expect(detail.actors.some((row) => row.role === "player" && row.name === "Vulak")).toBe(false)
    expect(detail.damage).toBe(30)
  })
})
