/**
 * What tells one tag from another in a workspace: the letters and digits of
 * its name, of whatever script, or the whole name when it has none ("★"). The
 * invisible sign that only asks for a symbol in color ("❤️") tells nothing.
 */
export function tagKey(name: string): string {
  const plain = name.normalize("NFC").replaceAll("\uFE0F", "").trim()
    .toLowerCase();
  const key = plain.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return /[\p{L}\p{N}]/u.test(key) ? key : plain;
}
