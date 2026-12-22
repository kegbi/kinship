import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const directory = "apps/web/src/styles";

/** One stylesheet without its comments. */
const sheet = (name: string): string =>
  readFileSync(join(directory, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const sheets = readdirSync(directory).filter((name) => name.endsWith(".css"));
const tokens = sheet("tokens.css");

/** A token's colour in each theme, as `light-dark(light, dark)` gives it. */
function colour(token: string, theme: "light" | "dark"): string {
  const found = tokens.match(
    new RegExp(`${token}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)`),
  );
  if (!found) throw new Error(`${token} is no pair of colours`);
  return found[theme === "light" ? 1 : 2]!;
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) =>
    a - b
  ) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const papers = ["--surface-page", "--surface-1", "--surface-2"];

describe("the design system's colours", () => {
  it.each(["light", "dark"] as const)(
    "can be read in the %s theme",
    (theme) => {
      const pairs: [string, string, number][] = [
        ...["--ink-1", "--ink-2", "--ink-3", "--danger", "--positive"].flatMap(
          (ink) =>
            papers.map((paper): [string, string, number] => [ink, paper, 4.5]),
        ),
        ["--ink-1", "--surface-3", 4.5],
        ["--ink-2", "--surface-3", 4.5],
        ["--ink-1", "--mark", 4.5],
        ["--ink-inverse", "--ink-1", 4.5],
        ["--ink-inverse", "--danger", 4.5],
        ["--danger", "--danger-soft", 4.5],
        // The edge of a field, which is all that shows where to write.
        ...papers.map((paper): [string, string, number] => [
          "--line-strong",
          paper,
          3,
        ]),
      ];
      expect(
        pairs.map(([front, back, needed]) => ({
          pair: `${front} on ${back}`,
          needed,
          ratio: contrast(colour(front, theme), colour(back, theme)),
        })).filter(({ needed, ratio }) => ratio < needed),
      ).toEqual([]);
    },
  );

  it("are written in tokens.css only, so every one has its dark twin", () => {
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i;
    expect(
      sheets.filter((name) =>
        name !== "tokens.css" && literal.test(sheet(name))
      ),
    ).toEqual([]);
  });

  it("are asked for by names that exist", () => {
    const every = sheets.map(sheet).join("\n");
    const declared = new Set(
      [...every.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name),
    );
    // Base UI measures these for the layer it opens.
    for (const name of ["--anchor-width", "--available-height"]) {
      declared.add(name);
    }
    expect(
      [...every.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name)
        .filter((name) => !declared.has(name)),
    ).toEqual([]);
  });
});
