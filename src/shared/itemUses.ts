import { normalizeItemName } from "./text"

export interface ItemQuestNote {
  quest: string
  url: string
  npc: string
  zone: string
  role: string
  velious: boolean
  unimplemented: boolean
}

export interface ItemRecipeNote {
  skill: string
  product: string
  role: string
  trivial: string | null
  url: string
}

export interface ItemNote {
  query: string
  name: string
  missing: boolean
  wikiUrl: string | null
  quests: ItemQuestNote[]
  recipes: ItemRecipeNote[]
  moreQuests: number
  moreRecipes: number
}

interface RawQuest {
  quest?: string
  quest_url?: string
  quest_giver?: string | string[]
  start_zone?: string
  role?: string
  out_of_era_velious?: boolean
  unimplemented?: boolean
}

interface RawRecipe {
  skill?: string
  role?: string
  product?: string
  trivial?: string
  source?: string
}

interface RawItem {
  name?: string
  wiki_url?: string
  quest_uses?: RawQuest[]
  tradeskill_uses?: RawRecipe[]
}

const QUEST_CAP = 6
const RECIPE_CAP = 4

const ROLE_LABEL: Record<string, string> = {
  reward: "Reward",
  mentioned_on_quest_page: "Mentioned on the quest page",
  listed_in_item_relatedquests: "Listed in related quests",
  epic_required_item: "Epic required item",
  epic_step_reward: "Epic step reward",
  epic_final_reward: "Epic reward",
  sky_test_required_item: "Plane of Sky test item",
  sky_test_reward: "Plane of Sky reward"
}

export class ItemUseBook {
  private items: RawItem[] = []
  private byName = new Map<string, number[]>()
  loaded = false

  loadJson(json: unknown) {
    this.items = []
    this.byName.clear()
    const items = (json as { items?: RawItem[] })?.items
    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item || typeof item.name !== "string" || !item.name) continue
        const index = this.items.length
        this.items.push(item)
        const key = normalizeItemName(item.name)
        const list = this.byName.get(key) || []
        list.push(index)
        this.byName.set(key, list)
      }
    }
    this.loaded = true
  }

  get size(): number {
    return this.items.length
  }

  lookup(query: string): ItemNote {
    for (const key of lookupKeys(query)) {
      const indexes = this.byName.get(key)
      if (!indexes?.length) continue
      const found = pickItem(indexes.map((index) => this.items[index]), query)
      if (found) return noteFor(query, found)
    }
    return emptyNote(query)
  }
}

function pickItem(candidates: RawItem[], query: string): RawItem | undefined {
  const trimmed = query.trim().toLowerCase()
  return candidates.find((item) => item.name?.toLowerCase() === trimmed) || candidates[0]
}

function lookupKeys(query: string): string[] {
  const exact = normalizeItemName(query)
  const keys = [exact]
  const stripped = exact.replace(/^(a|an)\s+/, "")
  if (stripped && stripped !== exact) keys.push(stripped)
  return keys
}

function emptyNote(query: string): ItemNote {
  return { query, name: query, missing: true, wikiUrl: null, quests: [], recipes: [], moreQuests: 0, moreRecipes: 0 }
}

function noteFor(query: string, item: RawItem): ItemNote {
  const quests = Array.isArray(item.quest_uses) ? item.quest_uses : []
  const recipes = Array.isArray(item.tradeskill_uses) ? item.tradeskill_uses : []
  return {
    query,
    name: item.name || query,
    missing: false,
    wikiUrl: item.wiki_url || null,
    quests: quests.slice(0, QUEST_CAP).map(questNote),
    recipes: recipes.slice(0, RECIPE_CAP).map(recipeNote).filter((row) => row.product || row.skill),
    moreQuests: Math.max(0, quests.length - QUEST_CAP),
    moreRecipes: Math.max(0, recipes.length - RECIPE_CAP)
  }
}

function questNote(quest: RawQuest): ItemQuestNote {
  const role = quest.role || ""
  return {
    quest: quest.quest || "Quest",
    url: quest.quest_url || "",
    npc: people(quest.quest_giver),
    zone: quest.start_zone || "",
    role: ROLE_LABEL[role] || role,
    velious: Boolean(quest.out_of_era_velious),
    unimplemented: Boolean(quest.unimplemented)
  }
}

function recipeNote(recipe: RawRecipe): ItemRecipeNote {
  return {
    skill: recipe.skill || "",
    product: recipe.product || "",
    role: recipe.role || "",
    trivial: recipe.trivial || null,
    url: recipe.source || ""
  }
}

function people(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.map((name) => String(name)).filter(Boolean).join(", ")
  return typeof value === "string" ? value : ""
}
