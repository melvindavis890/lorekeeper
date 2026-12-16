# Lorekeeper

An unofficial log tracker and DPS meter for EverQuest Legends.

EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is a fan tool and is not made by or affiliated with Daybreak.

The code is MIT, copyright the project authors. See `LICENSE`.

Quest steps, spell lists, and buff stacking are from the [EverQuest Legends Wiki](https://eqlwiki.com) and stay under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit the EverQuest Legends Wiki and keep those data files under that license. Official Daybreak pages were used for reward names, the level cap, and Reincarnation facts only.

## Ranks, buffs, and procs

Spell names are a base name plus an optional Roman rank from I to X, as in `Augment Death V` or `Spirit of the Puma VII`. The wiki lists the base spell once. Lorekeeper keeps the rank from the log and the spellbook.

`Spirit of the Puma` is the shaman buff. `Puma Maw` is the proc it grants, and the ranks can differ (buff VII, proc III in the sample log). A line such as `Vectron begins casting Puma Maw III.` is the proc firing. It does not start a buff timer and it is not counted as a cast. The hit `You hit X for 181 points of prismatic damage by Puma Maw III.` is the proc, attributed to the Spirit of the Puma buff. The same rule applies to any wiki effect that says `Procs <spell>` when that spell is not itself the buff. A same-named case such as Vampiric Embrace stays a real cast.

The buff fades on `The spirit of the puma departs.`, from the wiki `msg_wears_off` text, not only on `Your X spell has worn off of Y.`

Duration for a buff rank is chosen in this order:

1. **Observed** — median of three or more timings from the player's own log, pairing a real cast with the fade for that spell, rank, and target.
2. **Ranks** — a per-rank duration from `ranks.json` when that file is present. It is not in this build yet. The wiki's Spell Upgrade System page is the expected source.
3. **Estimated** — one or two log timings, not enough to prefer over a rank table.
4. **Wiki** — the single base-spell duration. It is not a rank-specific number.

The Leveling loadout shows the rank the player has cast or scribed, and notes a higher rank when the rank table lists one. Stacking follows the wiki Buff Lines page. Buffs that page does not list are marked stacking unknown and are not guessed. Spells at levels 56–60 are kept in the data and hidden while the cap is 55.

The worked example is Shadow Knight, Necromancer, and Shaman, both as three characters and as one three-class character. Thirteen classes are still pending in `data/spells.json`.

## Data

| File | License | Role |
| --- | --- | --- |
| `data/spells.json` | CC BY-SA 4.0 | Spells for the classes included so far |
| `data/stacking.json` | CC BY-SA 4.0 | Buff Lines stacking groups |
| `data/epics.json` | CC BY-SA 4.0 | Epic steps for all 16 classes |
| `data/reincarnation.json` | facts from Daybreak and the wiki | What Reincarnation resets, and what is still unverified |
| `data/procs.json` | project data | Seed list of castless effects from a sample log |

Whether scribed spells remain after Reincarnation is unverified. The app will follow a spellbook export when one is present, and the choice is configurable.

Patch notes are fetched on the player's machine from everquestlegends.com. The app keeps a title, a date, and a short excerpt, and links to the full note. Full note text is not bundled. The wiki mirror is the fallback and lags behind.
