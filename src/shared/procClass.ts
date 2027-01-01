import type { ProcSourceType } from "./parse"

/** Visible tag for a proc the catalog or log already classified. */
export function procClassLabel(sourceType: ProcSourceType, name: string, invocation: string | null): string {
  if (sourceType === "weapon") return "weapon proc"
  if (sourceType === "item") return "exaltation/item proc"
  if (sourceType === "buff") return "buff-granted proc"
  if (sourceType === "invocation" && /spellblade/i.test(name)) return "Spellblade proc"
  if (sourceType === "invocation" && invocation && /spellblade/i.test(invocation) && !/spellblade/i.test(name)) return "Spellblade proc"
  if (sourceType === "invocation") return "invocation"
  if (sourceType === "stance") return "stance"
  if (sourceType === "unclassified") return "unclassified"
  return sourceType
}
