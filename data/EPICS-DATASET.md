# Lorekeeper - EQL Epic Weapons dataset

## Re-running the scraper

`npm run scrape:epics` fetches the EverQuest Legends Wiki checklist for the freeport trio and rewrites their entries in `data/epics.json`:

- Shadow Knight, [Innoruuk's Curse](https://eqlwiki.com/Shadow_Knight_Epic_Quest)
- Necromancer, [Scythe of the Shadowed Soul](https://eqlwiki.com/Necromancer_Epic_Quest)
- Shaman, [Spear of Fate](https://eqlwiki.com/Shaman_Epic_Quest)

The class list lives in `EPIC_CLASS_REGISTRY` in `src/shared/epicWiki.ts`. Other classes (Paladin, Monk, Enchanter, and the rest) already have page titles there. Refresh one with `npm run scrape:epics -- --classes "Paladin,Monk"`, or every registered class with `npm run scrape:epics -- --all`. `npm run scrape:epics -- --offline` re-parses the cached pages in `data/epic-wiki/` without the network; use it after a parser change. `tests/epic-wiki.test.ts` fails if `epics.json` drifts from what the parser makes of those cached pages.

The script reads each EQL page first. If that page's checklist is only a pointer and it links to `wiki.project1999.com`, the script fetches that page and records both URLs. These three EQL pages contain the full checklist, including EverQuest Legends notes, so the steps come from eqlwiki.com. Raw wikitext is kept in `data/epic-wiki/` with the fetch time in each guide's `scraped_at`. Item names, NPCs, and zones are taken from the checklist wording. A phrase the checklist does not name is resolved only when the same page names it outright: an earlier item with the same head noun (`Scale` is the Iksar Scale), or a walkthrough line such as "He drops: Engraved Ring". Anything else (`his Head`, `the 3 books`, `small gem`) is stored as that phrase, with its count, and `ambiguous: true`, and does not check the step off by itself.

The wiki text is CC BY-SA 4.0. Credit the EverQuest Legends Wiki and keep the data file under that license.

Files:
- epics.json - structured dataset (16 classes). Shadow Knight, Necromancer, and Shaman are rewritten by `scripts/scrape-epics.mjs`.
- data/epic-wiki/ - wikitext from the last scrape
- src/shared/epicWiki.ts - checklist parser and the class/URL registry

## Wiki and license
- Primary source: **EverQuest Legends Wiki**, https://eqlwiki.com (community-run; recognized by the EQL community team, not operated by Daybreak/Game Jawn).
- License: **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/), per https://eqlwiki.com/EQLWiki:About and https://eqlwiki.com/EQLWiki:General_disclaimer: "Unless otherwise noted, all original text on EQL Wiki is licensed under Creative Commons Attribution-ShareAlike 4.0 International". Reuse must credit EverQuest Legends Wiki, link the source page, and stay under CC BY-SA 4.0. EverQuest trademarks/assets belong to their owners.
- The wiki notes that the long walkthroughs with dialogue (1.0) on the class epic pages come from Allakhazam (https://everquest.allakhazam.com). Dialogue/log hints quoted here are as reproduced on the EQL wiki; Allakhazam itself was not fetched. Treat those quoted lines as possibly Allakhazam-derived text.

## Sources used
Wiki pages (each class's own epic page is the source_url of its steps unless a step says otherwise):
- https://eqlwiki.com/Class_Epic_Quest_List
- https://eqlwiki.com/Epic_1.0_Checklist_by_Zones
- https://eqlwiki.com/Bard_Epic_Quest
- https://eqlwiki.com/Beastlord_Epic_Quest
- https://eqlwiki.com/Berserker_Epic_Quest
- https://eqlwiki.com/Cleric_Epic_Quest
- https://eqlwiki.com/Druid_Epic_Quest
- https://eqlwiki.com/Enchanter_Epic_Quest
- https://eqlwiki.com/Magician_Epic_Quest
- https://eqlwiki.com/Monk_Epic_Quest
- https://eqlwiki.com/Necromancer_Epic_Quest
- https://eqlwiki.com/Paladin_Epic_Quest
- https://eqlwiki.com/Ranger_Epic_Quest
- https://eqlwiki.com/Rogue_Epic_Quest
- https://eqlwiki.com/Shadow_Knight_Epic_Quest
- https://eqlwiki.com/Shaman_Epic_Quest
- https://eqlwiki.com/Warrior_Epic_Quest
- https://eqlwiki.com/Wizard_Epic_Quest
- https://eqlwiki.com/The_Fiery_Avenger (Paladin prerequisite)
- https://eqlwiki.com/Shovel_Of_Ponz_Quest and https://eqlwiki.com/Broom_Of_Trilon_Quest (Magician Element of Earth sub-quests)
- https://eqlwiki.com/Patch_Notes (EQL patch notes copied from the official Discord: Dec 9 and Dec 10, 2026 epic hotfixes)
- License pages: https://eqlwiki.com/EQLWiki:About , https://eqlwiki.com/EQLWiki:General_disclaimer

Official Daybreak / EverQuest Legends (copyright Daybreak; used only for class/epic reward names and context, not for steps):
- https://www.everquestlegends.com/news/eql-kunark-epics ("Your Epic Awaits. Legendary Weapons Return.", Dec 2, 2026): every class has an Epic in Rulers of Kunark; Beastlord and Berserker Epics available from day one; table of class -> epic reward.
- https://www.everquestlegends.com/news/eql-rulers-of-kunark-live (Dec 8, 2026): "Class Epics: Every class's legendary Epic quest is here"; Beastlords and Berserkers can earn Epics from day one.

No fallback to other EQ guide sites was needed: all 16 classes have an epic page on the EQL wiki.

## Classes covered
All 16: Bard, Beastlord, Berserker, Cleric, Druid, Enchanter, Magician, Monk, Necromancer, Paladin, Ranger, Rogue, Shadow Knight, Shaman, Warrior, Wizard. None could not be sourced.

Steps follow each page's checklist groupings, so a "step" can bundle several turn-ins.

## EQL-specific differences found
- Beastlord: the page says it "follows the EQLegends version of the Beastlord Epic 1.0 quest".
- Cleric: "Natasha is always spawned in Timorous Deep in EQL but order is still important"; the page also reports a past bug with Natasha rejecting turn-ins.
- Shaman: EQL dialogue/faction notes (wrong answer ends the lesser-spirit talk; Tiny Gem turn-in caps at +100 Amiable; Neh's Diary turn-in +1000 faction; completing the steps gives max ally).
- Berserker: checklist note about "pre-lootable" items likely no longer required after the Kunark release (Dec 8, 2026). Patch notes: Dec 9 fixed Berserker Epic requiring Berserker primary class for a few steps; Dec 10 Keras now responds to non-primary Berserkers on later hails.
- Dec 10 hotfixes also: Monk epic 'presence' in Plane of Sky instances; trigger phrase for Magician and Paladin epics in Plane of Sky instances; Wizard epic Broken Golem spawn; Magician epic spell-book room check.
- Multiclass: EQL is multiclass; the Berserker hotfix shows some epic steps had been tied to primary class.

## Item IDs
The wiki item pages do not list game item IDs (only lucy_img_ID, an icon ID). Item IDs were added only where the item name matched exactly (after stripping " +N" / " (Exaltation)") in the owner's inventory export; those entries carry item_id and item_id_source. 16 items got an ID this way. All other items have no item_id. The inventory itself was not copied into the output.

## Uncertain / unverified (marked verified:false in the data)
- Beastlord steps 2, 7-13: several intermediate items are unnamed on the wiki (Skeletal Warlord "quest drop", spirit totems, "six collected seals", the six image drops, quest bag, note, receipt, collection box). The page's stage labels are out of order ("Stage Pre-1" appears after Stage 1, and there is no Stage 2).
- Berserker step 6: reagent container is "McArik Reagent Bag" in the checklist but "McArik Reagent Satchel" in the dialogue.
- Magician step 12: zone of the final Master of Elements turn-in is not stated in the checklist.
- Monk steps 1-2: Purple Headband / Red Sash of Order sources only say "via quests"; the two pipes are both named "A Metal Pipe" with (Fi)/(Zan) suffixes.
- Necromancer step 1: the head loot is only called "his Head"; step 5: "Prepared Regents Box" vs "Prepared Reagents Box".
- Paladin step 1: sources of the two torn books are not detailed on The Fiery Avenger page.
- Shaman steps 3, 5, 7: exact names of the "small gem", gem from the wandering spirit, 6-slot booklet and the 3 books of Lord Ghiosk are not given.
- Wizard step 1: Solomen's note name (dialogue calls a note "Note to Camin").
- Name spelling differences: official announcement says "Nature Walker's Scimitar" and "Innoruk's Curse"; wiki uses "Nature Walkers Scimitar" and "Innoruuk's Curse". Druid checklist says "Drusilla Sathir" while other places say "Drusella Sathir". Ranger page says "Tomar's Terrorlands", Druid page "Tomar's Terrorfields". Warrior checklist puts Spiroc Lord in "Plane of Air", walkthrough in "Plane of Sky".

## Log hints
log_hints are "You receive ..." / "identifies as ..." lines as written on the wiki walkthroughs. They are not confirmed against actual EQL log output, and the wiki does not state the exact in-game log format, so treat them as candidate matches only.
