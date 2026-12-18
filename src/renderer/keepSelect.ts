export interface OptionView {
  value: string
  label: string
}

export interface SelectSlot {
  nodeName: string
  id: string
  value: string
  options: ArrayLike<{ value: string; label?: string; text?: string }>
  replaceWith(next: SelectSlot): void
  /** Test doubles use this. A real select writes option elements instead. */
  replaceOptions?(next: readonly OptionView[]): void
}

export function readOptionViews(options: SelectSlot["options"]): OptionView[] {
  const out: OptionView[] = []
  for (let i = 0; i < options.length; i++) {
    const row = options[i]
    out.push({ value: row.value, label: row.label ?? row.text ?? "" })
  }
  return out
}

export function optionViewsChanged(current: readonly OptionView[], next: readonly OptionView[]): boolean {
  if (current.length !== next.length) return true
  return current.some((row, i) => row.value !== next[i].value || row.label !== next[i].label)
}

/**
 * Put the already-focused select back into the new view so its popup stays open.
 * Option labels are copied only when they differ. The selected value is left as it was.
 */
export function reuseFocusedSelect(
  root: { querySelector(selector: string): SelectSlot | null },
  focused: SelectSlot | null
): SelectSlot | null {
  if (!focused || focused.nodeName !== "SELECT" || !focused.id) return null
  const placeholder = root.querySelector(`#${escapeId(focused.id)}`)
  if (!placeholder || placeholder.nodeName !== "SELECT" || placeholder === focused) return null
  const current = readOptionViews(focused.options)
  const next = readOptionViews(placeholder.options)
  if (optionViewsChanged(current, next)) writeOptionViews(focused, next)
  placeholder.replaceWith(focused)
  return focused
}

function writeOptionViews(node: SelectSlot, next: readonly OptionView[]) {
  const value = node.value
  if (node.replaceOptions) {
    node.replaceOptions(next.map((row) => ({ value: row.value, label: row.label })))
  } else {
    const select = node as unknown as HTMLSelectElement
    const options = next.map((row) => {
      const option = select.ownerDocument.createElement("option")
      option.value = row.value
      option.textContent = row.label
      return option
    })
    select.replaceChildren(...options)
  }
  if (readOptionViews(node.options).some((row) => row.value === value)) node.value = value
}

function escapeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, (ch) => `\\${ch}`)
}
