/**
 * The log never names the swing that set a proc off. A proc counts as ranged
 * when the same second has your arrow at that target and no melee swing, and as
 * melee when the same second has your melee swing and no arrow. Both in that
 * second stay unknown. Timestamps are one second wide, so this is adjacency,
 * not a weapon id.
 */
export type ProcSwing = "melee" | "ranged" | "unknown"

export function swingFromSecond(sawMelee: boolean, sawArrow: boolean): ProcSwing {
  if (sawMelee && !sawArrow) return "melee"
  if (sawArrow && !sawMelee) return "ranged"
  return "unknown"
}

export function swingLabel(swing: ProcSwing | "mixed" | undefined): string {
  if (swing === "melee") return "Melee, inferred from the same second"
  if (swing === "ranged") return "Ranged, inferred from the same second"
  if (swing === "mixed") return "Melee and ranged, inferred from the same second"
  return "Trigger unknown"
}
