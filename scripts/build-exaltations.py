#!/usr/bin/env python3
"""Build data/exaltations.json from the public EverQuest Legends Wiki and data/procs.json.

Wiki text stays under CC BY-SA 4.0. This script does not read game memory.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path("/tmp/eqlwiki-cache")
API = "https://eqlwiki.com/api.php"
CACHE.mkdir(parents=True, exist_ok=True)

CLASS_CODES = {
    "WAR": "Warrior",
    "CLR": "Cleric",
    "PAL": "Paladin",
    "RNG": "Ranger",
    "SHD": "Shadow Knight",
    "DRU": "Druid",
    "MNK": "Monk",
    "BRD": "Bard",
    "ROG": "Rogue",
    "SHM": "Shaman",
    "NEC": "Necromancer",
    "WIZ": "Wizard",
    "MAG": "Magician",
    "ENC": "Enchanter",
    "BST": "Beastlord",
    "BER": "Berserker",
}

CLASS_NAMES = {
    "warrior": "Warrior",
    "cleric": "Cleric",
    "paladin": "Paladin",
    "ranger": "Ranger",
    "shadow knight": "Shadow Knight",
    "shadowknight": "Shadow Knight",
    "druid": "Druid",
    "monk": "Monk",
    "bard": "Bard",
    "rogue": "Rogue",
    "shaman": "Shaman",
    "necromancer": "Necromancer",
    "wizard": "Wizard",
    "magician": "Magician",
    "enchanter": "Enchanter",
    "beastlord": "Beastlord",
    "berserker": "Berserker",
}

SLOT_WORDS = {
    "primary": "Primary",
    "secondary": "Secondary",
    "head": "Head",
    "face": "Face",
    "ear": "Ear",
    "ears": "Ear",
    "neck": "Neck",
    "shoulder": "Shoulders",
    "shoulders": "Shoulders",
    "arms": "Arms",
    "arm": "Arms",
    "back": "Back",
    "wrist": "Wrist",
    "wrists": "Wrist",
    "range": "Range",
    "hands": "Hands",
    "hand": "Hands",
    "chest": "Chest",
    "legs": "Legs",
    "leg": "Legs",
    "feet": "Feet",
    "foot": "Feet",
    "waist": "Waist",
    "finger": "Fingers",
    "fingers": "Fingers",
    "ammo": "Ammo",
    "charm": "Charm",
    "power source": "Power Source",
    "any slot": "Any Slot",
    "any": "Any Slot",
}


def cache_path(kind: str, title: str) -> Path:
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", title)[:180]
    return CACHE / f"{kind}-{safe}.txt"


def fetch(url: str, dest: Path) -> str:
    if dest.exists() and dest.stat().st_size > 0:
        return dest.read_text(encoding="utf-8")
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "LorekeeperDataBuild/1.0 (fan tool; CC BY-SA attribution)"})
            with urllib.request.urlopen(req, timeout=40) as res:
                text = res.read().decode("utf-8", "replace")
            dest.write_text(text, encoding="utf-8")
            return text
        except Exception as err:  # noqa: BLE001
            last = err
            time.sleep(0.4 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def api(params: dict) -> dict:
    query = urllib.parse.urlencode(params)
    raw = fetch(f"{API}?{query}", cache_path("api", query[:140]))
    return json.loads(raw)


def wikitext(title: str) -> str:
    dest = cache_path("wiki", title)
    if dest.exists() and dest.stat().st_size > 0:
        return dest.read_text(encoding="utf-8")
    quoted = urllib.parse.quote(title.replace(" ", "_"), safe="")
    url = f"{API}?action=parse&page={quoted}&prop=wikitext&format=json"
    raw = fetch(url, dest)
    try:
        data = json.loads(raw)
        text = data.get("parse", {}).get("wikitext", {}).get("*", "")
    except json.JSONDecodeError:
        text = ""
    if text:
        dest.write_text(text, encoding="utf-8")
    return text


def category(name: str) -> list[str]:
    titles: list[str] = []
    cont = ""
    while True:
        params = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": name,
            "cmlimit": "500",
            "format": "json",
        }
        if cont:
            params["cmcontinue"] = cont
        data = api(params)
        for row in data.get("query", {}).get("categorymembers", []):
            titles.append(row["title"])
        cont = data.get("continue", {}).get("cmcontinue", "")
        if not cont:
            return titles


def clean(text: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    if "|" in text and "[[" not in text and not text.startswith("http"):
        text = text.split("|")[-1]
    text = re.sub(r"\[\[(?:[^|\]]+\|)?([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\{\{[^}]+\}\}", "", text)
    text = text.replace("'''", "").replace("''", "")
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip(" \n|")


def wiki_url(title: str) -> str:
    slug = title.strip().replace(" ", "_")
    return "https://eqlwiki.com/" + urllib.parse.quote(slug, safe=":_()'%")


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def parse_classes(raw: str) -> list[str]:
    text = clean(raw)
    if not text or re.search(r"no eligible", text, re.I):
        return []
    if re.fullmatch(r"all", text, re.I):
        return ["ALL"]
    found: list[str] = []
    for part in re.split(r"[,/ ]+", text):
        token = part.strip()
        if not token:
            continue
        code = CLASS_CODES.get(token.upper())
        name = code or CLASS_NAMES.get(token.lower())
        if name and name not in found:
            found.append(name)
    return found


def parse_slots(raw: str) -> list[str]:
    text = clean(raw).lower()
    if not text:
        return []
    if "any slot" in text or text == "any":
        return ["Any Slot"]
    found: list[str] = []
    # Longer words first so "power source" wins over a stray "source".
    for word, label in sorted(SLOT_WORDS.items(), key=lambda row: -len(row[0])):
        if re.search(rf"\b{re.escape(word)}\b", text) and label not in found:
            found.append(label)
    return found


def stats_field(stats: str, label: str) -> str:
    match = re.search(rf"{label}\s*:\s*([^<\n]+)", stats, re.I)
    return match.group(1).strip() if match else ""


def parse_item(title: str, text: str) -> dict:
    stats_match = re.search(r"\|statsblock\s*=(.*?)(?:\n\|[a-z_]+\s*=|\}\})", text, re.S | re.I)
    stats = stats_match.group(1) if stats_match else text
    name_match = re.search(r"\|itemname\s*=\s*(.+)", text)
    name = clean(name_match.group(1)) if name_match else title
    classes = parse_classes(stats_field(stats, "Class"))
    if not classes:
        cats = re.findall(r"\[\[Category:([^\]]+) Equipment\]\]", text)
        classes = parse_classes(", ".join(cats))
    slots = parse_slots(stats_field(stats, "Slot"))
    if not slots:
        cats = re.findall(r"\[\[Category:([^\]]+)\]\]", text)
        slots = parse_slots(" ".join(cats))
    focus = ""
    focus_match = re.search(r"\|focus_effect\s*=\s*(.+)", text)
    if focus_match:
        focus = clean(focus_match.group(1))
    worn = ""
    worn_match = re.search(r"Effect:\s*\[\[([^\]]+)\]\]\s*\(Worn\)", stats, re.I)
    if worn_match:
        worn = clean(worn_match.group(1))
    haste = ""
    haste_match = re.search(r"Haste:\s*(\d+\s*%)", stats, re.I)
    if haste_match and not worn:
        haste = haste_match.group(1).replace(" ", "")
    zone = ""
    drop = re.search(r"\|dropsfrom\s*=(.*?)(?:\n\|[a-z_]+\s*=|\}\})", text, re.S | re.I)
    if drop:
        zone_match = re.search(r"\[\[([^|\]]+)\]\]", drop.group(1))
        if zone_match:
            zone = clean(zone_match.group(1))
    removed = bool(re.search(r"removed from game|\{\{delete\}\}", text, re.I))
    return {
        "item": name or title,
        "url": wiki_url(name or title),
        "zone": zone,
        "classes": classes,
        "slots": slots,
        "removed": removed,
        "focus": focus,
        "worn": worn,
        "haste": haste,
    }


def load_items(titles: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    unique = []
    seen = set()
    for title in titles:
        key = title.strip()
        if not key or key.lower() in seen:
            continue
        seen.add(key.lower())
        unique.append(key)
    print(f"fetching {len(unique)} item pages", flush=True)

    def one(title: str):
        try:
            return title, parse_item(title, wikitext(title))
        except Exception as err:  # noqa: BLE001
            print("item fail", title, err, flush=True)
            return title, None

    with ThreadPoolExecutor(max_workers=10) as pool:
        futures = [pool.submit(one, title) for title in unique]
        done = 0
        for future in as_completed(futures):
            title, parsed = future.result()
            done += 1
            if parsed:
                out[title.lower()] = parsed
            if done % 40 == 0:
                print(f"  items {done}/{len(unique)}", flush=True)
    return out


def effect_record(kind: str, name: str, description: str, wiki: str, sources: list[dict], cast_time: str = "") -> dict | None:
    name = clean(name)
    if not name:
        return None
    kept = []
    for source in sources:
        if not source.get("item"):
            continue
        kept.append({
            "item": source["item"],
            "url": source.get("url") or wiki_url(source["item"]),
            "zone": source.get("zone") or "",
            "classes": source.get("classes") or [],
            "slots": source.get("slots") or [],
            "removed": bool(source.get("removed")),
        })
    if not kept:
        return None
    row = {
        "id": f"{kind}:{slug(name)}",
        "name": name,
        "kind": kind,
        "description": clean(description)[:500],
        "wiki": wiki or wiki_url(name),
        "sources": kept,
    }
    if cast_time:
        row["castTime"] = cast_time
    return row


def add_effect(bucket: dict[str, dict], row: dict | None) -> None:
    if not row:
        return
    found = bucket.get(row["id"])
    if not found:
        bucket[row["id"]] = row
        return
    have = {(source["item"].lower(), tuple(source["slots"])) for source in found["sources"]}
    for source in row["sources"]:
        key = (source["item"].lower(), tuple(source["slots"]))
        if key not in have:
            found["sources"].append(source)
            have.add(key)
    if row["description"] and len(row["description"]) > len(found["description"]):
        found["description"] = row["description"]


def focus_effects(items: dict[str, dict]) -> list[str]:
    titles = [title for title in category("Category:Focus_Effects") if not title.startswith("Category:")]
    print(f"focus effects {len(titles)}", flush=True)
    needed = []

    def one(title: str):
        text = wikitext(title)
        desc = ""
        match = re.search(r"\|\s*description\s*=\s*(.+)", text)
        if match:
            desc = clean(match.group(1))
        names = re.findall(r"\{\{:([^}]+)\}\}", text)
        return title, desc, names

    parsed = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        for title, desc, names in pool.map(one, titles):
            parsed.append((title, desc, names))
            needed.extend(names)
    return titles, parsed, needed


def table_cells(row: str) -> list[str]:
    cells: list[str] = []
    for line in row.splitlines():
        line = line.strip()
        if not line.startswith("|") or line.startswith("|}"):
            continue
        line = line[1:].strip()
        if not line or line.startswith("-"):
            continue
        cells.extend(part.strip() for part in line.split("||"))
    return [cell for cell in cells if cell]


def click_rows() -> list[dict]:
    text = wikitext("Clickies")
    rows = []
    section = "all"
    for chunk in re.split(r"\n(?===)", text):
        if re.search(r"class specific", chunk, re.I):
            section = "class"
        if "{|" not in chunk:
            continue
        for row in re.split(r"\n\|-", chunk):
            cells = table_cells(row)
            if not cells:
                continue
            item_match = re.search(r"\{\{:([^}]+)\}\}", cells[0])
            if not item_match:
                continue
            if section == "class":
                # Item, classes, level, effect, cast time, no-drop.
                class_cell = cells[1] if len(cells) > 1 else ""
                effect_cell = cells[3] if len(cells) > 3 else ""
                cast_cell = cells[4] if len(cells) > 4 else ""
                classes = parse_classes(class_cell)
                slots = []
            else:
                # Item, effect, slot, level, cast time, no-drop.
                effect_cell = cells[1] if len(cells) > 1 else ""
                slot_cell = cells[2] if len(cells) > 2 else ""
                cast_cell = cells[4] if len(cells) > 4 else ""
                classes = ["ALL"]
                slots = parse_slots(slot_cell)
            effect_match = re.search(r"\[\[([^|\]]+)\]\]", effect_cell)
            effect = clean(effect_match.group(1) if effect_match else effect_cell)
            rows.append({
                "item": clean(item_match.group(1)),
                "effect": effect,
                "classes": classes,
                "slots": slots,
                "cast": clean(cast_cell),
                "section": section,
            })
    print(f"click rows {len(rows)}", flush=True)
    return rows


def proc_effects() -> list[dict]:
    procs = json.loads((ROOT / "data" / "procs.json").read_text(encoding="utf-8"))
    rows = []
    for proc in procs.get("weapon_procs") or []:
        sources = []
        for source in proc.get("sources") or []:
            item = source.get("item") or ""
            if not item:
                continue
            sources.append({
                "item": item,
                "url": source.get("source_url") or wiki_url(item),
                "zone": "",
                "classes": parse_classes(str(source.get("classes") or "")),
                "slots": parse_slots(str(source.get("slot") or "")),
                "removed": False,
            })
        row = effect_record(
            "proc",
            proc.get("proc_name") or "",
            proc.get("effect") or "",
            proc.get("spell_page") or proc.get("source_url") or "https://eqlwiki.com/Weapon_Procs",
            sources,
        )
        if row:
            rows.append(row)
    print(f"procs {len(rows)}", flush=True)
    return rows


def main() -> None:
    clickies = click_rows()
    focus_titles, focus_parsed, focus_items = focus_effects({})
    worn_titles = [title for title in category("Category:Worn_Effects") if not title.startswith("Category:")]
    print(f"worn items {len(worn_titles)}", flush=True)
    needed = list(focus_items) + worn_titles + [row["item"] for row in clickies]
    items = load_items(needed)

    effects: dict[str, dict] = {}
    for title, desc, names in focus_parsed:
        focus_sources = []
        worn_sources = []
        for name in names:
            found = items.get(name.lower())
            if not found:
                continue
            # The item page says which exaltation slot the effect actually occupies.
            if found.get("worn"):
                worn_sources.append(found)
            else:
                focus_sources.append(found)
        add_effect(effects, effect_record("focus", title, desc, wiki_url(title), focus_sources))
        add_effect(effects, effect_record("worn", title, desc, wiki_url(title), worn_sources))

    for title in worn_titles:
        found = items.get(title.lower())
        if not found or found.get("removed"):
            continue
        if found.get("worn"):
            name = found["worn"]
            desc = f"Worn effect from {found['item']}."
        elif found.get("haste"):
            name = f"Worn Haste {found['haste']}"
            desc = f"Worn haste {found['haste']} on {found['item']}."
        else:
            continue
        add_effect(effects, effect_record("worn", name, desc, found["url"], [found]))

    for row in clickies:
        found = items.get(row["item"].lower())
        source = {
            "item": row["item"],
            "url": wiki_url(row["item"]),
            "zone": "",
            "classes": row["classes"],
            "slots": row["slots"],
            "removed": False,
        }
        if found:
            source["zone"] = found.get("zone") or ""
            source["removed"] = bool(found.get("removed"))
            if found.get("classes"):
                source["classes"] = found["classes"]
            if found.get("slots"):
                source["slots"] = found["slots"]
        if source["removed"] or not row["effect"]:
            continue
        add_effect(effects, effect_record("click", row["effect"], f"Click effect on {row['item']}.", wiki_url(row["item"]), [source], row["cast"]))

    for row in proc_effects():
        add_effect(effects, row)

    ordered = sorted(effects.values(), key=lambda row: (row["kind"], row["name"].lower()))
    payload = {
        "meta": {
            "title": "Lorekeeper exaltation catalog",
            "license": "Derived from the EverQuest Legends Wiki (https://eqlwiki.com), CC BY-SA 4.0. Credit the EverQuest Legends Wiki and link the source pages.",
            "disclaimer": "EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool and is not affiliated with Daybreak.",
            "sources": [
                "https://eqlwiki.com/Exaltations",
                "https://eqlwiki.com/Category:Focus_Effects",
                "https://eqlwiki.com/Category:Focus_Items",
                "https://eqlwiki.com/Category:Worn_Effects",
                "https://eqlwiki.com/Clickies",
                "https://eqlwiki.com/Weapon_Procs",
            ],
            "built": "2026-12-17",
            "counts": {
                "effects": len(ordered),
                "focus": sum(1 for row in ordered if row["kind"] == "focus"),
                "click": sum(1 for row in ordered if row["kind"] == "click"),
                "worn": sum(1 for row in ordered if row["kind"] == "worn"),
                "proc": sum(1 for row in ordered if row["kind"] == "proc"),
            },
            "notes": [
                "Ornamentation is cosmetic and is not ranked.",
                "Class and slot lists come from the source item pages. ALL means every class.",
                "Weapon proc text is the same wiki-derived text already kept in procs.json.",
                "Items marked removed on the wiki are left out of recommendations.",
            ],
        },
        "slots": [
            {"id": "ornament", "label": "Ornamentation", "plus": 0, "summary": "Copies the look of another visible item. It does not change stats. Ornamentation tokens are not earned in game."},
            {"id": "focus", "label": "Focus", "plus": 1, "summary": "Moves a focus effect onto this item. The item must be upgraded to +1 before the focus can be removed."},
            {"id": "click", "label": "Click", "plus": 2, "summary": "Moves a click effect onto this item once the source item is +2."},
            {"id": "worn", "label": "Worn", "plus": 3, "summary": "Moves a passive worn effect onto this item once the source item is +3."},
            {"id": "proc", "label": "Proc", "plus": 4, "summary": "Moves a proc effect onto this item once the source item is +4."},
        ],
        "rules": [
            "An exaltation keeps the class and slot limits of its source item, and those limits replace the destination item's limits with the overlap.",
            "Lorekeeper only recommends an exaltation when every one of your three classes can still wear the destination item.",
            "A primary-only source cannot be planned into the secondary slot.",
        ],
        "effects": ordered,
    }
    dest = ROOT / "data" / "exaltations.json"
    dest.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(payload["meta"]["counts"]))


if __name__ == "__main__":
    main()
