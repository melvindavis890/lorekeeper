# Lorekeeper

An unofficial log tracker and DPS meter for EverQuest Legends.

EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool and is not made by, endorsed by, or affiliated with Daybreak. The name does not mean this is official software.

The code is MIT, copyright the project authors. See `LICENSE`.

Spell lists, ranks, buff stacking, epic steps, proc notes, buff log lines, raid targets, Plane of Sky tests, alternate advancement notes, and item uses are from the [EverQuest Legends Wiki](https://eqlwiki.com) and stay under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit the EverQuest Legends Wiki and keep those data files under that license. See `NOTICE`. Official Daybreak pages were used for reward names, the level cap, Reincarnation, and patch notes. Patch-note text is fetched on your machine and is not bundled.

Lorekeeper is an original program. [everquest-companion](https://github.com/jmoyers/everquest-companion) by Josh Moyers was the inspiration for a desktop log tracker. None of its code, text, assets, or name are used here.

## Run it

The Windows build is a portable executable, `Lorekeeper.exe`. It does not need an installer. Put it anywhere and double-click it. A zip of the same build is produced next to it.

On first launch it looks for logs in:

`C:\Users\Public\Daybreak Game Company\Installed Games\EverQuest Legends\Logs`

Files are named `eqlog_Name_server.txt`. Lorekeeper follows whichever log in that folder was written last, and you can pick a file or a different folder in Settings. The choice of theme is saved.

The end of the log is shown first. Older lines are then read in the background, and a slim progress line counts that down. Settings → History to load can keep the whole log (the default), the last 7 days, the last 30 days, or the last 40 MB.

In game, `/outputfile inventory` writes `Name_server-Inventory.txt` in the install folder (the parent of `Logs`). Lorekeeper reads that export, including worn slots, `Any Slot-SlotN` augments, `General N` bags, `BankN`, `SharedBankN`, `Personal-DepotN`, `Hoard N`, and the later Equipment and Augmentation table. Empty slots are skipped. If the export is missing or older than six hours, the Epics tab asks you to run the command again.

A spellbook export named `Name_server-CLASS-Spellbook.txt` is read when it is present. The format is loose: one spell name per line, or a table.

The Inventory tab uses that same inventory export. It shows worn slots, bags, bank, and the other groups, and it refreshes when the file is written again. A name that matches a wiki page opens that page.

This build is version 1.0.0. On Windows, Lorekeeper can check GitHub for a newer release and replace its exe after the published checksum matches. Offline, rate limits, and a repo with no release stay quiet. Settings can turn the automatic check off.

From a checkout:

```bash
npm install
npm test
npm start
```

`npm run dist:win` builds the portable exe and the zip. The Windows build does not sign the executable.

## What you see

Dark is the default. Light is a toggle on every tab and both overlays.

![Meter, dark](docs/screenshots/dark-meter.png)

![Meter, light](docs/screenshots/light-meter.png)

The headline is the fight that is still open, or the last fight when the log is finished. Fights under three seconds stay out of the list. Session DPS counts only time spent in fights, and experience gained in this log is shown as a percent of a level, or as levels once it passes 100%. Both reset when you open a different log.

Your pets are folded into your damage. Show pets opens the split.

![Breakdown for the selected fight](docs/screenshots/dark-breakdown.png)

![Procs. Puma Maw is granted by Spirit of the Puma. Earthquake lists both candidate weapons](docs/screenshots/dark-procs.png)

![Procs in the light theme](docs/screenshots/light-procs.png)

Procs are inferred when the log never says the word. A spell you cast is not a proc. Puma Maw is the proc from Spirit of the Puma, and a begins-casting line of Puma Maw is the proc firing. Earthquake stays attached to every candidate item, Earthshaker and Hierophant's Crook, because the log does not say which one fired. Reaving Strike is the Reave skill, not a proc.

![Leveling loadout](docs/screenshots/light-leveling.png)

Leveling covers all 16 classes. Lorekeeper picks the three classes from a `/who` row for this character, then from spells cast and a spellbook export. An invocation such as Inversion is shown on its own line, not as a class. Settings can override the three classes. The quick-buff list is the best buff on each stacking line at the current level. Buffs that would replace one of those in the next five levels are under Upgrades coming. Buffs with no stacking line stay under Stacking unknown. Berserker, Monk, Rogue, and Warrior have skills, disciplines, and poisons instead of spells. A melee-only trio leaves the buff list empty on purpose. Ranks run from 0 to 11.

The Epics tab shows the inventory file as `Name_server-Inventory.txt` and the time it was exported. Optional steps and finished steps stay collapsed. The next step is at the top, with how many of its items you already have. Plane of Sky, inside that tab, lists every class test and matches the turn-ins to the same inventory. Your classes are the default filter. Closest to done sorts the list. A chip names the drop and, when the wiki table has them, the stats.

The Raids tab lists every Classic and Kunark target in the wiki file, grouped by era and zone. A slain line counts when the name matches the file. The tier badge is the zone suffix, such as `4 (Refined)`. The header is how many of the 45 are defeated.

Leveling charts level over time and cumulative AA earned. A class swap that changes the reported level is a dashed break. Earned, spent, and unspent come from the ability-point lines.

Hover an item in Loot or Inventory for the quests, quest giver, and recipes in the item file, plus the wiki page. The file is read the first time you hover.

The header lists every `eqlog_Name_server.txt` in the log folder. Choosing one re-reads that character's log and inventory. Classes, epic checkmarks, and the level override stay with that character.

![Epics matched to an inventory export](docs/screenshots/dark-epics.png)

![Loot](docs/screenshots/dark-loot.png)

![Patch notes, excerpt and a link back](docs/screenshots/dark-patches.png)

![Settings](docs/screenshots/dark-settings.png)

![DPS overlay](docs/screenshots/overlay-dps-dark.png)

![Buff overlay](docs/screenshots/overlay-buffs-dark.png)

The overlays are always on top. Buff timers count from the cast or the land line plus the duration. There is no fade-soon line in the log. A finished log freezes the clock at the last line, so expired timers drop off instead of sitting at zero.

## Data

| File | License | Role |
| --- | --- | --- |
| `data/spells.json` | CC BY-SA 4.0 | Spells for all 16 classes. Berserker, Monk, Rogue, and Warrior have skills and disciplines instead |
| `data/stacking.json` | CC BY-SA 4.0 | Buff Lines stacking groups |
| `data/ranks.json` | CC BY-SA 4.0 | Rank 0–11 durations, observed samples, fades, and rogue poison strikes |
| `data/buff_log_lines.json` | CC BY-SA 4.0 | Landing and fade templates. The app matches by the lines it has seen |
| `data/procs.json` | CC BY-SA 4.0 for wiki text | Weapon procs, invocations, exaltation lines, and buff-granted procs |
| `data/epics.json` | CC BY-SA 4.0 | Epic steps for all 16 classes |
| `data/reincarnation.json` | Daybreak and wiki facts | What Reincarnation resets, and what is still unverified |
| `data/raid_targets.json` | CC BY-SA 4.0 | 45 Classic and Kunark raid targets. Velious is excluded in the file |
| `data/sky_tests.json` | CC BY-SA 4.0 | 95 Plane of Sky class tests |
| `data/aa.json` | CC BY-SA 4.0 | Ability-point log templates and the wiki AA list |
| `data/item_uses.json` | CC BY-SA 4.0 | Items mapped to quests, quest givers, and recipes |

`loadout.py` is a reference for the buff picker and is not shipped.

## Known limits

- Marketing for Rulers of Kunark says 27 revamped zones. The full list is not published, so Lorekeeper does not invent the missing names. Zones in the sample log are labeled, including instance suffixes such as `4 (Refined)` and `- Solo 4`.
- Cabilis is the log zone. Who rows still use the short name `cabeast`. Vekin Palace is not confirmed as its own log zone.
- Rank durations marked “Estimated from rank formula” are unverified. A few fades from your own log replace them. For buffs, even one of your timings beats the formula. The wiki still says the max rank is 10. The 8 December 2026 notes added rank 11.
- Whether scribed spells remain after Reincarnation is unverified. Settings can assume they are kept or must be relearned, and a spellbook export wins when one is there.
- Spell IDs exist only through level 50, so matching is by name. Hammer of Souls has no wiki page.
- Buffs that are not on the wiki Buff Lines page are “stacking unknown.” Lorekeeper does not guess.
- Berserker, Monk, and Warrior disciplines are unverified as live. The wiki says only Rogue poison discs are. Disc and poison durations do not appear in the log, so they are not timed.
- The log never marks a line as a proc. Weapon procs list every candidate item. Spellblade fires gem slot 1 and has no proc line of its own. Flamesong and Overthere are unverified. Cleric blessing pages disagree: the class list says reflect, the spell page says a strike heal. Only Blessing of the Lord Commander heals were seen.
- “You go berserk.” is both a spell landing line and the warrior frenzy. Lorekeeper lands the spell when exactly one of Frenzy, Fury, or McVaxius' Berserker Crescendo was just cast. If the classes could be either, it skips the line.
- A wiki epic step can bundle several turn-ins. Lorekeeper tracks each item and does not mark a step done from a weak log hint. You mark steps done. Some Beastlord steps, and a few others, are unverified on the wiki.
- Patch notes are a title, a date, and a short excerpt, with a link to the official page. Full note text is not stored. Older notes parse only in part. The wiki list is the fallback and lags behind. Times are Pacific, and a note can be posted the evening before the date in its title. Hotfix or patch is taken from the title, not the page name.
- The first launch does not badge every existing note as new.
