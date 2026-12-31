# Lorekeeper user guide

Lorekeeper is an unofficial log tracker and DPS meter for EverQuest Legends. This guide walks you through setup and each part of the app.

EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool and is not made by, endorsed by, or affiliated with Daybreak.

## 1. Setup

### Install

- **Installer:** run `Lorekeeper-Setup.exe`. It installs for your Windows user only, does not ask for an administrator password, and adds Start menu and desktop shortcuts.
- **Portable:** put `Lorekeeper.exe` anywhere you like and double-click it.

The Windows build is not code-signed. SmartScreen may say that Windows protected your PC. Choose **More info**, then **Run anyway**.

### Turn on logging in game

In EverQuest Legends, type `/log on` in chat. The game then writes a log file named `eqlog_Name_server.txt` in its `Logs` folder.

### Point Lorekeeper at your logs

On first start, Lorekeeper looks in:

`C:\Users\Public\Daybreak Game Company\Installed Games\EverQuest Legends\Logs`

It follows the log that was written last. If your game is installed somewhere else, open **Settings** and use **Choose log folder**, or **Choose a log file** to follow one specific log. **Follow the newest log** switches back to following the newest file. **Open logs folder** opens that game Logs folder in the file browser. The same button is on the empty "Choose a log" card.

Lorekeeper shows the latest part of the log first, then reads older history in the background. A slim line such as "Reading older history... 62%" shows the progress. In Settings, **History to load** can be All (the default), Last 7 days, Last 30 days, or Last 40 MB.

### Export your inventory

In game, type `/outputfile inventory`. This writes `Name_server-Inventory.txt` in the game install folder, the folder above `Logs`. **Quests > Epics**, its Plane of Sky pane, and **Gear > Inventory** read the newest export and refresh when you export again. Inventory says "Run /outputfile inventory in game to refresh." Export again after you loot or turn in items.

Optionally, `/outputfile spellbook` writes a spellbook file (`Name_server-CLASS-Spellbook.txt`) that Lorekeeper reads if it is there.

### Confirm your classes

Type `/who` in game. Lorekeeper reads your own `/who` line to set your three classes and level. Until it sees one, it guesses from the spells you cast and shows "Type /who in game to confirm your classes." You can also choose your classes by hand in Settings.

## 2. Getting around

The sections are listed down the left sidebar, with **Feedback** and **Settings** pinned at the bottom. Five of them hold several views, picked from the sub-tabs at the top of the page:

| Section | Sub-tabs |
|---|---|
| **Combat** | Meter, Breakdown, Procs, Compare, Deaths |
| **Progress** | Leveling, XP & AA, Motes, Tradeskills |
| **Farm** | Rates, Drops |
| **Gear** | Inventory, Worn & looted, Upgrades +11, Exaltations, Crafting |
| **Quests** | Quests, Epics, Races |
| **Raids**, **Spawns**, **Alerts**, **Patch Notes**, **Tells** | None |

The theme toggle, the **Overlays** button, and the version are at the bottom too.

- Press the up and down arrow keys to move through the sections, or Ctrl+1 to Ctrl+9 to jump to one of the first nine above the pinned ones. **Tells** is the tenth scrolling section, so open it from the sidebar or with the arrow keys. A section reopens on the sub-tab you left it on.
- With a sub-tab focused, the left and right arrow keys move along the sub-tabs.
- Use the collapse toggle to shrink the sidebar to icons. Lorekeeper remembers this choice.
- The character block at the top of the sidebar shows your name, server, classes, and level. Your invocation and stance are shown separately, because they are not classes.

## 3. The sections

### Meter
Under **Combat > Meter**.

The big number is the DPS of the fight that is open, or of the last fight. Below it are damage, healing, incoming damage, kills, XP gained this session, and coin, plus a DPS sparkline. The fight list is on the left and recent lines are on the right. Session DPS counts only time spent fighting. Fights shorter than 3 seconds are hidden.

Click **Select fights** to work with several fights at once:

- **Combine** joins them into one row. Its DPS uses combat time only, so the gaps between pulls do not count. Open the row and click **Split** to undo.
- **Compare** opens two fights under **Combat > Compare**.
- **Delete** takes AFK or bad fights out of the list and the session totals. **Restore** brings them back.

**Copy for Discord** copies the shown parse as a code block.

### Breakdown
Under **Combat > Breakdown**.

Damage by source, your abilities, targets, and incoming damage for the selected fight. The meter number is still your damage. The table lists every player: pets fold into that player's row, yours included, and **Show pets** expands them. **All / Players** hides NPCs. A **Player** or **NPC** tag sits on each name. Charm pets count toward you while they are charmed.
- **This fight / Zone overall:** switch between one fight and everything in the current zone visit.
- **Fight timeline:** one lane per skill or spell, plus a pet lane. Filled marks are hits, and hollow marks are misses and resists. Scroll to zoom, drag to pan, and press **Fit** to see the whole fight. Hover a mark to see its log line.
- The ability table adds miss %, resist %, min–max hit, crits, and damage-shield damage.
- **Event log:** the fight's lines, which you can filter. From here you can create an alert from a line (see section 6).

### Procs
Under **Combat > Procs**.

Procs from weapons, items, exaltations, invocations, and buffs, with counts, procs per minute, and damage or healing share, per fight or for the session. The log never says which item procced, so weapon procs list every possible item. You can map or edit a proc's source.

A `(Exaltation)` line names the item and a phrase such as `feels alive with power`. Lorekeeper looks up that item's catalog focus, for example `Burning Affliction III`, and pairs the line with your spell, heal, or cast in the next two seconds. Lines that omit `(Exaltation)`, such as `Your Thurible of Efficacy flickers with a pale light.`, are left unmatched.

- **What each proc adds:** DPS over combat time, with a resisted proc counted as zero. **On raid bosses** keeps the same proc rate and uses the damage and resists seen on raid bosses. **Lost to resists** is what the resisted fires would have added.
- **Raid boss resists** and **Trash resists** are apart. Raid bosses are the targets on the Raids tab. A faded rate has fewer than 10 tries. A pet's resists are not in the log.
- **Your proc exaltations and weapons** lists the ones in your inventory export. If two worn items give the same proc, the log cannot tell them apart and they share their numbers.
- **Your damage spells** has the same split for spells you cast.
- Stuns, debuffs, and hate are not counted in DPS.

### Leveling
Under **Progress > Leveling**.

Your current and upcoming spells for your three classes and level, and a **Recommended loadout** of the best buffs that stack together, with a suggested quick-buff setup. **Upgrades coming** and **Stacking unknown** are collapsed below it. Charts show your level over time and AA over time. A class swap shows as a dashed break, not a level loss.

### Epics
Under **Quests > Epics**.

Epic quest steps, with a checkbox on each step and a count of steps and tracked items. **Your classes** is the default and lists the three classes on the character. **All classes** lists every class. The checkbox, open sections, and **Refresh from the wiki** work on each of them. A ready alert still fires only for the character's classes. The checkbox is saved for that character and keeps keyboard focus when the screen redraws. Lorekeeper matches `/outputfile inventory` (worn gear, bags, and bank, including stack counts) against the materials each step names. Exaltation copies and key-ring appearance rows are not counted. A checkmark on an item means that stack is already in the export. Drops logged after the export are added on top; the log clock is your local time, and older drops are already in the file. A leading "a" or "the" on a loot line still matches the item. If every clearly named item is in hand, the step checks itself and says the inventory has the items. If the reward is in your bags after the turn-in, the step checks itself and says the reward is in inventory. Uncheck it to hold that off. Open sections stay open across redraws. The wiki link and scraped date sit under the epic name. **Refresh from the wiki** compares the live checklist headings and is kept only until the bundled quest file changes. To pull a full new parse, run `npm run scrape:epics` (see `data/EPICS-DATASET.md`). `npm run scrape:epics -- --all` refreshes every class, and `--offline` rebuilds from the saved wiki text. A step whose wiki wording does not name an item is marked so, and that item does not check the step off by itself.

A location in a step, such as (248, 4204, 32), is a button. Click it once to copy `/way 248, 4204, 32`, the same command the wiki copies, and the button says "Copied". If Windows blocks the copy, the command appears next to the button for 20 seconds: click it, then press Ctrl+C. In game, press Enter, then Ctrl+V, then Enter. A step whose guide gives no coordinates has nothing to click.

The **Plane of Sky** section lists every class's Sky tests and matches their required items against your inventory. Your classes are the default filter, and the list can be sorted by closest to done. Hover an item to see where it drops and its stats.

**Kunark keys** lists the Old Sebilis key and the Veeshan's Peak key. Looting a required item ticks that step when the log line matches the item name. The same checkbox marks a step done, and unchecking it holds the automatic tick off.

### Quests
Under **Quests > Quests**.

**Tracked** is the quests you pin. **Current zone** follows the zone in the log. **Browser** searches the wiki quest index by name, zone, quest giver, and item. Pin a quest to watch it. Looting a listed item ticks that item. Velious-era quests stay out of the idle list until you include them or search for them.

### Exaltations
Under **Gear > Exaltations**.

Plans Focus, Click, Worn, and Proc exaltations for the three classes you are using. A suggestion is kept only when every class can still wear the item. Socketed exaltations, the augmentation keyring, and bags come from `/outputfile inventory`. Each pick is **Already socketed**, **Owned (socket now)**, or **Go get**, with a wiki link for the source. Save a named build, keep a chase list, or reset to current gear. Ornamentation is cosmetic and is not ranked.

### Inventory
Under **Gear > Inventory**.

Your latest inventory export: worn slots (expand one to see its augments), bags, bank, and other groups. Search with **Find an item**, or filter by area. Click an item name to open its wiki page when one exists. Items used by an epic step carry a small badge.

### Farming rates
Under **Farm > Rates**.

Kills, XP, AA, motes, and platinum per hour of active time for the current play session and for each zone. Session totals also show fragments per hour. The By zone table lists motes per hour. A gap of more than 5 minutes between log lines counts as AFK and is left out. Motes and fragments count from corpse loot and from Dungeon Crawl Reward Chest lines, including `You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency`. Reward experience from the crawl is left out of Farm XP.

### Loot
Under **Farm > Drops**.

Drops, sales, depot moves, collection turn-ins, and Dungeon Crawl Reward Chest loot, with where each item went and when. Chest lines use the same kept, sold, stored, and collection wording as corpses, including currency storage, Dragon Hoard, and item upgrades. Hover an item to see wiki details and the quests, turn-ins, or recipes that use it.

### Raids
Classic and Rulers of Kunark raid targets, grouped by era and zone. A kill is counted from "has been slain" lines. The heading counts main bosses, and a slain log name that two targets share counts once. Raid mini-bosses are listed under their zone with their own count. Each target shows the highest instance tier cleared, the kill count, and the last kill date. A zone matches on its display name, its short name, or the name shown in `/who`. Those last two are often the same word. Oasis of Marr is one that is not: `/who` shows `marr`, and the short name is `oasis`.

**This week** locks a tier when you have a kill since the weekly reset. The reset defaults to Tuesday at 7:00 in your local time. Change the day and time on the raid page. **Open this week** and **Locked this week** filter the list. Press a tier to mark it done or to clear it. A manual mark lasts until the next reset.

### Races
Under **Quests > Races**.

Seventeen race unlocks. Each required faction has a bar from -2000 to +2000. Hand-ins and faction-raising mobs are listed with wiki links. Type a faction value, mark a step, or mark the race unlocked. A log line such as "Your faction standing with Merchants of Halas has been adjusted by 10." moves the bar unless you have typed a value for that faction. **Use log** clears that override. An achievement line that names the race marks it unlocked unless you have marked it yourself.

### Compare
Under **Combat > Compare**.

Pick a parse for side A and side B: a fight, a combined fight, a play session, or the whole log. The tables show DPS, damage by source, procs per minute, and resist rate, with the change from A to B. Type a label for each side, such as the weapon you used, and click **Copy for Discord**.

Old fights that Lorekeeper read from the start of a long log keep their totals only. The page says so when a side has no damage sources for some fights.

### Spawns
A timer starts when the log shows a named mob or one of its known placeholders die, no matter who killed it. Each row says where its time came from:

- **Wiki time:** the respawn time on the mob's wiki page.
- **Usual time for this zone:** the zone's default, shown with a ~.
- **From your log:** Lorekeeper measured it. It saves the gap from a death to the next line that names the mob alive.
- **Set by you:** click **Set time** and type a time such as 22:00 or 3h. **Use automatic** goes back.

**Clear** removes one timer. **Stop tracking** ends timers for that mob. To time a mob that is not on the list, click **Track** in the kill list. A placeholder that dies all over the zone is treated as trash until you track it. So is a mob the wiki lists by a common name, such as froglok krup knight, once a second one turns up too soon to be the first one back.

Set how many seconds before the pop to warn you, and whether to warn only for the zone you are in. Timers run on your computer's clock, so they keep counting while the log is quiet. A mob with a window, such as a raid boss, warns before the start of the window.

When you create an instance, join one, or leave one, Lorekeeper clears respawn timers from earlier instances of that same zone. Open-world timers for the zone stay. Another player's instance line does not clear your timers.

**Raid instances** start when your create line has no instance number, or when the log says you cannot leave a raid instance or use gather party there. The pause waits until you zone into that instance, so camping the open-world zone does not mute respawn alerts. Respawn timers and spawn-soon alerts pause while you are inside that instance. A Solo suffix on the zone-in does not turn that pause off. The Spawns tab says `Raid instance: respawn timers paused`. Zoning into the open-world zone of that same name, a removal, creating another instance, **Resume respawn timers**, turning the crawl toggle off, or three hours from the zone-in ends that pause. Leaving for another zone pauses it; zoning back into the same raid instance within three hours mutes it again. A raid longer than three hours starts alerting again until the next raid-instance message. A raid instance is not saved in crawl history. The add line that follows your raid create does not turn the raid into a crawl.

**Dungeon Crawl** is confirmed when, after your create or add line, you zone into an instance whose name has a tier from 0 to 4, a known difficulty, and no ` - Group` or ` - Solo` suffix. A zone-in with that suffix is a Normal instance. Outdoor and city instances are not crawls. Difficulty names such as Refined are not crawl signals by themselves. A join invite uses the same suffix rule as a secondary signal. Until the zone-in, respawn alerts stay on. You can still use the toggle on the Spawns tab, on the Buffs overlay, and Ctrl+Shift+D while the Lorekeeper main window is focused. It is not a global shortcut, so it does not steal keys from EverQuest. Turn it on yourself in the instance, or arm it in the base zone so it binds to the next instance you enter. Creating or joining a new instance ends the previous crawl. While you are inside a confirmed crawl, Lorekeeper skips new respawn timers, mutes **Mob about to respawn** alerts, and marks crawl rows paused. Zoning out to bank or vendor pauses the mute; re-entering the same crawl within three hours mutes it again. The mode turns off when the crawl completes, when you are removed from that instance, after three hours, or when you turn it off. A removal that ends in ` - Group` or ` - Solo` is treated as a Normal instance and is not saved as a crawl. Turning crawl mode off holds auto-detect for that zone until you leave it or three hours pass. The Spawns tab shows elapsed time, and a short history of each confirmed crawl: zone, difficulty, start, duration, completed or abandoned, and Reward Chest motes and fragments. Lorekeeper remembers the crawl and that history across a restart, rebuilds past crawls from older log history, and reading the log at startup does not bring crawl-kill timers back.

The log does not say when a mob spawns. A countdown is the earliest time to expect it, and a server restart resets mobs without a log line.

### Upgrades
Under **Gear > Upgrades +11**.

Plans what to spend motes and fragments on. It needs an inventory export (`/outputfile inventory`).

- **Loadouts:** *Worn now* is always listed. **Save worn gear as a loadout** keeps a copy of what you wear, so you can swap gear, save another, and compare. Saving a name again replaces it. Set a target tier for each. Every row spends all your motes on that loadout alone.
- **Spend now:** the merges to make, in order. The cheapest tier goes first, so the same motes buy the most tiers.
- **By slot:** what each item needs on its own for the next tier and for the target. Missing amounts are in the mote made for that tier. **Leave out** drops an item from the plan.
- A mote or fragment only works on an item up to its own tier limit. A spare copy of the item works at any tier up to +10.
- **+10 to +11** takes one Void-Touched Potential, then one Void Fragment of the Beyond.
- The export does not show progress inside a tier, so an item that is part way needs less than shown.

### Crafting
Under **Gear > Crafting**.

Matches your inventory export (`/outputfile inventory`) against the wiki's tradeskill recipes. Filter by tradeskill, or by a product or component name.

- **Craftable now:** you hold every component. The number on the right is how many combines they cover.
- **1 away:** one component is missing or short. It shows how many you need, who sells it, what drops it, and whether you can make it yourself now. Recipes where you hold no component are left out.
- Loose items in bags, bank, shared bank, and the tradeskill depot count. Worn, upgraded (+1 and up), and socketed items do not, so it never suggests using up your gear.
- The forge, kit, or oven is named but not checked. Your skill is not checked either; compare it with the trivial.
- **Attuned items:** an attunable item can attune to whoever receives it in a trade, exaltations in a traded item are attuned when the trade completes, and attuned items cannot go into the tradeskill depot. The export does not show what is attuned, so check in game.
- Velious recipes are left out. Some wiki recipes have gaps, so check before you spend something rare.

### Deaths
Under **Combat > Deaths**.

The last 15 seconds before each of your deaths, in log order: hits, spells, damage over time, damage shields, heals, absorbs, resists, and buffs that wore off. Totals and damage by source are at the top.

- **Fatal hit** is the killer's last hit before the death line. If the killer has none, it is the last hit you took.
- The newest death is shown and followed. Pick an older one from the list to keep it on screen. The list holds the last 50.
- **Copy for Discord** fits one message. If it is too long, the oldest lines are left out.
- The log does not show your health, and it only has full detail for the character that wrote it, so other players' deaths are not covered.

### Alerts
See section 5.

### Patch Notes
Recent official EverQuest Legends patch notes, shown as a title, a date, and a short excerpt, with **Open on site** to read the full note. Use **Check for notes** to refresh. Notes are cached, so the last ones you fetched still show when you are offline. New notes are marked.

### Tells
Incoming and outgoing private tells from the log, grouped by the other player. This is a history of tells already written to the log. Lorekeeper does not send tells and does not read the game window.

- Conversations are listed by most recent activity, with a message count and the last line. **All tells** is the chronological list.
- Incoming lines use the green **In** tag. Outgoing lines use the **Out** tag and sit on the right.
- **Find a player or text** filters both the conversation list and the open thread. **All**, **Incoming**, and **Outgoing** limit the direction.
- Live log updates keep the conversation list and the open thread where you scrolled them. Typing in the search field pauses redraws until you leave the field.
- **Hide pet tells** is on by default. It hides distinctive longer generated pet names and standard pet replies, and those tells do not raise tell alerts or unread counts. Short player-like names stay visible unless the line itself is a pet reply. Turn the toggle off to show pet tells again.
- **Hide** on a conversation keeps that sender out of the list, including custom pet names and noisy NPCs. Hidden names stay hidden after a restart. **Unhide** puts a conversation back.
- Unread incoming tells show on the Tells sidebar button. Opening Tells clears that sidebar badge and shows the same unread counts on the conversations that had them. Leaving Tells clears the conversation badges. Tells that finish loading from the log start as read.

Lorekeeper reads these log lines:

- `Name tells you, 'message'` and `Name tells you, "message"`
- `Name told you, 'message'` (older incoming tells, and some away-from-keyboard replies)
- `You told Name, 'message'` and `You told Name, "message"`

Pet attack tells (`Warder told you, 'Attacking a rat Master.'`), group, guild, raid, say, and shout lines are not tells. NPC dialogue that uses `says` is left out. A line that uses the tell wording is kept even when the speaker is not a one-word player name, because the log does not mark that speaker as an NPC.

### Feedback
Report a bug or suggest something. Pick **Bug**, **Suggestion**, or **Other**, then fill in a short title and a description. **Open on GitHub** opens a filled-in issue in your browser. Read it over and create the issue there. You need a GitHub account, and issues are public. Nothing is sent until you create the issue.

- **Include diagnostics** adds the app version, your system, your character and zone, and a few facts about the session. The form shows the exact text. Turn it off to leave it out. Log lines and file paths are never added.
- User names in folder paths you type, such as `C:\Users\name`, are replaced with `[user]`.
- A long report does not fit in a link. GitHub then opens with only the title filled in, so press **Copy report text** and paste it into the issue.

### Settings
- **Log:** the current log and folder, with **Choose log folder**, **Open logs folder**, **Choose a log file**, and **Follow the newest log**.
- **Character:** detected classes, **Use detected classes** or **Choose classes myself**, a level override, and what to assume about scribed spells after Reincarnation.
- **Buff warning:** seconds of warning before a buff timer ends (20 by default).
- **History to load.**
- **Updates:** see section 7, including **Minimize to tray on close**.
- **Overlays:** **Lock overlays (click-through)**, an **Overlay opacity** slider from 35% to 100%, and **Reset overlay positions**.
- **Share setup:** alerts, volumes, overlay look, theme, and view choices. **Shared look opacity** and **Compact overlay** sit on this card and travel in the setup string. The overlay windows use the **Overlay opacity** slider on the Overlays card.
- **About:** how the numbers are counted, data credits, **Send feedback or report a bug**, and **Open crash notes**.

## 4. Overlays

Press **Overlays** to open two small always-on-top windows:

- **DPS overlay:** the current fight's DPS, the target, and the fight time and damage. The mode buttons are **Damage**, **Healing**, and **Event log**. The scope buttons are **Fight** and **Zone**. On the event log, the filters are **All**, **You**, **Pet**, and **In**.
- **Buffs overlay:** your active buffs with the time left on each. The bar at the top is labeled **Buffs and debuffs**.

The buffs overlay also has an **On mobs** list: the mez, root, slow, snare, tash, malo, other resist debuffs, and DoTs you have running, grouped by mob, with the next one to run out on top. It appears once you land one. Above it, **Respawns** counts down the next five spawn timers in your zone.

- A timer starts when the log shows your spell landed. A resisted, fizzled, interrupted, or blocked cast does not start one.
- It clears when the spell wears off, the mob dies, or you zone. A timer that runs out with no wear-off line leaves after 30 seconds.
- **~** in front of a time means the length is estimated from the spell's rank. After three full timings in your own log, Lorekeeper uses those instead.
- **×3** means one area spell landed on three mobs of the same name.
- The log does not tell two mobs of the same name apart. Casting a single-target spell on a second one looks like a refresh, and when either one dies its name's timer is cleared.
- Only your own casts are tracked, not a groupmate's or your pet's.

Drag either overlay by that top bar to move it, including onto another monitor. Resize from the edges. The smallest size is 240 by 180, and Lorekeeper remembers the position and size. Both overlays follow your theme.

**Lock** on the bar, **Lock overlays (click-through)** in Settings, or **Lock overlays** on the tray menu lets clicks pass through to the game. A locked overlay does not take clicks, so unlock it from Settings or the tray. **Overlay opacity** in Settings runs from 35% to 100% (95% by default). **Reset overlay positions** puts both windows back on the primary monitor. If a monitor is unplugged, an overlay that would have opened off-screen is placed on the primary monitor instead.

**Shared look opacity** and **Compact overlay** on the Settings **Share setup** card travel in the setup share string.

EverQuest Legends must run in **borderless windowed** mode for overlays to appear on top of the game.

**Closing the main window closes the overlays too.** Lorekeeper then quits, unless you turned on minimize to tray (section 8).

## 5. Alerts

Open **Alerts** to manage sound and speech alerts. Each rule listens to the log and can play a sound, speak, or both. The card at the top is **Sounds and speech**.

- **Starter rules:** Charm break, You died, Mez broke, and Mez wearing off start on. Root broke, Slow wearing off, Tell received, Buff faded, Named or raid target slain, Low health, Out of mana, and Spell fizzle are included and stay off until you enable them.
- **New alert** opens the editor: name, **When** (the trigger, including a custom log line pattern), **Do this** (Play a sound, Speak, or Sound and speech), the sound, the words to say, rule volume, and cooldown seconds. **Test** plays the rule, and **Save alert** keeps it.
- **Debuff rules:** **Debuff on a mob broke early** and **Debuff on a mob is wearing off** can listen for one kind (mez, root, slow, snare, resist, DoT), for mez or root, or for any. The wearing-off warning comes at your buff warning time, or in the last quarter of a short debuff. The words can use {target}, {spell}, {kind}, and {seconds}.
- **Master volume** scales every rule.
- **Share:** copy one rule, the whole set, or a setup string (alerts, volumes, overlay look, theme, and view choices). To import, paste a string and preview it first. An import only adds rules and never removes any. Log paths, window positions, and progress are never included.

### Voice picker
Spoken alerts use the voices installed on this PC, such as **Microsoft David** and **Microsoft Zira** on Windows. They sit at the top of the Alerts tab, under **Sounds and speech**:

- **Default voice.** The blank choice is **System default**. The list comes from the voices on this computer and refreshes when Windows reports a new one. If the list has not loaded yet, Lorekeeper does not claim that a saved voice is missing. When this computer has no speech voice, Preview says so, and a saved voice is marked as not installed.
- **Default rate.** 0.5× to 2.0×, in steps of 0.1×. The default is 1.0×.
- **Pitch.** The same range, 0.5× to 2.0×, default 1.0×. Pitch is global. A single rule cannot override it.
- **Preview** speaks "Lorekeeper. Charm broke." If no voice is installed, it says so on the page instead of staying silent.

On a spoken rule, **Voice** can be **Use the default voice**, or a voice of its own. **Use the default rate** keeps the global rate. Uncheck it to set **Rule rate**. If a saved voice is not installed, Lorekeeper uses the system voice and shows a short note. A share string keeps the voice name even on a PC that does not have it.

## 6. Create alert from this line

In the **Event log** under **Combat > Breakdown**, right-click a line or use its **Alert** button to choose **Create alert from this line**. The Alerts tab opens with a new custom rule already filled in from that line: the text is escaped and numbers become placeholders. Adjust it if you like, then press **Save alert**.

## 7. Updates

Lorekeeper checks GitHub for a newer version when it starts (at most once every 6 hours) and when you press **Check for updates** in Settings or in the tray menu. Automatic checks can be switched off in Settings (**Auto-check is on / off**).

When a newer version exists, a banner says "Lorekeeper vX.Y.Z is available", with the release notes and the buttons **Update now** and **Later**. **Update now** downloads the update and checks it against the published SHA256. A portable copy replaces its own exe, and an installed copy runs the new installer quietly. If the new version does not start, the previous one is restored. Your settings are kept.

## 8. Tray icon and minimize to tray

Lorekeeper puts an icon in the Windows system tray. Right-click it for **Show Lorekeeper**, **Overlays** (on or off), **Lock overlays**, **Reset overlay positions**, **Check for updates**, and **Quit Lorekeeper**. Clicking the icon shows the main window. Lock and Reset are there so you can unlock a click-through overlay, or bring one back, while the main window is hidden.

By default, closing the main window quits Lorekeeper and closes the overlays. To keep it running in the tray instead, turn on **Minimize to tray on close** in Settings, under Updates. Then use **Quit Lorekeeper** in the tray menu to exit.

Opening Lorekeeper a second time brings the window that is already open to the front.

## 9. Character switcher

The character block at the top of the sidebar lists every `eqlog_Name_server.txt` in your log folder. Pick one to switch to that character. Lorekeeper reads that character's log and inventory, and keeps classes, epic checkmarks, and the level override separately for each character.

## 10. Themes

Dark is the default. Use the **Light theme** / **Dark theme** toggle at the bottom of the sidebar to switch. Your choice is remembered between launches, and the overlays follow it.

## 11. Troubleshooting

| Problem | What to try |
| --- | --- |
| Nothing shows up, or "No log selected." | Make sure you typed `/log on` in game. In Settings, check the folder and use **Choose log folder** if the game is installed somewhere else. |
| The meter stopped updating | Check that logging is still on (`/log on`) and that Lorekeeper is following the right character's log. |
| Classes are wrong | Type `/who` in game, or set your classes by hand in Settings. |
| Epics or Inventory say no export was found or it is old | Type `/outputfile inventory` in game. |
| Overlays do not appear over the game | Set EverQuest Legends to borderless windowed mode, and check that **Overlays** is on. |
| An overlay is off-screen, or clicks pass through it | Use **Reset overlay positions**, or turn off **Lock overlays**, in Settings or on the tray menu. |
| An alert does not speak | Check the master volume and the rule's volume, that the rule is enabled, and that Windows has a speech voice installed. Use **Preview** on the Alerts tab. |
| Update check says GitHub didn't answer | You may be offline or GitHub may be limiting requests. Try again later. |
| Something went wrong | Lorekeeper writes `crash.log` on this computer and sends nothing out. In Settings, under About, **Open crash notes** opens the folder that holds that file (on Windows, `%APPDATA%\Lorekeeper\logs`). That folder name stays Lorekeeper so an update from v1.0.3 keeps the file. **Open logs folder** is different: it opens the EverQuest Legends Logs folder. |

## 12. Data credits

- **EverQuest Legends Wiki.** Spell lists, ranks, buff stacking, buff log lines, procs, epic steps, Kunark key quests, the quest index, exaltations, race unlocks, raid targets, Plane of Sky tests, alternate advancement notes, item uses, upgrade costs, tradeskill recipes, and respawn times come from the [EverQuest Legends Wiki](https://eqlwiki.com), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit the EverQuest Legends Wiki. The code is MIT; the wiki data files stay under CC BY-SA 4.0. See `LICENSE` and `NOTICE`.
- **Patch notes.** Patch notes are linked from the official [EverQuest Legends patch notes](https://www.everquestlegends.com/patch-notes). Lorekeeper shows only titles, dates, short excerpts, and links back to the original articles, in line with Daybreak's terms.
- **Disclaimer.** Lorekeeper is an unofficial fan tool. EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is not affiliated with or endorsed by Daybreak.
