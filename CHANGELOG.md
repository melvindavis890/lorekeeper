# Changelog

## Unreleased

- New Crafting tab: matches your bags, bank and tradeskill depot against 2,200 wiki recipes. **Craftable now** shows how many combines you can do. **1 away** shows the one missing component, who sells it, and what drops it.
- Crafting warns about No Trade and attunable items, and lists the attune-on-trade rules.
- New Deaths tab: a recap of the 15 seconds before each death, with hits, spells, damage over time, heals, absorbs, resists and buffs that wore off, in order. The fatal hit is marked. It keeps the last 50 deaths in the log.
- **Copy for Discord** on a recap copies it as one message. The oldest lines are dropped first, so the fatal hit is always in it.
- The Procs tab splits resists into raid bosses and trash, for procs and for the damage spells you cast. Raid bosses are the targets on the Raids tab.
- Each damage proc shows the DPS it really adds with resists counted as zero, what it does on raid bosses, and what resists cost it.
- New list of the proc exaltations and proc weapons in your inventory export, with the same numbers for each. The log names a proc and not its item, so two sources of one proc share their numbers.
- Procs per minute counts each fire once. It used to count every tick of a proc's damage over time. In the whole-log view it now uses combat time and leaves out deleted fights.
- New Upgrades tab: reads your gear, motes, fragments and spare copies from the inventory export, and shows what you can upgrade now, what each slot is missing, and what +11 takes.
- Save the gear you wear as a loadout, set a target tier for each, and compare how far your motes go on each one. **Leave out** drops an item from the plan.
- New Spawns tab: a named mob or a known placeholder starts a respawn countdown when it dies. Times and placeholders come from the wiki, then from the zone's usual time.
- Timers learn from your log. When a named mob is seen alive again, the gap is saved, and two gaps that agree replace a wiki time that is too long. You can also type your own time or track any other mob.
- New alert, "Mob about to respawn", with sound and speech. It is on and is added to your saved alerts once. Set how early it warns on the Spawns tab. The Buffs overlay shows the countdowns for your zone.
- An alert no longer switches you to the Alerts tab on a computer with no speech voices.
- New Compare tab: pick two fights, combined fights, play sessions or the whole log, and see DPS, damage, melee, spell and proc split, procs per minute and resist rate side by side with the change.
- **Copy for Discord** on the Meter and Compare tabs copies a plain-text code block that fits in one message.
- **Select fights** on the Meter tab combines fights or deletes bad ones. A combined fight counts combat time only, not the gaps between its parts. Deleted fights leave the session totals. **Split** and **Restore** undo both, and the choices are saved per character.
- A fight keeps the zone it was fought in. The list used to show your current zone on every fight.
- A fight you selected stays selected when older log lines are dropped from memory.
- Debuff timers: the Buffs overlay lists your mez, root, slow, snare, tash, malo, and DoT timers for each mob. A timer starts when the log shows the spell landed, restarts on a refresh, and clears on a resist, wear-off, mob death, or zone change.
- New alerts for a debuff that broke early and one that is about to wear off. "Mez broke" and "Mez wearing off" start on and are added to your saved alerts once. "Root broke" and "Slow wearing off" start off.
- Timers use lengths timed from your own log once there are three. A ~ marks a length estimated from the spell's rank.
- New Farm tab: kills, XP, AA, motes, fragments and platinum per hour for the play session you are in, and the same rates for each zone.
- Each looted item shows its total count, drops, drops per hour and count per kill. Motes and fragments are listed apart from other drops.
- Rates use active time only. A gap of more than 5 minutes between log lines counts as AFK and is left out. A new play session starts the meter over.
- Pause, Resume and Reset buttons. Reset starts counting again from the newest log line.

## 1.0.8 - 2026-12-22

- The Procs tab groups procs by character: yours first, then each pet. Your procs and your pet's procs of the same name are no longer added together.
- Each proc shows how many times it fired. Click it to see damage, hits that landed, resists, average and biggest hit, crits, and its last 20 fires.
- A resisted proc counts as a fire that did no damage. Resists are read from "… resisted your …" lines, so a pet's resisted procs are not tracked.

## 1.0.7 - 2026-12-22

- A section you switch to opens at the top instead of at the scroll position of the section you left.
- Highlighted text stays selected while the log updates. The screen catches up as soon as the highlight is cleared.
- A release can start from Run workflow on the Actions tab. The workflow creates the version tag itself.

## 1.0.6 - 2026-12-21

- The sidebar section list keeps its scroll position while the log updates. In a window that is not maximized, the list no longer jumps back to the top before you can click a lower section such as Loot or Leveling.
- Wide tables keep their sideways scroll position while the log updates, as long as you stay in the same section.

## 1.0.5 - 2026-12-19

- Live log tails no longer flash the "Reading the log…" banner or shift the window. Progress for a long first read sits in a floating overlay.
- A bare "You have lost a level!" line counts as a one-level death loss. Re-dinging that level is not treated as Reincarnation, and a real Reincarnation notice can be dismissed.

## 1.0.4 - 2026-12-18

- The window, tray, and on-screen copy say Chronicle. The package name, `Lorekeeper.exe`, the installer, and the Windows user data folder stay Lorekeeper so a v1.0.3 install updates in place and keeps its settings.
- An experience line that sat on the cut between the startup tail and the older-history scan is counted in Progress for today, the current session, and everything loaded.

## 1.0.2 - 2026-12-17

- Exaltation planner for Focus, Click, Worn, and Proc effects across all three classes, with saved builds and a chase list.
- Quest browser with tracked quests, the current zone, and loot tick-off. Old Sebilis and Veeshan's Peak keys sit with the epic steps.
- Race unlock tracker for all 17 races, with faction bars and log lines.
- Weekly raid lockouts, defaulting to Tuesday at 7:00 local time.
- `windowLife` path checks follow both Windows and POSIX `path.resolve` rules.
- The release workflow fails the job when `npm test` fails under PowerShell.

## 1.0.1

- An overlay closed with Alt+F4 can be opened again from the sidebar or the tray.
- Creating an alert from a log line scrolls the draft into view and focuses it.
- One raid kill counts once in the heading when two targets share a log name, and the same kill is not counted again when older history is merged.
- Raid mini-bosses are listed under their raid. The heading counts main bosses.
- An alert made from a log line keeps a thousands separator in one group, and an empty line is refused.
- Alerts fire on the first lines of a log that was rotated, replaced, or truncated while Lorekeeper is running.
- A settings field with the wrong type falls back to its default. A damaged settings file shows a one-time notice and keeps the old file as settings.json.bak.
- Update checks name a GitHub rate limit, compare versions such as 1.1, and explain an offline or unreadable response.
- Update downloads are limited to this repository's GitHub release files.
- Patch Notes says it could not reach the site, instead of showing a resolver error.
- Preview says so when no speech voice is installed, and a saved voice that is not installed is marked once the voice list is known.
- A log named eqlog_Name_server.txt keeps the character before the first underscore when the server name has more.
- A relative --user-data path is resolved before Electron sees it.
- The Windows build does not publish a GitHub release by itself. Checksum files end with a newline.
