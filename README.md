# Chronicle

**An unofficial log tracker and DPS meter for EverQuest Legends.**

Chronicle is a Windows desktop app that reads the EverQuest Legends (EQL) chat and combat log while you play. It shows a live DPS meter, fight breakdowns, proc, loot, leveling, epic, raid, and alert tracking, and small always-on-top overlays.

EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Chronicle is an unofficial fan tool and is not made by, endorsed by, or affiliated with Daybreak.

The window, tray, and on-screen copy say Chronicle. Downloads and one-click updates still come from [melvindavis890/lorekeeper](https://github.com/melvindavis890/lorekeeper). The installer and portable build stay `Lorekeeper-Setup.exe` and `Lorekeeper.exe`, and Windows keeps settings in `%APPDATA%\Lorekeeper`, so a v1.0.3 install updates in place and keeps saved settings, logs, and window positions. The updater still checks `https://api.github.com/repos/melvindavis890/lorekeeper/releases/latest`.

## Features

- **Live log reading.** Follows the newest `eqlog_Name_server.txt` in the EQL `Logs` folder, or a log file you pick. The latest part of the log opens first, then older history fills in behind a slim "Reading older history... 62%" style progress line.
- **Meter.** DPS for the current or last fight, session DPS over active combat time only, damage, healing, incoming damage, kills, XP gained, coin, a DPS sparkline, the fight list, and recent lines. Fights shorter than 3 seconds are left off the list.
- **Breakdown.** Damage by source, your abilities, targets, and incoming damage. Your pets are folded into your row, with **Show pets** to expand them. Charm pets count for you while charmed.
- **Fight timeline and zone view.** The selected fight on one timeline, with a lane per skill or spell and one for your pet. Filled marks are hits, and hollow marks are misses and resists. Scroll to zoom, drag to pan, and use **Fit**. The ability table adds miss %, resist %, min–max hit, crits, and damage-shield damage. **Zone overall** covers the whole current zone visit, and an **Event log** lists the fight's lines.
- **Procs.** Procs from weapons, items, exaltations, invocations, and buffs (for example Puma Maw from Spirit of the Puma), with counts, rates, and damage or healing share.
- **Leveling.** Your three classes and level, current and upcoming spells, and a recommended buff loadout with upgrades coming and stacking unknown groups. It also charts level over time and AA over time.
- **Epics and Plane of Sky.** Epic quest steps for all 16 classes, matched against your inventory export and loot lines. The **Plane of Sky** section lists every class's Sky tests. **Kunark keys** tracks the Old Sebilis and Veeshan's Peak key quests.
- **Quests.** Pin quests, see quests for the current zone, and search the wiki quest index by zone, quest giver, and item.
- **Exaltations.** A planner for Focus, Click, Worn, and Proc exaltations across all three classes, with saved builds and a chase list.
- **Races.** All 17 race unlocks, with faction bars, hand-ins, and mobs.
- **Inventory.** A view of your latest inventory export: worn slots and their augments, bags, bank, and the other groups, with search. Refresh it in game with `/outputfile inventory`.
- **Loot.** Drops, sales, depot moves, and collection turn-ins. Hover an item for wiki details and the quests, turn-ins, or recipes that use it.
- **Raids.** Classic and Rulers of Kunark raid targets grouped by era and zone, with kill tracking from "has been slain" lines, the instance tier, and a weekly Open / Locked lockout.
- **Compare.** Two fights, play sessions, or combined fights side by side: DPS, damage split, procs per minute, and resist rate. Copy either parse for Discord. Combine or delete fights under **Combat > Meter**.
- **Bows.** Arrow damage, hits and misses, doubled arrows, and bow procs by name for each fight, and two bows side by side: DPS, procs per minute, and average arrow.
- **Spawns.** Respawn countdowns for named mobs and their placeholders, seeded from the wiki and corrected by the gaps in your own log, with a warning before the pop.
- **Alerts.** Sound and speech alerts for charm break, your death, tells, buff fades, named or raid kills, low health, mez breaks, debuffs about to wear off, and custom log lines. The Alerts tab has a voice picker (default voice, rate, and pitch) and a **Preview** button. Alerts and setup can be shared as a short paste string.
- **Patch Notes.** Recent official EQL patch notes as a title, a date, and a short excerpt, with a link to the original page.
- **Tells.** Incoming and outgoing private tells from the log, grouped by player, with a chronological list and a search.
- **Raid resists and proc value.** Resist rates on raid bosses and on trash, and the DPS each proc and exaltation really adds.
- **Upgrades.** What your motes, fragments, and spare copies can upgrade now, what each slot still needs up to +11, and how loadouts compare.
- **Crafting.** What your bags and bank can craft now, what is one component away, and where to get that component.
- **Death recap.** The last 15 seconds before each death in order, with the fatal hit marked, ready to copy for Discord.
- **Overlays.** Always-on-top damage and buff overlays. The buff overlay also lists your mez, root, slow, snare, tash, malo, and DoT timers for each mob, and respawn countdowns for your zone. The damage overlay switches among **Damage**, **Healing**, and **Event log**, for **Fight** or **Zone**.
- **Feedback.** Report a bug or suggest something from the app. It opens a filled-in GitHub issue in your browser for you to check and send, and shows any diagnostics before they are added.
- **Character switcher, sidebar navigation, dark and light themes, updater, and a system tray icon.**

## Screenshots

The meter shots are the main window with the sidebar expanded.

![Meter, dark](docs/screenshots/dark-meter.png)

![Meter, light](docs/screenshots/light-meter.png)

![Breakdown](docs/screenshots/dark-breakdown.png)

![Alerts](docs/screenshots/dark-alerts.png)

![Raids](docs/screenshots/dark-raids.png)

![Inventory](docs/screenshots/dark-inventory.png)

![Epics](docs/screenshots/dark-epics.png)

![DPS overlay](docs/screenshots/overlay-dps-dark.png)

![Buff overlay](docs/screenshots/overlay-buffs-dark.png)

## Install

Version 1.1.11. Download the latest release from [GitHub Releases](https://github.com/melvindavis890/lorekeeper/releases).

- **`Lorekeeper-Setup.exe`** is a per-user installer. It does not ask for an administrator password, and it adds Start menu and desktop shortcuts.
- **`Lorekeeper.exe`** is the portable build. Copy it anywhere and double-click it.

Each file has a matching `.sha256` checksum file. The Windows build is not code-signed. SmartScreen may say that Windows protected your PC. Choose **More info**, then **Run anyway**.

## Quick start

1. In game, type `/log on` so EverQuest Legends writes your log.
2. Start Chronicle. It looks in:

   `C:\Users\Public\Daybreak Game Company\Installed Games\EverQuest Legends\Logs`

   and follows the log that was written last. If your game is installed somewhere else, use **Choose log folder** in Settings.
3. In game, type `/outputfile inventory` to write `Name_server-Inventory.txt` in the install folder (the folder above `Logs`). Epics, Plane of Sky, and Inventory use this file.
4. Type `/who` in game so Chronicle can confirm your three classes and level.
5. Use **Overlays** to show the DPS and buff overlays. EverQuest Legends needs to run in borderless windowed mode for overlays to sit on top of the game.

See [USER_GUIDE.md](USER_GUIDE.md) for every section and setting.

## Build from source

You need Node.js and npm. The release workflow uses Node.js 22 (`.github/workflows/release.yml`). This repo has no `engines` field and no `.nvmrc`.

```bash
git clone https://github.com/melvindavis890/lorekeeper.git
cd lorekeeper
npm install
npm test
npm start
```

- `npm run build` compiles the app.
- `npm run scrape:epics -- --all` refreshes every class epic from the EverQuest Legends Wiki. `--offline` rebuilds `data/epics.json` from `data/epic-wiki/`. See `data/EPICS-DATASET.md`.
- `npm run dist:win` builds the Windows outputs: the portable `Lorekeeper.exe`, `Lorekeeper-Setup.exe`, and a zip.

Releases are built by `.github/workflows/release.yml` when a `vX.Y.Z` tag is pushed. See `RELEASING.md`. `CONTRIBUTING.md` describes the module layout.

## Updates

Chronicle checks the public GitHub Releases for a newer version when it starts, at most once every 6 hours, and whenever you press **Check for updates**. A newer version shows a banner with **Update now** and **Later**. The download is checked against the published SHA256 before it replaces anything, and the previous version is restored if the new one does not start. Settings and your log choice are kept.

## License

The code is MIT, copyright the project authors. See `LICENSE`.

Wiki-derived data files are not MIT. They stay under CC BY-SA 4.0 (see below and `NOTICE`).

## Data credits

- **EverQuest Legends Wiki.** Spell lists, ranks, buff stacking, buff log lines, procs, epic quest steps, Kunark key quests, the quest index, exaltations, race unlocks, raid targets, Plane of Sky tests, alternate advancement notes, item uses, upgrade costs, tradeskill recipes, and respawn times come from the [EverQuest Legends Wiki](https://eqlwiki.com). That text is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit the EverQuest Legends Wiki and keep these data files under that license.
- **Patch notes.** Patch notes are linked from the official [EverQuest Legends patch notes](https://www.everquestlegends.com/patch-notes). Chronicle fetches them on your computer and shows only titles, dates, short excerpts, and links back to the full article, in line with Daybreak's terms for quoting. Full note text is not bundled.
- **Daybreak pages.** Official EverQuest Legends pages were used for reward names, the level cap, and Reincarnation facts.
- **Inspiration.** [everquest-companion](https://github.com/jmoyers/everquest-companion) by Josh Moyers inspired the idea of a desktop log tracker. None of its code, text, assets, or name are used here.

**Disclaimer:** Chronicle is an unofficial fan tool. EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Chronicle is not affiliated with or endorsed by Daybreak.
