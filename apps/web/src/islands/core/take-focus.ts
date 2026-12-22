/**
 * The `ref` of a field that appears because somebody asked for it: it takes
 * the focus once, when it appears, so what they type next lands in it.
 */
export function takeFocus(field: HTMLElement | null): void {
  field?.focus();
}

/**
 * What a dialog that opened starts on: the first field one can type in, else
 * the first choice. On a phone the keyboard would only cover what was opened,
 * so there it is nothing.
 */
export function firstField(
  within: HTMLElement | null,
): HTMLElement | undefined {
  if (!globalThis.matchMedia("(pointer: fine)").matches) return undefined;
  return within?.querySelector<HTMLElement>(
    "input:not([type=checkbox], [type=file]), textarea, .choices button",
  ) ?? within?.querySelector<HTMLElement>("select") ?? undefined;
}
