/**
 * Weapon Affinity is a Kunark stance on the wiki. The repo already parses
 * `You assume a/an <name> stance.` No sample-log line names Weapon Affinity,
 * and the wiki gives no fade line, so the activate match is the existing stance
 * pattern and the end of the stance is the next different stance line.
 */
export const WEAPON_AFFINITY_STANCE = "weapon affinity"

/** Unverified exact wording. Built from the stance pattern the parser already uses. */
export const WEAPON_AFFINITY_ACTIVATE = /^You assume (?:a|an) weapon affinity stance\.$/i

export function isWeaponAffinityStance(name: string | null | undefined): boolean {
  return (name || "").trim().toLowerCase() === WEAPON_AFFINITY_STANCE
}
