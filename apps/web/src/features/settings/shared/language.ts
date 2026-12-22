/** Languages by name. What is stored is the tag: "en-GB". */

const LANGUAGES: readonly string[] =
  ("en en-GB en-US en-AU en-CA en-IE en-IN en-NZ af ar bg bn bs ca cs cy da " +
    "de de-AT de-CH el es es-AR es-MX et eu fa fi fil fr fr-BE fr-CA fr-CH ga " +
    "gl he hi hr hu id is it ja ko lt lv mk ms nb nl nl-BE pl pt pt-BR ro ru " +
    "sk sl sq sr sr-Latn sv sw ta th tr uk ur vi zh zh-HK zh-TW").split(" ");

/** "English (United Kingdom)", when the tag names a language at all. */
export function languageName(tag: string): string | undefined {
  try {
    return new Intl.DisplayNames("en", {
      fallback: "none",
      languageDisplay: "standard",
      type: "language",
    }).of(tag);
  } catch {
    return undefined;
  }
}

/** The languages on offer by name; the saved one always is, whatever it is. */
export function languageChoices(
  saved: string,
): readonly { readonly name: string; readonly tag: string }[] {
  return [...new Set([saved, ...LANGUAGES])]
    .map((tag) => ({ name: languageName(tag) ?? tag, tag }))
    .sort((left, right) => left.name.localeCompare(right.name, "en"));
}
