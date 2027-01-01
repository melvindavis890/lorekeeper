# Changelog

## 1.2.4 - 2027-01-01

- **Proc window views**: Combat > Procs now has Current fight, Zone, and Session views. Zone counts since your last zone-in, including instances. Session counts since the app was opened. A single Reset button clears only the view you are looking at.
- **Proc tags and Weapon Affinity**: Each proc is tagged as a weapon, Spellblade, item/exaltation, or buff-granted proc, or as unclassified when the log cannot tell. With and without Weapon Affinity rates sit side by side. Rates use combat time only.
- **Buff procs**: Vampiric Embrace and Call of Sky are tracked as buff procs. Call of Sky and the Weapon Affinity stance wording are not yet confirmed against a real log.
- **Session from launch**: Session counts only from app launch. The log history read at startup is not included.
- **Reset on the whole log**: Reset in Current fight is disabled when the whole log is selected instead of a single fight.

## 1.2.3 - 2026-12-31

- **Dungeon Crawl auto-detect**: After you create or join an instance, Dungeon Crawl starts when you zone in. A zone-in whose name has a tier and no Group or Solo suffix is a crawl. A Solo or Group instance is a normal run, and respawn alerts stay on until the crawl is confirmed. Outdoor and city instances are not crawls. The Dungeon Crawl toggle still turns crawl mode on or off yourself.
- **Raid instance mute**: Inside a raid instance, respawn timers and spawn-soon alerts pause. The pause waits until you zone in, so camping the open-world zone does not mute them. Use **Resume respawn timers** to turn them back on. A raid instance is not saved in crawl history.
- **Crawl history**: The Spawns tab lists each crawl with the zone, difficulty, start, duration, whether it was completed or abandoned, and the Reward Chest motes and fragments.

## 1.2.2 - 2026-12-31

- **Race unlocks from chat**: Chat that mentions an achievement and a race name no longer unlocks that race. Only a system achievement line that starts with "You" does.
- **Named minions**: A minion whose name only contains a named mob, such as Minions of Xalgoz, is no longer treated as that named mob. Its kill does not fire a named slain alert, and the fight is not labeled as the named.
- **Closing overlays**: Closing an overlay saves them as closed, so they stay closed the next time you start.
- **Alerts from a log line**: An alert drafted from a log line matches that whole line. Chat that quotes the same words does not fire it.
- **Fight edits when the clocks change**: Saved fight-edit keys, including the older `old` list, are restamped when daylight saving moves the log times, so a deleted or combined fight stays that way.
- **Damaged epic refresh**: A saved wiki refresh whose guides are missing steps is rejected, and the app falls back instead of crashing.
- **Raid kill dates**: Raid kill dates use your local calendar day, matching the log stamps.
- **Lorekeeper name**: The window, tray, and on-screen copy say Lorekeeper again. Settings stay in `%APPDATA%\Lorekeeper`, and that folder is pinned so a later display-name change cannot move it.
- **Click a location to copy it**: Locations in epic steps are now buttons. One click copies the same `/way` command the EverQuest Legends Wiki copies, such as `/way 248, 4204, 32`. In game, press Enter, then Ctrl+V. If the copy fails, the command stays beside the button so you can copy it by hand. A screen reader hears whether the copy worked. Steps with no coordinates in the guide stay plain text.

## 1.2.1 - 2026-12-30

- **Fights that start in the same second**: Two pulls that open in the same second now keep separate saved deletes and combines, including when older history is loaded after the newest part of the log. A fight you deleted or combined in an earlier version still covers every fight that shared its old key.
- **Older history**: Loading the older part of a long log keeps pet damage, the damage split, bow hits, and the current zone tally, so those totals still match the fight list.
- **Bow counts**: Arrow hits stay counted after old fights are trimmed. Deleting one of those older fights takes its arrows back out, and the smallest and largest arrow are recalculated from the fights that remain.
- **Damage over time**: A tick that names the spell but no caster is no longer credited to you.
- **Wiki and update downloads**: Page fetches follow redirects only to the wiki and the official site. An update download stops if the file is larger than a Chronicle build should be.
- **Tells**: The tell list keeps the newest 8,000 messages, so a very long log cannot grow it without bound.
- **Chardok respawns**: Timers learn from your own kills. A gap that crosses a zone, a login, or an instance is ignored, and one short gap is shown as an upper bound instead of lengthening the timer. a Reanimated Champion has its own estimate of about 13 minutes and no longer borrows Battle Master Ska`tu's time.
- **Sweep fixes**: Chat no longer holds a play session open or marks an epic step from a quoted loot line. The fight detail cache stays bounded. Live buff timers ignore a wall-clock jump. The abilities column is labeled Damage / heal. Tell row heights reset when the log changes. A finished log line drops a trailing carriage return. Compare and Bows picks saved under an old fight key move to the new key.
- **Windows and links**: Wiki links on Crafting, Worn gear, and Procs open in the browser. The preload script keeps one snapshot listener and one alert listener. Overlay paints retry after a failed draw. Copy and command failures are reported instead of disappearing. Wiki and build scripts read Windows line endings, and the source check includes the scripts folder.

## 1.2.0 - 2026-12-29

- **Archery tracker for Rangers**: Every fight with arrows in it now has an Archery card under Combat > Breakdown. It shows arrow damage, hits and misses, your average arrow, and bow procs by name with procs per minute. Arrows have their own row in the damage split instead of counting as melee.
- **Compare two bows**: The new Combat > Bows tab puts two parses side by side. Shoot a target dummy with each bow, then compare DPS, procs per minute, and average arrow. It lists fights where every arrow missed too, and its picks are separate from Compare.
- **Arrows in one second (estimate)**: This counts arrows that land in the same second, as an estimate of double and triple attacks. The game's log does not mark those for bows, so it cannot be exact.
- **Doubled arrows**: See how many of your arrows were doubled by Innate Called Shot. The log never says whether a target was moving or rooted, and the page says so.
- **Security upgrade, bigger download**: Chronicle now runs on Electron 45, with current security fixes. The old version, Electron 33, no longer gets them. The download is about 106 MB instead of 76 MB. The log and folder pickers still open in your log folder.
- **Safer by design**: Chronicle's windows are more locked down, and the log folder must be a real folder you chose in the picker.
- **Charmed mobs**: Bard charms are recognised, and end when the charm wears off, you zone, log in, or die. After that, other mobs with the same name are enemies again, and nothing they did before the charm counts as yours. While the charm lasts, another mob with the same name no longer adds its damage or kills to yours.
- **Fights that ran together**: A mob's pet, another player, or a mob nobody has touched for a minute no longer holds a fight open into the next pull.
- **Deleted and combined fights carry over**: Fights you deleted or combined in an earlier version stay that way, even where they now split into several. They also stay that way when the clocks change.
- **More of the log is counted**: Plain misses, enemy misses, "frenzies on" hits, and swings tagged (Flurry) or (Riposte) now count. A damage-over-time tick that names no caster is no longer credited to you.
- **Totals**: Damage your pet did before its first command stays in older history, session DPS stays right past 4,000 fights, and /who no longer drops the instance from the zone name.
- **Your settings are safer**: Chronicle no longer resets your settings when another program is using the file. It keeps a backup, and goes back to it if the file is ever damaged.
- **Switching characters**: Inventory, notices, and alert cooldowns no longer carry over from the last character.
- **Hide pet tells**: Players whose names look like pet names, such as Lebanon, are no longer hidden.
- **Lighter on long sessions**: Zone overall under Breakdown loads only new lines instead of the whole log on every update.
- **Updates with accented Windows names**: Updating works when your Windows user name has characters outside plain English.

## 1.1.11 - 2026-12-28

- **Charms, pets, fight timers, and short pet tells**: Charms now end on break, zone, login, death, charmed-mob death, or a 30-minute gap, so old charmed mobs no longer stick under Show pets or get skipped as fight targets. Zone overall hides expired charms too. Summoned pets like Labn, Lobekn, and Vonober are credited correctly. Heals and HoT ticks no longer stretch fight duration or attach after all targets die, and the next pull after a kill starts a fresh fight. Known limitation: two same-name mobs pulled together split into two fights. Short pet names and pet replies (wake-up, illegal-target) stay out of Tells, including from older history, with newer pet ownership winning (PR #61).

## 1.1.10 - 2026-12-28

- **Duplicate buff-duration samples**: Fixed duplicate buff-duration (and debuff-duration) samples being recorded on launch, log reload, or history setting changes by storing a fade identity per sample and claiming legacy saved samples during replay (PR #59).

## 1.1.9 - 2026-12-27

- **Retry older history after a failed scan**: On a log over the 40 MB tail limit, a failed older-history scan (for example a file-busy error) is now retried until it succeeds, soon at first and then with longer waits up to about 30 seconds. A failed scan is discarded before it touches any totals so nothing is counted twice, and a failure while totals are being added is not retried. The "Older history could not be read" notice now stays up until the retry succeeds instead of being cleared by the next live read. Early progression lines stay unsettled until older history is in. A log switch, reload, replaced or shortened log, history setting change, or closing the app drops the retry (PR #57).

## 1.1.8 - 2026-12-27

- **Hide pet tells**: Adds a **Hide pet tells** toggle on the Tells tab, on by default and saved with the rest of Chronicle's settings, plus one-click **Hide** on each conversation, a persisted case-insensitive hidden-sender list, and **Unhide** in the Tells window. Hidden pet tells and hidden senders stay out of the list, tell alerts, and unread counts; turning the toggle off or unhiding a sender restores those tells (PR #51).
- **Older history when the log grows during the first read**: On a log over the 40 MB tail limit, lines that arrive while the first read is still running no longer stop older history from loading, so play before the last 40 MB is no longer missing until the log is reloaded (PR #53).
- **Session after a break on long logs**: On a log over 40 MB, "this session" on the progress page no longer includes play from before a long break or a login in the newest part of the log. All-time, daily, and zone totals still include all of the history (PR #54).
- **Farm meter on long logs**: On a log over 40 MB, the farm meter counts the whole session, including play that began before the newest 40 MB. Play from before a break, a login, or a reset stays out, and with History to load set to Last 40 MB the meter still covers only the newest part (PR #55).
- **Failed log read**: After a failed log read, old tells no longer set off alerts, and a retry no longer counts lines twice. Alerts arm only after the first read succeeds, the retry resumes where the last read stopped, and older history on a long log loads once (PR #52).

## 1.1.7 - 2026-12-26

- **Locked overlay mouse lag**: Lock Overlays stays click-through without installing Electron's Windows global low-level mouse hook (`{ forward: true }`), fixing mouse catch-up / cursor lag in EverQuest Legends while overlays are locked (PR #49).

## 1.1.6 - 2026-12-26

- **Lower runtime CPU, IPC, and RAM**: switches live updates to a slim snapshot wire protocol that omits unchanged catalog sections, tells, loot, and Breakdown combat logs unless Breakdown is viewing them; sends overlays only the fields they draw; skips unchanged tab and overlay DOM redraws and throttles hidden/minimized windows while keeping alerts, commands, combat, and countdowns on the 200 ms path; slows idle ticks to 1 s and caches log-folder scans for 5 s; and tracks log generation and loot revisions so automatic log switches and older-history backfills stay current (PR #47).

## 1.1.5 - 2026-12-26

- **Stale instance timer cleanup:** Parses EverQuest Legends instance create, join, and remove lines and clears leftover instance respawn timers for that zone without touching open-world timers or other players' instance lines (PR #45).
- **Dungeon Crawl mode:** Adds a Dungeon Crawl toggle on the Spawns tab, Buffs overlay, and `Ctrl+Shift+D` (main-window shortcut) that skips new crawl timers and spawn-soon alerts while active, pauses when zoning out, re-mutes on re-entry within 3 hours, persists across restarts and history-setting replays, and shuts off automatically on live crawl completion, instance removal, new instance creation/join for that zone, or timeout (PR #45).

## 1.1.4 - 2026-12-25

- **Tells tab**: added a Tells section to the sidebar (after Patch Notes) tracking incoming, AFK, and outgoing tells, with per-player conversations, an All tells view, search, and direction filters (PR #42). AFK `told you` replies now trigger tell alerts.
- **Tell alert quotes, Tells performance, and filter highlight**: hardened the spoken tell alert fallback against quoted tells in other chat channels, kept Tells tab redraws fast on long tell histories with view reuse and a virtualized log window (including repainting after switching tabs), and added an active highlight to the selected `All` / `Incoming` / `Outgoing` filter button (PR #43).

## 1.1.3 - 2026-12-24

- **Dungeon Crawl Reward Chest motes and fragments**: Farm > Rates, Progress > Motes, and Farm > Drops now count Dungeon Crawl Reward Chest mote and fragment lines (PR #38).
- **Real Reward Chest loot parsing**: updated Reward Chest parsing to match real EverQuest Legends log lines, including stored currency without a trailing period, items sold for free or coin, `.--` lines, tradeskill depot / Dragon Hoard / collection deposits, and `to create <item +N>` upgrades (PR #39).
- **Exaltation focus tracking and spell pairing**: added parsing for `sparkles`, item lookup in `data/exaltations.json` (including apostrophe normalization such as `Djarn's Amethyst Ring`), focus-aware pairing with heals/DoTs/damage/casts (so healing focuses don't latch onto nearby `Malaria V` ticks and unmatched `sparkles` doesn't guess a prior cast), clean `target`/`trigger` labels with `Fired · <Spell>` display, and oldest-first handling for same-second double fires (PR #40).

## 1.1.2 - 2026-12-24

- **Sidebar navigation**: grouped the sidebar into nine scrolling sections with sub-tabs (Combat, Progress, Farm, Gear, Quests, plus Raids, Spawns, Alerts, and Patch Notes), keeping Feedback and Settings pinned at the bottom.
- **Spawns and wiki respawn data**: fixed the wiki respawn parser and rebuilt `data/respawns.json` (4,642 mob rows and 815 timed rows across 112 zones), merged duplicate zone aliases (Kael Drakkel/Drakkal and Gorge of King Xorbb/Beholder's Maze), kept Firiona Vie's 6:40 timer separate from Tomar's Terrorfields, and improved runtime named-mob tracking.
- **Sidebar scroll fix**: live log redraws no longer scroll the sidebar back to the top.

## 1.1.1 - 2026-12-23

- **Feedback**: a form in the sidebar, also under Settings, About, for bug reports and suggestions. It opens a filled-in GitHub issue in your browser, where you read it over and send it. The diagnostics it can add are shown first and can be switched off. A report too long for a link can be copied whole with **Copy report text**.

## 1.1.0 - 2026-12-22

- **Farm tab**: kills, XP, AA, motes, fragments, platinum and drops per hour for the current play session and for each zone. AFK gaps are left out, and you can pause, resume or reset the meter.
- **Debuff, DoT and crowd control timers**: the Buffs overlay lists your mez, root, slow, snare, tash, malo and DoT timers on each mob. New alerts fire when one breaks early or is about to wear off.
- **Compare tab and fight tools**: put any two of your fights, play sessions or the whole log side by side. **Copy for Discord** works on the Meter and Compare tabs, and fights can be combined, split, deleted and restored.
- **Spawns tab**: respawn countdowns for named mobs and their placeholders. Times start from the wiki and adjust to the respawns seen in your log, with an alert before a mob is due.
- **Upgrades tab**: plans motes, fragments and spare copies toward +11 from your inventory export, shows what you can upgrade now, and compares saved loadouts.
- **Raid resists and real proc value**: the Procs tab splits resists into raid bosses and trash, and shows the DPS each proc, proc exaltation and proc weapon really adds after resists.
- **Deaths tab**: a recap of the 15 seconds before each death with the fatal hit marked, ready to copy for Discord.
- **Crafting tab**: matches your bags, bank and tradeskill depot against wiki recipes to show what is craftable now and what is one component away, with No Trade and attune warnings.
- Fixes: procs per minute no longer counts every damage-over-time tick as a proc, each fight keeps the zone it was fought in, a selected fight stays selected when old log lines are dropped, and an alert no longer switches you to the Alerts tab when the computer has no speech voices.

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
